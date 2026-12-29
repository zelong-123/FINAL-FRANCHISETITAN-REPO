import React, { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { FaBan, FaMagnifyingGlass, FaPen, FaRegCircleCheck, FaShieldHalved, FaUserPlus } from 'react-icons/fa6';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import useLiveRefresh from '../lib/useLiveRefresh';
import useRecordNews from '../lib/useRecordNews';
import { NewsDot, Pager } from '../components/redesign/ui';
import { formatDate, titleCase } from '../lib/format';
import { useAuth } from '../context/AuthContext';
import { EmptyState, Field, Modal, Notice } from '../components/ApiUi';
import { SkeletonShape } from '../components/SkeletonView';
import { PAGE_META, USERS } from '../lib/skeletonSamples';
import { accountBadge, localDateTimeInput } from '../lib/accountStatus';
import { ClearButton } from '../components/Clearable';
import { FILTER_BOX, FILTER_INPUT } from '../components/inquiries/constants';

const blank = { full_name: '', email: '', phone: '', role: 'marketing', applicant_id: '' };

/** Every account type is invited by email. Admin asks for an extra confirmation. */
const CREATE_ROLES = [
  { value: 'marketing', label: 'Marketing' },
  { value: 'sales', label: 'Sales' },
  { value: 'logistics', label: 'Logistics' },
  { value: 'admin', label: 'Admin' },
  { value: 'franchisee', label: 'Franchisee (branch)' },
];

const cleanPhone = (value) => String(value || '').replace(/\D/g, '').slice(0, 11);

const PRIMARY = 'primary-button [-webkit-tap-highlight-color:transparent] min-h-[42px] inline-flex items-center justify-center gap-2 p-[0_16px] border border-transparent rounded-[12px] text-[#fff] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))] [box-shadow:0_12px_28px_color-mix(in_srgb,_var(--accent)_20%,_transparent)] text-[12px] font-[760] tracking-[.01em] [transition:transform_.18s_ease,_box-shadow_.18s_ease,_filter_.18s_ease] [&:hover:not(:disabled)]:[transform:translateY(-2px)] [&:hover:not(:disabled)]:[box-shadow:0_17px_34px_color-mix(in_srgb,_var(--accent)_27%,_transparent)] [&:hover:not(:disabled)]:[filter:saturate(1.08)] later:[&:active:not(:disabled)]:[transform:translateY(0)]';
const DANGER = 'min-h-[42px] inline-flex items-center justify-center gap-2 p-[0_16px] border border-transparent! rounded-[12px] text-[#fff]! bg-[#c9374a]! hover:bg-[#b52f41]! text-[12px] font-[760] disabled:opacity-60';
const FORM_GRID = 'form-grid grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[14px] max-[681px]:later:grid-cols-[1fr]';

// Same rules as the API (services/credentials.ts).
const NAME_PATTERN = /^[\p{L}\p{M} .'’-]+$/u;
const nameProblem = (value) => {
  const name = value.trim();
  if (!name) return 'Full name is required.';
  if (!NAME_PATTERN.test(name) || (name.match(/\p{L}/gu) || []).length < 2) {
    return 'Use letters, spaces, period, hyphen and apostrophe only (no digits or other symbols).';
  }
  return '';
};
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** 9:38 AM — presence timestamps only need the clock in these columns. */
const clock = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }).format(date);
};

const initials = (name) => String(name || '').trim().split(/\s+/).filter(Boolean).map((word) => word[0]).filter((_, i, all) => i === 0 || i === all.length - 1).join('').toUpperCase() || '?';

