import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv, Deps } from './lib/env.ts';
import { authenticate, costingFilter, renderError, role, roleName } from './lib/middleware.ts';
import { ok } from './lib/http.ts';
import { PERMISSIONS, PIPELINE } from './config/roles.ts';
import { authRoutes } from './routes/auth.ts';
import { catalogRoutes } from './routes/catalog.ts';
import { chatRoutes } from './routes/chat.ts';
import { notificationRoutes } from './routes/notifications.ts';
import { userRoutes } from './routes/users.ts';
import { archiveRoutes, inquiryRoutes } from './routes/inquiries.ts';
import { applicantRoutes } from './routes/applicants.ts';
import { followUpRoutes } from './routes/followUp.ts';
import { requirementRoutes } from './routes/requirements.ts';
import { paymentRecordRoutes } from './routes/paymentRecord.ts';
import { activityRoutes } from './routes/activities.ts';
import { sessionRoutes } from './routes/scheduleSessions.ts';
import { inventoryRoutes } from './routes/inventory.ts';
import { supplyRoutes } from './routes/supply.ts';
import { brandProductRoutes } from './routes/brandProducts.ts';
import { workspaceRoutes } from './routes/branchWorkspace.ts';
import { portalRoutes } from './routes/branchPortal.ts';
import { branchRoutes } from './routes/branches.ts';
import { profitTrackRoutes } from './routes/profittrack.ts';
import { forecastRoutes } from './routes/estimatedRequirement.ts';
import { analyticsRoutes } from './routes/analytics.ts';
import { dashboardRoutes } from './routes/dashboard.ts';
import { barangaysOf, locationReference } from './services/psgc.ts';
import { redesignRoutes } from './routes/redesign.ts';
import { publicRoutes } from './routes/publicRoutes.ts';
import { BUILD } from './build-info.ts';
import { syncScheduleNotices } from './services/schedule/notices.ts';
import { closeOverdueApprovals } from './services/schedule/approval.ts';
import { loadScheduleLimits } from './services/schedule/settings.ts';

