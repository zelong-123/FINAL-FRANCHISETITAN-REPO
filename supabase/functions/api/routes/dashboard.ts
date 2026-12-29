// The Inquiries and Applicants part of the dashboards (Admin, Marketing, Sales), in the 7-stage process.
//   Everything about leads follows ONE group: the inquiries dated in the range, wherever they are now. So a
//   later step can never be higher than the one before it.
//   "Now" numbers (applicants by stage, follow-ups) come from the same rows as the Applicants page and do not
//   follow the dates.
//   One chart can ask for its own dates: `now_dates=1` counts only the applicants who applied
//   in the dates, as they are today.
//   Sales sees only the applicants assigned to them; their group is those applicants, by application date.
//   Marketing gets the lead numbers only, never the applicant stages.
import { Hono } from 'hono';
import type { AppEnv } from '../lib/env.ts';
import type { Row } from '../lib/db.ts';
import { manilaToday, ok } from '../lib/http.ts';
import { readInput, validate } from '../lib/validate.ts';
import { role, roleName } from '../lib/middleware.ts';
import { PERMISSIONS } from '../config/roles.ts';
import { followUpSettings } from '../services/followUp.ts';
import { STAGE_INFO, STAGES, stageOf } from '../services/redesign/stages.ts';
import { conversionOf, monthsBetween, normalizeSource, overThirtySixMonths, shiftMonth } from './analytics.ts';
import { LIST_SQL, summaries } from './redesign.ts';

export const dashboardRoutes = new Hono<AppEnv>();
const DAY_MS = 86_400_000;
const FIRST_APPLICANT_STEP = 2; // 0 Inquiry, 1 Endorsed, 2 the first applicant stage
const dayOnly = (value: unknown) => String(value).slice(0, 10);
const addDays = (day: string, by: number) => new Date(Date.parse(`${day}T00:00:00Z`) + by * DAY_MS).toISOString().slice(0, 10);
const shortDay = (day: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' }).format(new Date(`${day}T00:00:00Z`));
const monthName = (key: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', year: 'numeric' }).format(new Date(`${key}-01T00:00:00Z`));

/** Days for up to a month, weeks for up to about three months, then months. Every bucket is listed, empty ones too. */
export function buckets(from: string, to: string): { unit: 'day' | 'week' | 'month'; list: { key: string; label: string }[]; keyOf: (day: string) => string } {
  const span = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) + 1;
  if (span <= 31) return { unit: 'day', list: Array.from({ length: span }, (_, i) => addDays(from, i)).map((d) => ({ key: d, label: shortDay(d) })), keyOf: (d) => d };
  if (span <= 93) {
    const keyOf = (d: string) => addDays(from, Math.floor(Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS) / 7) * 7);
    return { unit: 'week', keyOf, list: Array.from({ length: Math.ceil(span / 7) }, (_, i) => addDays(from, i * 7)).map((d) => {
      const last = addDays(d, 6) > to ? to : addDays(d, 6);
      return { key: d, label: d === last ? shortDay(d) : `${shortDay(d)} – ${shortDay(last)}` };
    }) };
  }
  const first = from.slice(0, 7);
  return { unit: 'month', keyOf: (d) => d.slice(0, 7), list: Array.from({ length: monthsBetween(first, to.slice(0, 7)) + 1 }, (_, i) => shiftMonth(first, i)).map((k) => ({ key: k, label: monthName(k) })) };
}