const TABS = [['staff', 'Staff / Admin'], ['branch', 'Active Franchisees']];
const PILL = 'inline-flex items-center gap-[6px] min-h-[24px] px-[11px] rounded-full border text-[12px] font-semibold whitespace-nowrap';
const PILL_TONE = {
  active: 'border-[#2b6d97] bg-[#143a56] text-[#d3ecfb] light:border-[#a5d0ea] light:bg-[#e3f2fb] light:text-[#10527a]',
  inactive: 'border-[#a32c39] bg-[#6d101b] text-[#ffdfe2] light:border-[#efb4ba] light:bg-[#fdeaec] light:text-[#a11d2b]',
  suspended: 'border-[#a32c39] bg-[#6d101b] text-[#ffdfe2] light:border-[#efb4ba] light:bg-[#fdeaec] light:text-[#a11d2b]',
};
const ROW_BUTTON = 'ui-focus inline-flex items-center justify-center gap-[7px] min-h-[32px] px-[12px] rounded-[8px] border text-[12.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors duration-150 disabled:opacity-50 disabled:cursor-default';
const ROW_PLAIN = `${ROW_BUTTON} border-line bg-surface-strong text-text hover:border-line-strong`;
const ROW_QUIET = `${ROW_BUTTON} border-line bg-surface-strong text-muted hover:border-line-strong hover:text-text`;
const ROW_ACCENT = `${ROW_BUTTON} border-[#433f94] bg-[#2b2768] text-[#e4e2ff] hover:bg-[#363181] light:border-[#c3c0f5] light:bg-[#eceafe] light:text-[#3f37b8] light:hover:bg-[#dfdcfd]`;