export function createApp(deps: Deps, allowedOrigins: string[] = ['*']) {
  const app = new Hono<AppEnv>().basePath('/api/v1');

  app.use('*', cors({
    origin: allowedOrigins.includes('*') ? '*' : allowedOrigins,
    // x-link-session: the applicant's session on the Applicant link (after the emailed code).
    allowHeaders: ['authorization', 'content-type', 'x-client-info', 'apikey', 'x-link-session'],
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    exposeHeaders: ['content-disposition', 'x-template-rows'],
  }));
  app.use('*', async (c, next) => { c.set('deps', deps); await next(); });
  app.use('*', costingFilter);
  // After any schedule change: the applicants concerned get their email. It never fails the change itself.
  // Before: bookings nobody approved in time go back to Sales.
  app.use('*', async (c, next) => {
    if (/\/(activities|schedule-sessions|pipeline)(\/|$)/.test(c.req.path)) {
      try { await closeOverdueApprovals(deps.db); } catch (error) { console.error('Schedule approvals:', error); }
    }
    await next();
    if (c.req.method === 'GET' || c.res.status >= 300 || !/\/(activities|schedule-sessions)(\/|$)/.test(c.req.path)) return;
    try { await syncScheduleNotices(deps.db, String(c.req.header('origin') ?? '')); } catch (error) { console.error('Schedule emails:', error); }
  });
  app.onError(renderError);

  // Public
  app.get('/health', async (c) => {
    let database = 'ok';
    try { await deps.db.query('select 1'); } catch { database = 'unavailable'; }
    return c.json({
      status: database === 'ok' ? 'ok' : 'degraded',
      database,
      time: new Date().toISOString(),
      version: '3.0.0',
      // The deployed code (set by npm run deploy:api; null = deployed another way). Read by the app's version banner.
      commit: BUILD.commit,
      api_tree: BUILD.api_tree,
      deployed_at: BUILD.deployed_at,
    }, database === 'ok' ? 200 : 503);
  });

  // auth/login is public; authRoutes authenticates everything after it.
  app.route('/auth', authRoutes);

  // No sign-in: the public inquiry form and the Applicant link (rules inside routes/publicRoutes.ts).
  app.route('/', publicRoutes);

  for (const path of ['/pipeline', '/pipeline/*']) app.use(path, authenticate);
  app.route('/', redesignRoutes);

  app.use('/chat/*', authenticate);
  app.route('/chat', chatRoutes);

  app.use('/notifications', authenticate);
  app.use('/notifications/*', authenticate);
  app.route('/notifications', notificationRoutes);

  for (const path of ['/users', '/users/*', '/audit-logs']) {
    app.use(path, authenticate, role('admin'));
  }
  app.route('/', userRoutes);

  for (const path of ['/brands', '/brands/*', '/units', '/product-categories', '/product-categories/*', '/locations', '/locations/*', '/products', '/products/*']) {
    app.use(path, authenticate);
  }
  app.route('/', catalogRoutes);

  for (const path of ['/inquiries', '/inquiries/*', '/archive', '/archive/*', '/applicants', '/applicants/*']) {
    app.use(path, authenticate);
  }
  app.route('/', inquiryRoutes);
  app.route('/', archiveRoutes);
  // Registered before the applicant routes' siblings: /applicants/:id/activities/set-again lives here.
  for (const path of ['/activities', '/activities/*', '/schedule-sessions', '/schedule-sessions/*']) {
    app.use(path, authenticate);
  }
  // The Admin scheduling limits (capacity per session, sessions at the same time) are read once per
  // scheduling request, so every rule helper in that request uses the saved values.
  for (const path of ['/activities', '/activities/*', '/schedule-sessions', '/schedule-sessions/*', '/applicants/:applicant/activities/*']) {
    app.use(path, async (_c, next) => { await loadScheduleLimits(deps.db); await next(); });
  }
  app.route('/', requirementRoutes);
  app.route('/', paymentRecordRoutes);
  app.route('/', followUpRoutes);
  app.route('/', applicantRoutes);
  app.route('/', activityRoutes);
  app.route('/', sessionRoutes);

  for (const path of ['/inventories', '/inventories/*', '/warehouse/*', '/inventory-audit-logs', '/inventory-transactions', '/supply-requests', '/supply-requests/*', '/supply-settings', '/brand-products', '/brand-products/*']) {
    app.use(path, authenticate);
  }
  app.route('/', inventoryRoutes);
  app.route('/', supplyRoutes);
  app.route('/', brandProductRoutes);

  for (const path of ['/branch/*', '/branches/*', '/profittrack/*']) app.use(path, authenticate);
  app.route('/', workspaceRoutes);
  app.route('/', portalRoutes);
  app.route('/', branchRoutes);
  app.route('/', profitTrackRoutes);

  for (const path of ['/estimated-requirement', '/estimated-requirement/*', '/analytics/*']) app.use(path, authenticate);
  app.route('/', forecastRoutes);
  app.route('/', analyticsRoutes);
  app.route('/', dashboardRoutes);

  // Built-in PSGC reference list (provinces + cities/municipalities) for the location picker. Read-only.
  app.get('/ph-locations', authenticate, async (c) => {
    c.header('Cache-Control', 'private, max-age=86400');
    return ok(c, await locationReference(deps.db));
  });

  app.get('/ph-locations/:city/barangays', authenticate, async (c) => {
    c.header('Cache-Control', 'private, max-age=86400');
    return ok(c, await barangaysOf(deps.db, c.req.param('city')));
  });

  app.get('/pipeline-config', authenticate, (c) => ok(c, {
    ...PIPELINE,
    role: roleName(c),
    permissions: Object.fromEntries(Object.entries(PERMISSIONS).map(([key, roles]) => [key, roles.includes(roleName(c))])),
  }));

  // SystemController::syncStatus. Panels poll this, so it is one query, not nine.
  app.get('/sync-status', authenticate, async (c) => {
    // A new dot for this user also refreshes the page it is on.
    const dots = (type: string) => `(select max(news_at)::text from record_news where user_id = ${Number(c.get('user').id)} and record_type = '${type}')`;
    const [v] = await deps.db.query(`select
      (select coalesce(max(id), 0) from inventory_transactions) as inventory_version,
      concat_ws(':', (select coalesce(max(id), 0) from supply_requests), (select coalesce(max(id), 0) from supply_request_status_histories),
        coalesce((select max(updated_at)::text from supply_requests), '')) as supply_request_version,
      concat_ws(':', (select coalesce(max(id), 0) from activity_schedules), (select count(*) from activity_schedules),
        coalesce((select max(updated_at)::text from activity_schedules), '')) as activity_version,
      concat_ws(':', (select coalesce(max(id), 0) from applicants), (select count(*) from applicants), coalesce((select max(updated_at)::text from applicants), ''),
        (select coalesce(max(id), 0) from payments), coalesce((select max(updated_at)::text from payments), ''),
        (select coalesce(max(id), 0) from applicant_stage_histories), coalesce((select max(updated_at)::text from applicant_requirements), ''),
        coalesce((select max(updated_at)::text from activity_schedules), ''), (select coalesce(max(id), 0) from signed_documents),
        coalesce((select max(updated_at)::text from applicant_stage_submissions), ''), coalesce((select max(updated_at)::text from application_forms), ''),
        (select coalesce(max(id), 0) from applicant_links), (select coalesce(max(id), 0) from follow_ups), ${dots('applicant')}) as applicant_version,
      concat_ws(':', (select coalesce(max(id), 0) from franchise_inquiries), (select count(*) from franchise_inquiries),
        coalesce((select max(updated_at)::text from franchise_inquiries), ''), (select coalesce(max(id), 0) from follow_ups), ${dots('inquiry')}) as inquiry_version, concat_ws(':', (select count(*) from users), ${dots('user')}) as user_version,
      concat_ws(':', (select coalesce(max(id), 0) from profittrack_operations), coalesce((select max(updated_at)::text from profittrack_production_batches), ''),
        coalesce((select max(updated_at)::text from forecast_closure_periods), ''), (select count(*) from forecast_closure_periods),
        coalesce((select max(updated_at)::text from forecast_week_exclusions), ''), (select count(*) from forecast_week_exclusions),
        coalesce((select max(updated_at)::text from forecast_settings), ''), (select coalesce(max(id), 0) from supply_requests),
        coalesce((select max(updated_at)::text from supply_requests), ''),
        coalesce((select max(updated_at)::text from forecast_material_classes), ''), coalesce((select max(updated_at)::text from profittrack_materials), '')) as forecast_version`);
    return ok(c, { ...v, server_time: new Date().toISOString() });
  });

  // Retired with the Analytics page: blocked for every role.
  app.get('/profittrack/analytics', authenticate, (c) => c.json({ message: 'ProfitTrack analytics is not available.' }, 403));

  // Every Laravel route is ported, so anything else simply does not exist.
  app.all('*', (c) => c.json({ message: 'The requested resource was not found.' }, 404));

  return app;
}