dashboardRoutes.get('/analytics/pipeline', role('admin', 'marketing', 'sales'), async (c) => {
  const { db } = c.get('deps');
  const who = roleName(c);
  const isSales = who === 'sales';
  const v = await validate(db, await readInput(c), { from: ['nullable', 'date'], to: ['nullable', 'date', 'after_or_equal:from'], include_archived: ['nullable', 'boolean'], now_dates: ['nullable', 'boolean'] });
  const today = manilaToday();
  const from = v.from ? dayOnly(v.from) : `${shiftMonth(today.slice(0, 7), -11)}-01`;
  const to = v.to ? dayOnly(v.to) : today;
  if (overThirtySixMonths(from, to)) return c.json({ message: 'Analytics ranges are limited to 36 months.' }, 422);
  const includeArchived = Boolean(v.include_archived) && (PERMISSIONS['analytics.include_archived'] as string[]).includes(who);

  // The group followed: { step reached, stopped, day, source, brand }.
  const rows: Row[] = isSales
    ? await db.query(
      `select a.id, a.application_date::text as day, i.source, a.inquiry_id is null as no_inquiry, (select b.name from brands b where b.id = a.preferred_brand_id) as brand,
         a.id as applicant_id, a.stage, a.status as applicant_status, a.archived_at as applicant_archived_at, null as status, null as archived_at
       from applicants a left join franchise_inquiries i on i.id = a.inquiry_id
       where a.assigned_sales_user_id = $3 and a.archived_at is null and a.application_date between $1::date and $2::date`, [from, to, c.get('user').id])
    : await db.query(
      `select i.id, i.inquiry_date::text as day, i.source, i.status, i.archived_at, i.endorsed_to_user_id, (select b.name from brands b where b.id = i.preferred_brand_id) as brand,
         a.id as applicant_id, a.stage, a.status as applicant_status, a.archived_at as applicant_archived_at
       from franchise_inquiries i left join lateral (select * from applicants x where x.inquiry_id = i.id order by x.archived_at nulls first, x.id desc limit 1) a on true
       where i.inquiry_date between $1::date and $2::date ${includeArchived ? '' : 'and i.archived_at is null'}`, [from, to]);
  const lastStep = FIRST_APPLICANT_STEP + STAGES.length - 1;
  const group = rows.map((r) => ({
    id: r.id, day: dayOnly(r.day), source: r.no_inquiry ? 'no inquiry' : normalizeSource(r.source), brand: r.brand ?? null,
    step: r.applicant_id ? FIRST_APPLICANT_STEP + STAGES.indexOf(stageOf(r)) : r.status === 'converted' ? FIRST_APPLICANT_STEP : r.status === 'endorsed' || r.endorsed_to_user_id ? 1 : 0,
    stopped: Boolean(r.archived_at || r.applicant_archived_at) || r.applicant_status === 'rejected' || ['rejected', 'closed'].includes(r.status),
  }));
  const isApplicant = (g: { step: number }) => g.step >= FIRST_APPLICANT_STEP;
  const isActive = (g: { step: number }) => g.step === lastStep;
  const converted = new Set(group.filter(isApplicant).map((g) => g.id));
  const breakdown = (keyOf: (g: typeof group[number]) => string | null) => {
    const by = new Map<string | null, typeof group>();
    for (const g of group) by.set(keyOf(g), [...(by.get(keyOf(g)) ?? []), g]);
    return [...by.entries()].map(([name, list]) => {
      const conversion = conversionOf(list, converted);
      return { name, leads: list.length, applicants: conversion.converted, conversion_percent: conversion.percent, active: list.filter(isActive).length };
    }).sort((x, y) => y.leads - x.leads || String(x.name).localeCompare(String(y.name)));
  };
  const time = buckets(from, to);
  const conversion = conversionOf(group, converted);
  const out: Row = {
    period: { from, to }, scope: isSales ? 'mine' : 'all', include_archived: includeArchived,
    kpis: {
      total_inquiries: group.length, endorsed_inquiries: group.filter((g) => g.step >= 1).length, converted_inquiries: conversion.converted,
      conversion_converted: conversion.converted, conversion_total: conversion.total, conversion_rate_percent: conversion.percent,
      new_applicants: conversion.converted, became_franchisees: group.filter(isActive).length,
    },
    trend_unit: time.unit,
    trend: time.list.map((b) => {
      const list = group.filter((g) => time.keyOf(g.day) === b.key);
      return { ...b, inquiries: list.length, applicants: list.filter(isApplicant).length };
    }),
    by_source: breakdown((g) => g.source), by_brand: breakdown((g) => g.brand),
  };
  if (who === 'marketing') return ok(c, out);

  // How far the group went: everyone who reached the step, and of those who went no further, who stopped.
  const steps = [{ key: 'inquiry', label: 'Inquiry' }, { key: 'endorsed', label: 'Endorsed' }, ...STAGES.map((s) => ({ key: s as string, label: STAGE_INFO[s].short }))];
  out.progress = steps.map((s, i) => ({
    ...s, reached: group.filter((g) => g.step >= i).length, here: group.filter((g) => g.step === i && !g.stopped).length, stopped: group.filter((g) => g.step === i && g.stopped).length,
  })).slice(isSales ? FIRST_APPLICANT_STEP : 0);

  // Now, for every date: the same rows and the same Overdue / Stalled as the Applicants page.
  const limited = Boolean(v.now_dates);
  const params: unknown[] = isSales ? [c.get('user').id] : [];
  if (limited) params.push(from, to);
  const open = await db.query(`${LIST_SQL} where a.archived_at is null and a.status <> 'rejected' ${isSales ? 'and a.assigned_sales_user_id = $1' : ''}
    ${limited ? `and a.application_date between $${params.length - 1}::date and $${params.length}::date` : ''}`, params);
  // Applicants added without an inquiry are in no group of inquiries: the chart says how many.
  if (!isSales) out.without_inquiry = (await db.query(`select count(*)::int as n from applicants where archived_at is null and status <> 'rejected' and inquiry_id is null`))[0].n;
  const thresholds = await followUpSettings(db);
  const now = await summaries(db, open, thresholds);
  const flagged = now.filter((r) => r.flag).sort((x, y) => y.idle_days - x.idle_days);
  const kpis = out.kpis as Row;
  kpis.active_applicants = now.filter((r) => r.stage !== 'active').length;
  kpis.needs_follow_up = flagged.length;
  out.stages_now = STAGES.map((s) => ({ key: s, number: STAGE_INFO[s].number, label: STAGE_INFO[s].label, count: now.filter((r) => r.stage === s).length }));
  const applied = new Map(open.map((a) => [Number(a.id), dayOnly(a.application_date instanceof Date ? a.application_date.toISOString() : a.application_date)]));
  out.recent = now.map((r): Row => ({ id: r.id, code: r.code, name: r.name, brand: r.brand, stage: r.stage, stage_label: r.stage_label, waiting_on: r.waiting_on, applied: applied.get(Number(r.id)) }))
    .filter((r) => r.applied >= from && r.applied <= to).sort((x, y) => (x.applied < y.applied ? 1 : x.applied > y.applied ? -1 : Number(y.id) - Number(x.id))).slice(0, 6);
  const people = isSales ? [] : await db.query(
    `select u.id, u.full_name from users u join roles r on r.id = u.role_id where r.name = 'sales' and u.account_status = 'active' and u.archived_at is null order by u.full_name`);
  const bySales = new Map<string, Row>(people.map((p) => [String(p.id), { sales_user_id: p.id, full_name: p.full_name, applicants: 0, overdue: 0, stalled: 0 }]));
  if (!isSales) {
    for (const r of now.filter((x) => x.stage !== 'active')) {
      const key = String(r.sales_id ?? '');
      if (!bySales.has(key)) bySales.set(key, { sales_user_id: r.sales_id ?? null, full_name: r.sales ?? 'No Sales user yet', applicants: 0, overdue: 0, stalled: 0 });
      const row = bySales.get(key)!;
      row.applicants += 1;
      if (r.flag === 'Overdue') row.overdue += 1;
      if (r.flag === 'Stalled') row.stalled += 1;
    }
  }
  out.follow_up = {
    thresholds: { overdue_days: thresholds.overdue_days, stalled_days: thresholds.stalled_days },
    by_sales: [...bySales.values()].sort((x, y) => (y.stalled - x.stalled) || (y.overdue - x.overdue) || String(x.full_name).localeCompare(String(y.full_name))),
    list: flagged.slice(0, 6).map((r) => ({ id: r.id, name: r.name, flag: r.flag, idle_days: r.idle_days, stage_label: r.stage_label, sales: r.sales })), total: flagged.length,
  };
  return ok(c, out);
});