export default function Users() {
  const location = useLocation();
  const { user: currentUser } = useAuth();
  const [page, setPage] = useState(1);
  const [tab, setTab] = useState('staff');
  const [roleFilter, setRoleFilter] = useState('');
  // Franchisee: the applicants who may get an account (Approved or Active Franchisee, no account yet).
  const [candidates, setCandidates] = useState({ key: null, status: 'loading', list: [] });
  const [candidateAttempt, setCandidateAttempt] = useState(0);
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [confirmAdmin, setConfirmAdmin] = useState(false);
  const [form, setForm] = useState(blank);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState('');
  const [success, setSuccess] = useState('');
  // Archive (suspend): a warning first, then the window and reason.
  const [archiveTarget, setArchiveTarget] = useState(null);
  const [archiveStep, setArchiveStep] = useState('warn');
  const [archiveForm, setArchiveForm] = useState({ from: '', until: '', reason: '' });
  const [archiveError, setArchiveError] = useState('');
  const [busy, setBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState(null);
  const [editing, setEditing] = useState(null); // { user, full_name, email, phone, role }
  const [editError, setEditError] = useState('');
  const [offTarget, setOffTarget] = useState(null); // the account to deactivate
  const remote = useRemote(async () => api.get('/users', {
    page,
    per_page: 8,
    search,
    role: tab === 'branch' ? 'franchisee' : (roleFilter || 'staff'),
  }), [page, search, tab, roleFilter]);
  useLiveRefresh(() => remote.reload({ silent: true }));
  // The blue dot: a new account, or an answered invite, until the row is clicked.
  const { newsOf, see } = useRecordNews('user', remote.data, remote.reload);
  const tabDot = (key) => tab !== key && (remote.data?.meta?.news_tabs ?? []).includes(key) && <NewsDot news="Something new" className="!mr-0 ml-[8px]" />;
  const waiting = remote.loading; // every new list (tab, role, page, search) loads in the shape of the table
  const visibleUsers = waiting ? USERS : (remote.data?.data || []).filter((user) => {
    const userRole = user.role?.name || user.role;
    return tab === 'branch'
      ? userRole === 'franchisee'
      : ['admin', 'sales', 'marketing', 'logistics'].includes(userRole);
  });

  const isFranchisee = form.role === 'franchisee';
  const candidateKey = showCreate && isFranchisee ? candidateAttempt : null;
  const candidateStatus = candidates.key === candidateKey ? candidates.status : 'loading';
  const candidateList = candidates.key === candidateKey ? candidates.list : [];
  const chosenApplicant = candidateList.find((a) => String(a.id) === String(form.applicant_id)) || null;

  useEffect(() => {
    if (candidateKey === null) return undefined;
    let active = true;
    api.get('/users/franchisee-candidates')
      .then((response) => {
        if (!active) return;
        const list = response.data || [];
        setCandidates({ key: candidateKey, status: list.length ? 'ready' : 'empty', list });
      })
      .catch(() => { if (active) setCandidates({ key: candidateKey, status: 'error', list: [] }); });
    return () => { active = false; };
  }, [candidateKey]);

  // Opened from an applicant ("Create Account"): Franchisee with that applicant chosen.
  useEffect(() => {
    const applicant = location.state?.createFranchiseeFor;
    if (!applicant) return;
    setTab('branch');
    setPage(1);
    setForm({
      ...blank,
      role: 'franchisee',
      applicant_id: String(applicant.applicantId),
      full_name: applicant.full_name || '',
      email: applicant.email || '',
      phone: cleanPhone(applicant.phone),
    });
    setActionError('');
    setShowCreate(true);
    window.history.replaceState({}, document.title, window.location.pathname + window.location.search);
  }, [location.state]);

  const openCreate = () => { setForm(blank); setActionError(''); setShowCreate(true); };
  const closeCreate = () => { setShowCreate(false); setConfirmAdmin(false); setForm(blank); setActionError(''); };

  const changeRole = (role) => {
    // Switching between staff and Franchisee starts the identity fields again.
    const wasFranchisee = form.role === 'franchisee';
    if (wasFranchisee === (role === 'franchisee')) setForm({ ...form, role });
    else setForm({ ...blank, role });
    setActionError('');
  };

  const chooseApplicant = (id) => {
    const applicant = candidateList.find((a) => String(a.id) === String(id));
    setForm({
      ...form,
      applicant_id: id,
      full_name: applicant?.full_name || '',
      email: applicant?.email || '',
      phone: cleanPhone(applicant?.phone),
    });
  };

  const nameError = !isFranchisee && form.full_name ? nameProblem(form.full_name) : '';

  const checkForm = () => {
    if (isFranchisee && !form.applicant_id) return 'Choose the applicant for this Franchisee account.';
    if (!isFranchisee) {
      const problem = nameProblem(form.full_name);
      if (problem) return problem;
    }
    if (!EMAIL_PATTERN.test(form.email.trim())) return 'Enter a valid email address.';
    if (form.phone && !/^[0-9]{11}$/.test(form.phone)) return 'Phone / Contact must be exactly 11 digits, or left empty.';
    return '';
  };

  const sendInvite = async (adminConfirmed = false) => {
    setActionError('');
    setSuccess('');
    const problem = checkForm();
    if (problem) { setActionError(problem); return; }
    // Another Admin has full access: ask first.
    if (form.role === 'admin' && !adminConfirmed) { setConfirmAdmin(true); return; }
    setConfirmAdmin(false);
    setSaving(true);
    try {
      const email = form.email.trim();
      const full_name = (isFranchisee ? (chosenApplicant?.full_name || form.full_name) : form.full_name).trim();
      // The API decides where the email link opens (APP_STAFF_URL / APP_BRANCH_URL); this address is
      // only used when those are not set (local development).
      const invite = {
        email,
        full_name,
        role: form.role,
        phone: form.phone || null,
        redirect_to: `${window.location.origin}/reset-password`,
        ...(form.role === 'admin' ? { confirm_admin: true } : {}),
      };
      const response = isFranchisee
        ? await api.post(`/applicants/${form.applicant_id}/portal-user`, invite)
        : await api.post('/users', invite);
      const created = response.data;
      setShowCreate(false);
      setForm(blank);
      setSuccess(`Invite email sent to ${created?.credentials?.sent_to || created?.email || email}. They set their own password when they open the link.`);
      await remote.reload();
      if (isFranchisee) window.dispatchEvent(new CustomEvent('herald:branch-account-created'));
    } catch (error) {
      setActionError(firstValidationMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const createUser = (event) => { event.preventDefault(); void sendInvite(false); };

  const resend = async (user, action = 'resend-invite') => {
    setActionError('');
    setSuccess('');
    try {
      const response = await api.post(`/users/${user.id}/${action}`);
      setSuccess(response.message || `Invite email sent to ${user.email}.`);
      await remote.reload();
    } catch (error) {
      setActionError(firstValidationMessage(error));
    }
  };

  const confirmCancel = async () => {
    setBusy(true);
    try {
      const response = await api.delete(`/users/${cancelTarget.id}/invite`);
      setSuccess(response.message || `The invitation for ${cancelTarget.email} was cancelled.`);
      setCancelTarget(null);
      await remote.reload();
    } catch (error) {
      setActionError(firstValidationMessage(error));
      setCancelTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const openArchive = (user) => {
    setActionError('');
    setSuccess('');
    setArchiveError('');
    setArchiveStep('warn');
    setArchiveForm({ from: localDateTimeInput(), until: '', reason: '' });
    setArchiveTarget(user);
  };

  const confirmArchive = async (event) => {
    event.preventDefault();
    const from = archiveForm.from ? new Date(archiveForm.from) : new Date();
    const until = archiveForm.until ? new Date(archiveForm.until) : null;
    if (until && until <= from) { setArchiveError('The suspension must end after it starts.'); return; }
    setBusy(true);
    setArchiveError('');
    try {
      const response = await api.post(`/users/${archiveTarget.id}/archive`, {
        suspended_from: from.toISOString(),
        suspended_until: until ? until.toISOString() : null,
        reason: archiveForm.reason.trim() || null,
      });
      const name = archiveTarget.full_name;
      setArchiveTarget(null);
      setSuccess(`${name} was archived${until ? ` until ${formatDate(until, true)}` : ' until an Admin restores them'}. ${response.data?.account_status === 'suspended' ? 'They are signed out now.' : 'The suspension starts at the time you chose.'}`);
      await remote.reload();
    } catch (error) {
      setArchiveError(firstValidationMessage(error));
    } finally {
      setBusy(false);
    }
  };

  const roleOf = (user) => user.role?.name || user.role;
  const openEdit = (user) => {
    setActionError('');
    setSuccess('');
    setEditError('');
    setEditing({ user, full_name: user.full_name || '', email: user.email || '', phone: user.phone || '', role: roleOf(user) });
  };

  const saveEdit = async (event) => {
    event.preventDefault();
    const { user } = editing;
    const next = { full_name: editing.full_name.trim(), email: editing.email.trim(), phone: editing.phone, role: editing.role };
    const problem = nameProblem(next.full_name)
      || (!EMAIL_PATTERN.test(next.email) ? 'Enter a valid email address.' : '')
      || (next.phone !== (user.phone || '') && !/^[0-9]{11}$/.test(next.phone) ? 'Phone / Contact must be exactly 11 digits.' : '');
    if (problem) { setEditError(problem); return; }
    // Only what was changed is sent.
    const before = { full_name: user.full_name || '', email: user.email || '', phone: user.phone || '', role: roleOf(user) };
    const changes = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== before[key]));
    if (!Object.keys(changes).length) { setEditing(null); return; }
    setBusy(true);
    setEditError('');
    try {
      await api.put(`/users/${user.id}`, changes);
      setEditing(null);
      setSuccess(`${next.full_name} was updated.`);
      await remote.reload();
    } catch (error) {
      setEditError(firstValidationMessage(error));
    } finally {
      setBusy(false);
    }
  };

  /** Deactivate: signed out and blocked until activated again. Nothing is deleted. */
  const setAccess = async (user, active) => {
    setActionError('');
    setSuccess('');
    setBusy(true);
    try {
      if (active) await api.put(`/users/${user.id}`, { account_status: 'active' });
      else await api.delete(`/users/${user.id}`);
      setSuccess(active ? `${user.full_name} was activated and can sign in again.` : `${user.full_name} was deactivated and can no longer sign in.`);
      await remote.reload();
    } catch (error) {
      setActionError(firstValidationMessage(error));
    } finally {
      setOffTarget(null);
      setBusy(false);
    }
  };

  const meta = waiting ? remote.data?.meta ?? PAGE_META : remote.data?.meta;
  const paged = { page: meta?.current_page ?? 1, pages: meta?.last_page ?? 1, total: meta?.total ?? 0, perPage: meta?.per_page ?? 8, setPage };
  const cols = tab === 'branch'
    ? 'grid-cols-[minmax(230px,2.4fr)_minmax(110px,1fr)_minmax(120px,1fr)_minmax(150px,1.4fr)_minmax(200px,1.6fr)]'
    : 'grid-cols-[minmax(230px,2.4fr)_minmax(100px,1fr)_minmax(80px,.7fr)_minmax(80px,.7fr)_minmax(150px,1.4fr)_minmax(200px,1.6fr)]';

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px] flex flex-col gap-[18px]">
      <div className="flex flex-col gap-[6px]">
        <h1 className="m-0 text-[26px] leading-tight font-extrabold text-text uppercase tracking-[.02em]">User management</h1>
        <div role="tablist" aria-label="User account types" className="flex flex-wrap items-center gap-1 border-b border-line">
          {TABS.map(([key, label]) => (
            <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => { setTab(key); setPage(1); }}
              className={`ui-focus px-[14px] py-[10px] -mb-px bg-transparent border-0 border-b-2 border-solid text-[14px] font-semibold cursor-pointer ${tab === key ? 'border-[#6366f1] text-text' : 'border-transparent text-muted hover:text-text'}`}>
              {label}{tabDot(key)}
            </button>
          ))}
        </div>
      </div>

      {success && <Notice type="success">{success}</Notice>}
      {(actionError || remote.error) && <Notice type="error">{actionError || remote.error}</Notice>}

      <div className="flex flex-wrap gap-2">
        <label className={`flex-[1_1_260px] ${FILTER_BOX}`}><FaMagnifyingGlass aria-hidden="true" />
          <input value={search} onChange={(e) => { setPage(1); setSearch(e.target.value); }} placeholder="Search by name, email or User ID" aria-label="Search users" className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none placeholder:text-placeholder" />
          <ClearButton show={search} onClear={() => { setPage(1); setSearch(''); }} what="search" />
        </label>
        {tab === 'staff' && (
          <label className={FILTER_BOX}>Role
            <select value={roleFilter} onChange={(e) => { setPage(1); setRoleFilter(e.target.value); }} aria-label="Filter by role" className={FILTER_INPUT}>
              <option value="">All roles</option>
              {['admin', 'marketing', 'sales', 'logistics'].map((item) => <option key={item} value={item}>{titleCase(item)}</option>)}
            </select>
            <ClearButton show={roleFilter} onClear={() => { setPage(1); setRoleFilter(''); }} what="role" />
          </label>
        )}
        <button type="button" className="ui-btn ui-btn-primary" onClick={openCreate}><FaUserPlus aria-hidden="true" /> New user</button>
      </div>

      <section className="border border-line rounded-[10px] bg-panel overflow-hidden">
        <SkeletonShape when={waiting} label="Loading users">
        {!visibleUsers.length ? (
          (tab === 'branch' && !search.trim()
            ? <EmptyState art="people" label="No *franchisee accounts* yet" detail="Create one for an approved applicant. Archived accounts are in Admin settings." />
            : <EmptyState art={search.trim() ? 'search' : 'people'} label={search.trim() ? 'No *users* found' : 'No *users* with this role'} detail={search.trim() ? 'Check the spelling. Archived users are in Admin settings.' : 'Choose another role. Archived users are in Admin settings.'} />)
        ) : (
          <div role="table" aria-label={tab === 'branch' ? 'Franchisee accounts' : 'Staff accounts'} className="overflow-x-auto">
            <div role="row" className={`grid ${cols} gap-x-5 items-center min-w-[880px] px-5 min-h-[46px] border-b border-line bg-panel-2 text-[11.5px] font-bold uppercase tracking-[.06em] text-muted`}>
              {['User', 'Role', ...(tab === 'branch' ? ['Created'] : ['Time in', 'Time out']), 'Status'].map((head) => <span key={head} role="columnheader">{head}</span>)}
              <span role="columnheader" className="text-right">Actions</span>
            </div>
            {visibleUsers.map((user) => {
              const presence = user.presence || {};
              const isSelf = String(user.id) === String(currentUser?.id);
              const badge = accountBadge(user, presence);
              const pending = ['invited', 'expired', 'declined'].includes(user.invite_state);
              const role = roleOf(user);
              return (
                <div role="row" key={user.id} onClick={() => see(user)} className={`grid ${cols} gap-x-5 items-center min-w-[880px] px-5 py-[13px] border-b border-line text-[13.5px] text-text ${newsOf(user) ? 'cursor-pointer hover:bg-hover' : ''}`}>
                  <span role="cell" className="flex items-center gap-[13px] min-w-0">
                    <span aria-hidden="true" className={`flex-none grid place-items-center w-[38px] h-[38px] rounded-full border text-[12.5px] font-bold ${isSelf ? 'border-[#6366f1] bg-[#4f46e5] text-white' : badge.key === 'active' ? 'border-[#433f94] bg-[#2b2768] text-[#e4e2ff] light:border-[#c3c0f5] light:bg-[#eceafe] light:text-[#3f37b8]' : 'border-line-strong bg-surface-strong text-text-secondary'}`}>{initials(user.full_name)}</span>
                    <span className="flex flex-col gap-[2px] min-w-0">
                      <span className="flex items-center min-w-0 text-[15px] font-bold"><NewsDot news={newsOf(user)} /><span className="truncate">{user.full_name}</span></span>
                      <span className="text-[12.5px] text-muted truncate">{user.email}</span>
                      {user.user_code && <span className="font-mono text-[11.5px] text-text-secondary">{user.user_code}</span>}
                    </span>
                  </span>
                  <span role="cell"><span className={`${PILL} ${role === 'admin' ? 'border-[#433f94] bg-[#2b2768] text-[#e4e2ff] light:border-[#c3c0f5] light:bg-[#eceafe] light:text-[#3f37b8]' : 'border-line-strong bg-input-bg text-text'}`}>{titleCase(role)}</span></span>
                  {tab === 'branch' ? <span role="cell">{formatDate(user.created_at)}</span> : (
                    <>
                      <span role="cell" className="tabular-nums">{clock(presence.time_in)}</span>
                      <span role="cell" className="tabular-nums">{clock(presence.time_out)}</span>
                    </>
                  )}
                  <span role="cell" className="flex flex-col items-start gap-[4px] min-w-0">
                    <span className={`${PILL} ${PILL_TONE[badge.key] ?? ''}`} style={badge.style}><span aria-hidden="true" className={`w-[7px] h-[7px] rounded-full ${badge.key === 'active' ? 'bg-[#38bdf8]' : 'bg-current'}`} />{badge.label}</span>
                    {badge.detail && <span className="text-[11.5px] text-muted">{badge.detail}</span>}
                  </span>
                  <span role="cell" className="flex justify-end gap-2">
                    {isSelf ? (
                      <span className={`${PILL} min-h-[28px] border-line-strong bg-input-bg text-text-secondary`}><FaShieldHalved aria-hidden="true" className="text-[11px]" />Your account</span>
                    ) : pending ? (
                      <>
                        <button type="button" className={ROW_PLAIN} aria-label={`Resend the invite to ${user.full_name}`} onClick={() => void resend(user)}>Resend invite</button>
                        <button type="button" className={ROW_QUIET} aria-label={`Cancel the invite of ${user.full_name}`} onClick={() => { setActionError(''); setSuccess(''); setCancelTarget(user); }}>Cancel</button>
                      </>
                    ) : (
                      <>
                        <button type="button" className={ROW_PLAIN} aria-label={`Edit ${user.full_name}`} onClick={() => openEdit(user)}><FaPen aria-hidden="true" className="text-[11px]" />Edit</button>
                        {user.account_status === 'active'
                          ? <button type="button" className={ROW_QUIET} aria-label={`Deactivate ${user.full_name}`} onClick={() => { setActionError(''); setSuccess(''); setOffTarget(user); }}><FaBan aria-hidden="true" className="text-[12px]" />Deactivate</button>
                          : <button type="button" className={ROW_ACCENT} disabled={busy} aria-label={`Activate ${user.full_name}`} onClick={() => void setAccess(user, true)}><FaRegCircleCheck aria-hidden="true" className="text-[13px]" />Activate</button>}
                      </>
                    )}
                  </span>
                </div>
              );
            })}
          </div>
        )}
        <div className="-mt-px"><Pager paged={paged} label="users" marks={waiting ? [] : remote.data?.meta?.news_pages ?? []} /></div>
        </SkeletonShape>
      </section>

      {showCreate && (
        <Modal
          title={isFranchisee ? 'Invite a branch account' : 'Invite a user'}
          onClose={closeCreate}
          footer={(
            <>
              <button type="button" onClick={closeCreate}>Cancel</button>
              <button className={PRIMARY} form="user-form" disabled={saving || Boolean(nameError) || (isFranchisee && !form.applicant_id)}>
                {saving ? 'Sending…' : 'Send invite'}
              </button>
            </>
          )}
        >
          <Notice type="error">{actionError}</Notice>
          <form id="user-form" className={FORM_GRID} onSubmit={createUser}>
            <Field label="Role" required>
              <select value={form.role} onChange={(e) => changeRole(e.target.value)} aria-label="Role">
                {CREATE_ROLES.map((role) => <option key={role.value} value={role.value}>{role.label}</option>)}
              </select>
            </Field>
            {isFranchisee ? (
              <Field label="Full name" required hint="Approved or Active Franchisee applicants without an account.">
                {candidateStatus === 'error' ? (
                  <span className="grid gap-2" role="alert">
                    <span className="text-[#ff9ca3]">Could not load the applicants. Try again.</span>
                    <button type="button" className="w-fit" onClick={() => setCandidateAttempt((n) => n + 1)}>Retry</button>
                  </span>
                ) : candidateStatus === 'empty' ? (
                  <span className="text-[#f4e3b0]" role="alert">No approved or active franchisee without an account.</span>
                ) : (
                  <select required value={form.applicant_id} onChange={(e) => chooseApplicant(e.target.value)} aria-label="Full name" disabled={candidateStatus === 'loading'}>
                    <option value="">{candidateStatus === 'loading' ? 'Loading applicants…' : 'Choose an applicant…'}</option>
                    {candidateList.map((a) => (
                      <option key={a.id} value={a.id}>{a.full_name}{a.applicant_code ? ` · ${a.applicant_code}` : ''} · {a.status === 'active_franchisee' ? 'Active Franchisee' : 'Approved'}</option>
                    ))}
                  </select>
                )}
              </Field>
            ) : (
              <Field label="Full name" required hint={nameError || 'Letters, spaces, period, hyphen and apostrophe only.'}>
                <input required value={form.full_name} maxLength={255} autoComplete="off" aria-invalid={Boolean(nameError)} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
              </Field>
            )}
            <Field label="Email (their username)" required>
              <input required type="email" maxLength={255} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Phone / Contact" hint="Optional. Exactly 11 digits, e.g. 09123456789.">
              <input inputMode="numeric" maxLength={11} pattern="[0-9]{11}" value={form.phone} onChange={(e) => setForm({ ...form, phone: cleanPhone(e.target.value) })} />
            </Field>
            {isFranchisee && chosenApplicant && (
              <Field label="Preferred Branch Type">
                <input readOnly value={chosenApplicant.preferred_brand?.name || 'Not specified'} />
              </Field>
            )}
            <p className="col-span-full m-0 text-muted text-[0.8rem]">
              An invitation is emailed to this address. They open it, set their own password and accept.
              {isFranchisee ? ' An Approved applicant becomes Active Franchisee when they accept.' : ''}
            </p>
          </form>
        </Modal>
      )}

      {editing && (
        <Modal
          title={`Edit ${editing.user.full_name}`}
          onClose={() => setEditing(null)}
          footer={(
            <>
              <button type="button" onClick={() => setEditing(null)}>{roleOf(editing.user) === 'franchisee' ? 'Close' : 'Cancel'}</button>
              {roleOf(editing.user) !== 'franchisee' && <button className={PRIMARY} form="edit-user-form" disabled={busy}>{busy ? 'Saving…' : 'Save changes'}</button>}
            </>
          )}
        >
          <Notice type="error">{editError}</Notice>
          {roleOf(editing.user) === 'franchisee' ? (
            <p className="m-0 text-[14px] leading-[1.6]">The name, email and phone of a branch account come from its applicant record. Change them there.</p>
          ) : (
            <form id="edit-user-form" className={FORM_GRID} onSubmit={saveEdit}>
              <Field label="Full name" required>
                <input required value={editing.full_name} maxLength={255} autoComplete="off" onChange={(e) => setEditing({ ...editing, full_name: e.target.value })} />
              </Field>
              <Field label="Role" required hint={roleOf(editing.user) === 'admin' ? 'The Admin role cannot be changed.' : undefined}>
                <select value={editing.role} disabled={roleOf(editing.user) === 'admin'} onChange={(e) => setEditing({ ...editing, role: e.target.value })} aria-label="Role">
                  {(roleOf(editing.user) === 'admin' ? ['admin'] : ['marketing', 'sales', 'logistics']).map((role) => <option key={role} value={role}>{titleCase(role)}</option>)}
                </select>
              </Field>
              <Field label="Email (their username)" required>
                <input required type="email" maxLength={255} value={editing.email} onChange={(e) => setEditing({ ...editing, email: e.target.value })} />
              </Field>
              <Field label="Phone / Contact" hint="Exactly 11 digits, e.g. 09123456789.">
                <input inputMode="numeric" maxLength={11} value={editing.phone} onChange={(e) => setEditing({ ...editing, phone: cleanPhone(e.target.value) })} />
              </Field>
            </form>
          )}
          <div className="flex flex-wrap items-center gap-2 mt-[18px] pt-[16px] border-t border-line">
            {editing.user.account_status === 'active' && <button type="button" className={ROW_PLAIN} onClick={() => { const { user } = editing; setEditing(null); void resend(user, 'send-password-reset'); }}>Send password reset</button>}
            <button type="button" className={ROW_PLAIN} onClick={() => { const { user } = editing; setEditing(null); openArchive(user); }}>Archive (suspend)</button>
          </div>
        </Modal>
      )}

      {offTarget && (
        <Modal
          title={`Deactivate ${offTarget.full_name}?`}
          size="small"
          onClose={() => setOffTarget(null)}
          footer={(
            <>
              <button type="button" onClick={() => setOffTarget(null)}>Cancel</button>
              <button type="button" className={DANGER} disabled={busy} onClick={() => void setAccess(offTarget, false)}>{busy ? 'Deactivating…' : 'Deactivate'}</button>
            </>
          )}
        >
          <p className="m-0 text-[14px] leading-[1.6]">They are signed out now and cannot sign in until an Admin activates the account again. Their records stay.</p>
        </Modal>
      )}

      {confirmAdmin && (
        <Modal
          title="Create another Admin?"
          size="small"
          onClose={() => setConfirmAdmin(false)}
          footer={(
            <>
              <button type="button" onClick={() => setConfirmAdmin(false)}>Go back</button>
              <button type="button" className={PRIMARY} disabled={saving} onClick={() => sendInvite(true)}>{saving ? 'Sending…' : 'Yes, invite this Admin'}</button>
            </>
          )}
        >
          <p className="m-0 text-[14px] leading-[1.6]">You are creating another Admin with full access.</p>
          <p className="m-[8px_0_0] text-[13px] text-muted">{form.full_name || 'This person'} ({form.email}) will be able to manage every user, applicant, branch and setting. This is recorded in the audit log.</p>
        </Modal>
      )}

      {cancelTarget && (
        <Modal
          title="Cancel this invitation?"
          size="small"
          onClose={() => setCancelTarget(null)}
          footer={(
            <>
              <button type="button" onClick={() => setCancelTarget(null)}>Keep it</button>
              <button type="button" className={DANGER} disabled={busy} onClick={confirmCancel}>{busy ? 'Cancelling…' : 'Cancel invite'}</button>
            </>
          )}
        >
          <p className="m-0 text-[14px] leading-[1.6]">The invitation for <strong>{cancelTarget.email}</strong> is removed completely, with its pending sign-in. The email link stops working.</p>
          <p className="m-[8px_0_0] text-[13px] text-muted">You can invite the same address again later.</p>
        </Modal>
      )}

      {archiveTarget && (
        <Modal
          title={`Archive ${archiveTarget.full_name}`}
          onClose={() => setArchiveTarget(null)}
          size="small"
          footer={archiveStep === 'warn' ? (
            <>
              <button type="button" onClick={() => setArchiveTarget(null)}>Cancel</button>
              <button type="button" className={PRIMARY} onClick={() => setArchiveStep('form')}>Continue</button>
            </>
          ) : (
            <>
              <button type="button" onClick={() => setArchiveStep('warn')}>Back</button>
              <button className={DANGER} form="archive-form" disabled={busy}>{busy ? 'Archiving…' : 'Confirm'}</button>
            </>
          )}
        >
          {archiveStep === 'warn' ? (
            <p className="m-0 text-[14px] leading-[1.6]">
              Archiving this user will suspend their account. They won&apos;t be able to sign in until the suspension ends or an Admin restores them.
            </p>
          ) : (
            <>
              <Notice type="error">{archiveError}</Notice>
              <form id="archive-form" className={FORM_GRID} onSubmit={confirmArchive}>
                <Field label="Suspension start" required hint="Now, or a later date and time.">
                  <input required type="datetime-local" value={archiveForm.from} onChange={(e) => setArchiveForm({ ...archiveForm, from: e.target.value })} />
                </Field>
                <Field label="End (optional)" hint="Empty: until an Admin restores them. Restored automatically after this time.">
                  <input type="datetime-local" min={archiveForm.from} value={archiveForm.until} onChange={(e) => setArchiveForm({ ...archiveForm, until: e.target.value })} />
                </Field>
                <Field label="Reason (optional)" full>
                  <textarea rows={3} maxLength={2000} value={archiveForm.reason} onChange={(e) => setArchiveForm({ ...archiveForm, reason: e.target.value })} placeholder="e.g. On leave, left the company" />
                </Field>
              </form>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
