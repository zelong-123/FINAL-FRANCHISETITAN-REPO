import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  FaBars,
  FaBell,
  FaCommentDots,
  FaWifi,
} from 'react-icons/fa6';
import { useLocation, useNavigate } from 'react-router-dom';
import { api, firstValidationMessage } from '../../../lib/api';
import { titleCase } from '../../../lib/format';
import { getBreadcrumbs } from '../../../lib/routes';
import { getHeaderCrumb, subscribeHeaderCrumb } from '../../../lib/headerCrumbs';
import { NAVIGATION } from '../../../lib/roleAccess';
import { roleTheme } from '../../../lib/roleTheme';
import ProfileModal from './ProfileModal';
import { notificationTarget } from '../../../lib/notificationRoutes';
import {
  bellBadge, defaultTab, followUpCount, hasNewFollowUp, SHAKE_DURATION_MS, SHAKE_EVERY_MS, shouldShake,
} from '../../../lib/bellState';
import { Notice } from '../../ApiUi';
import { FollowUpDialogs } from '../../applicants/FollowUp';
import FollowUpsTab from './FollowUpsTab';
import { useAuth } from '../../../context/AuthContext';
import { useChat } from '../../../context/ChatContext';
import { initialsOf } from '../../../lib/initials';
import NotificationList from './NotificationList';

function initials(name = 'User') {
  return initialsOf(name);
}

/** The red number beside a title. */
const CountMark = ({ label, children }) => <span aria-label={`${children} ${label}`} className="min-w-[18px] h-[18px] px-[5px] inline-grid place-items-center rounded-full bg-danger text-white text-[11px] font-bold leading-none tabular-nums">{children > 99 ? '99+' : children}</span>;

export default function Header({ onMenu, mobileOpen }) {
  const { user, role } = useAuth();
  const { unreadTotal, toggleMessenger, isOpen: chatOpen, isMinimized: chatSmall, closeMessenger } = useChat();
  const location = useLocation();
  const navigate = useNavigate();
  const notificationRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [listTotal, setListTotal] = useState(0);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const listRequest = useRef(0);
  const [error, setError] = useState('');
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);
  // Follow-ups tab (Admin and Sales): the live Overdue / Stalled (/ On hold for Sales) applicants.
  const hasFollowUps = role === 'admin' || role === 'sales';
  const scope = hasFollowUps ? { scope: 'general' } : {};
  const [tab, setTab] = useState('notifications');
  const [followUps, setFollowUps] = useState(null);
  const [followUpNotes, setFollowUpNotes] = useState([]);
  const [followUpError, setFollowUpError] = useState('');
  const [followUpAction, setFollowUpAction] = useState(null);
  const [followUpDone, setFollowUpDone] = useState('');
  const followUpIds = useRef(null);
  const bellIconRef = useRef(null);
  const followUpTotal = hasFollowUps ? followUpCount(followUps || [], role) : 0;
  const [profileOpen, setProfileOpen] = useState(false);
  const [systemStatus, setSystemStatus] = useState('checking');
  const pageCrumbs = getBreadcrumbs(location.pathname, location.search);
  // Prefix the trail with the sidebar section this page belongs to (e.g. Inquiry / Applicant pipeline).
  const sectionGroup = (NAVIGATION[role] || []).find((group) => group.items.some((item) => item.path === location.pathname));
  const sectionCrumb = sectionGroup
    ? { label: sectionGroup.label, path: sectionGroup.items[0].path }
    : null;
  const baseCrumbs = sectionCrumb && pageCrumbs[0]?.label !== sectionCrumb.label
    ? [sectionCrumb, ...pageCrumbs]
    : pageCrumbs;
  // A page can append one crumb for the record it has open (Branches: the open branch).
  // The page crumb before it then links back to that page's default view.
  const contextCrumb = useSyncExternalStore(subscribeHeaderCrumb, getHeaderCrumb, () => null);
  const breadcrumbs = contextCrumb
    ? [
      ...baseCrumbs.slice(0, -1),
      { label: baseCrumbs[baseCrumbs.length - 1].label, path: location.pathname, back: contextCrumb.back },
      contextCrumb,
    ]
    : baseCrumbs;

  /** The newest notifications, or the ones after those on screen. A read one stays in "Unread" until the list opens again. */
  const loadNotifications = async ({ more = false, unread = unreadOnly } = {}) => {
    const request = ++listRequest.current;
    setNotificationLoading(true);
    if (!more) { setNotifications([]); setListTotal(0); }
    try {
      const before = more ? notifications[notifications.length - 1]?.id : undefined;
      const response = await api.get('/notifications', { per_page: 20, ...scope, ...(unread ? { unread_only: 1 } : {}), ...(before ? { before_id: before } : {}) });
      if (request !== listRequest.current) return;
      const rows = response.data || [];
      setNotifications((shown) => (more ? [...shown, ...rows.filter((row) => !shown.some((item) => item.id === row.id))] : rows));
      setListTotal((more ? notifications.length : 0) + Number(response.meta?.total ?? rows.length));
      setError('');
    } catch (requestError) {
      if (request === listRequest.current) setError(firstValidationMessage(requestError));
    } finally {
      if (request === listRequest.current) setNotificationLoading(false);
    }
  };
  const loadMoreRef = useRef(null);
  useEffect(() => { loadMoreRef.current = () => loadNotifications({ more: true }); });
  const loadMore = useCallback(() => { void loadMoreRef.current?.(); }, []);

  // The badge counts every unread notification; the panel lists all of them, a page at a time.
  const refreshUnreadCount = async () => {
    try {
      const response = await api.get('/notifications', { per_page: 1, unread_only: 1, ...scope });
      setUnreadCount(Number(response.meta?.total ?? 0));
    } catch {
      // Keep the last known count when the poll fails.
    }
  };

  /** One shake of the bell icon (transform only: the header layout never moves). */
  const shakeBell = () => {
    const icon = bellIconRef.current;
    if (!icon?.animate) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (!shouldShake({ followUps: 1, reducedMotion })) return;
    icon.animate(
      [0, -16, 14, -12, 10, -6, 4, 0].map((deg) => ({ transform: `rotate(${deg}deg)` })),
      { duration: SHAKE_DURATION_MS, easing: 'ease-in-out' },
    );
  };

  const refreshFollowUps = async () => {
    if (!hasFollowUps) return;
    try {
      const response = await api.get('/applicants/needs-attention');
      const rows = response.data || [];
      const ids = rows.filter((row) => followUpCount([row], role)).map((row) => row.id);
      if (hasNewFollowUp(followUpIds.current, ids)) shakeBell();
      followUpIds.current = ids;
      setFollowUps(rows);
      setFollowUpError('');
    } catch (requestError) {
      setFollowUpError(firstValidationMessage(requestError));
    }
  };

  // Admin: the recent "Follow-up logged" notifications from Sales, under the Follow-ups list.
  const loadFollowUpNotes = async () => {
    if (role !== 'admin') return;
    try {
      const response = await api.get('/notifications', { per_page: 30, scope: 'follow_up' });
      setFollowUpNotes((response.data || []).filter((item) => item.type === 'applicant_follow_up_logged').slice(0, 10));
    } catch {
      // The list above still works.
    }
  };

  // While there are follow-up items the bell shakes about every 12 seconds (never with reduced motion).
  useEffect(() => {
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    if (!shouldShake({ followUps: followUpTotal, reducedMotion })) return undefined;
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') shakeBell();
    }, SHAKE_EVERY_MS);
    return () => window.clearInterval(interval);
  }, [followUpTotal]);

  // The popover list loads when it is opened (toggleNotifications). On mount only the
  // badge count is fetched, so a page load costs one notification request, not two.
  // Live badge: new activity anywhere in the system shows the red count within 30s.
  useEffect(() => {
    const refresh = () => { void refreshUnreadCount(); void refreshFollowUps(); };
    void refreshUnreadCount();
    void refreshFollowUps();
    // Opening a record marks it seen; refresh the badge in the same beat as the
    // sidebar dots instead of waiting for the 30s poll.
    window.addEventListener('herald:notifications-updated', refresh);
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') { void refreshUnreadCount(); void refreshFollowUps(); }
    }, 30000);
    return () => {
      window.removeEventListener('herald:notifications-updated', refresh);
      window.clearInterval(interval);
    };
    // Mount-only polling (as before); the loaders read the current role and state when they run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let mounted = true;
    const checkHealth = async () => {
      try {
        await api.get('/health', undefined, { skipAuth: true, timeout: 8000 });
        if (mounted) setSystemStatus('online');
      } catch {
        if (mounted) setSystemStatus('offline');
      }
    };
    void checkHealth();
    const interval = window.setInterval(checkHealth, 60000);
    return () => {
      mounted = false;
      window.clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    const handlePointerDown = (event) => {
      if (open && notificationRef.current && !notificationRef.current.contains(event.target)) setOpen(false);
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  // Notifications and messages are never open together: opening one closes the other.
  const chatShown = chatOpen && !chatSmall;
  useEffect(() => { if (chatShown) setOpen(false); }, [chatShown]);

  const toggleNotifications = async () => {
    const next = !open;
    setOpen(next);
    if (next) {
      if (chatShown) closeMessenger();
      if (hasFollowUps) setTab(defaultTab({ followUps: followUpTotal, generalUnread: unreadCount }));
      void refreshFollowUps();
      void loadFollowUpNotes();
      await loadNotifications();
      // Re-sync the badge and the sidebar dots to the real unread total.
      await refreshUnreadCount();
      window.dispatchEvent(new Event('herald:notifications-updated'));
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch(hasFollowUps ? '/notifications/read-all?scope=general' : '/notifications/read-all', {});
      setNotifications((items) => items.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() })));
      setUnreadCount(0);
      // Clear the on-tab red dots in the same beat as the bell badge.
      window.dispatchEvent(new Event('herald:notifications-updated'));
      setError('');
    } catch (requestError) {
      setError(firstValidationMessage(requestError));
    }
  };

  const markRead = async (item) => {
    if (item.read_at) return;
    try {
      await api.patch(`/notifications/${item.id}/read`, {});
      setNotifications((items) => items.map((row) => (
        row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row
      )));
      setUnreadCount((count) => Math.max(0, count - 1));
      // Sidebar red dots read the same unread set — refresh them without the 30s poll.
      window.dispatchEvent(new Event('herald:notifications-updated'));
    } catch (requestError) {
      setError(firstValidationMessage(requestError));
    }
  };

  /** Mark it as read first (badge and sidebar dots), then open the record it is about (lib/notificationRoutes.js). */
  const openNotification = (item) => {
    void markRead(item);
    setOpen(false);
    const target = notificationTarget(item);
    if (target) navigate(target.path, target.state ? { state: target.state } : undefined);
  };

  /** A follow-up row (or note): open the applicant at its Follow-up section. */
  const openFollowUp = (applicantId) => {
    setOpen(false);
    if (applicantId) navigate('/applicants', { state: { focusApplicantId: applicantId, focusFollowUp: true } });
  };
  const showFollowUps = hasFollowUps && tab === 'follow_ups';
  const badge = bellBadge({ followUps: followUpTotal, generalUnread: unreadCount });

  return (
    <header className="herald-header sticky top-0 z-40 min-h-[var(--header-height)] flex items-center justify-between gap-5 p-[0_clamp(18px,_3vw,_34px)] border-b border-b-line [background:color-mix(in_srgb,_var(--bg)_82%,_transparent)] [backdrop-filter:blur(22px)_saturate(140%)] max-[681px]:later:p-[0_13px]">
      <div className="flex items-center min-w-0 gap-3">
        <button
          type="button"
          className="w-[40px] h-[40px] place-items-center flex-[0_0_auto] p-0 border border-transparent rounded-[12px] text-text-secondary [background:transparent] [transition:color_.18s_ease,_background_.18s_ease,_border-color_.18s_ease,_transform_.18s_ease] hover:text-text hover:[background:var(--hover)] hover:border-line hover:[transform:translateY(-1px)] later:hidden max-[861px]:later-2:inline-grid"
          onClick={onMenu}
          aria-label="Toggle navigation"
          aria-expanded={mobileOpen}
        >
          <FaBars />
        </button>
        <nav aria-label="Breadcrumb" className="min-w-0 flex flex-col gap-1">
          <ol className="m-0 p-0 list-none flex items-center flex-wrap min-w-0 gap-[6px] text-[13px] font-[790] tracking-[-.01em]">
            {breadcrumbs.map((crumb, index) => {
              const isLast = index === breadcrumbs.length - 1;
              return (
                <li key={`${crumb.label}-${index}`} className="flex items-center gap-[6px] min-w-0" aria-current={isLast ? 'page' : undefined}>
                  {index > 0 && <span className="text-muted font-[600]" aria-hidden="true">/</span>}
                  {crumb.path && !isLast ? (
                    <button
                      type="button"
                      className="p-0 border-0 [background:transparent] text-muted text-[14px] font-[600] cursor-pointer hover:text-text hover:underline"
                      onClick={() => (crumb.back ? crumb.back() : navigate(crumb.path))}
                    >
                      {crumb.label}
                    </button>
                  ) : (
                    <strong className="text-text text-[16px] font-[800] whitespace-nowrap overflow-hidden text-ellipsis">{crumb.label}</strong>
                  )}
                </li>
              );
            })}
          </ol>
        </nav>
      </div>

      <div className="header-right flex items-center gap-3 [&>*]:self-center">
        <div className={`flex items-center gap-[7px] min-h-[32px] p-[0_10px] border border-line rounded-[999px] text-muted [background:var(--surface-subtle)] text-[9px] font-[760] [&_svg]:text-[10px] max-[861px]:[&_span]:hidden max-[861px]:w-[34px] max-[861px]:justify-center max-[861px]:later:p-0 max-[681px]:later:hidden system-${systemStatus}`} title={`API status: ${systemStatus}`}>
          <FaWifi aria-hidden="true" />
          <span>{systemStatus === 'checking' ? 'Checking' : systemStatus === 'online' ? 'Live' : 'Offline'}</span>
        </div>

        <button
          type="button"
          className="relative w-[40px] h-[40px] inline-grid place-items-center flex-[0_0_auto] p-0 border border-transparent rounded-[12px] text-text-secondary [background:transparent] [transition:color_.18s_ease,_background_.18s_ease,_border-color_.18s_ease,_transform_.18s_ease] hover:text-text hover:[background:var(--hover)] hover:border-line hover:[transform:translateY(-1px)]"
          onClick={toggleMessenger}
          aria-label={`Live Messenger${unreadTotal ? `, ${unreadTotal} unread` : ''}`}
          title="Messages"
        >
          <FaCommentDots />
          {unreadTotal > 0 && <span className="absolute right-[2px] top-[1px] min-w-[17px] h-[17px] grid place-items-center p-[0_4px] border-[2px] border-bg rounded-[999px] text-[#fff] [background:var(--danger)] [box-shadow:0_4px_10px_color-mix(in_srgb,_var(--danger)_30%,_transparent)] text-[8px] font-[850]">{unreadTotal > 99 ? '99+' : unreadTotal}</span>}
        </button>

        <div className="relative" ref={notificationRef}>
          <button
            type="button"
            className="w-[40px] h-[40px] inline-grid place-items-center flex-[0_0_auto] p-0 border border-transparent rounded-[12px] text-text-secondary [background:transparent] [transition:color_.18s_ease,_background_.18s_ease,_border-color_.18s_ease,_transform_.18s_ease] hover:text-text hover:[background:var(--hover)] hover:border-line hover:[transform:translateY(-1px)]"
            onClick={toggleNotifications}
            aria-label={`Notifications${unreadCount ? `, ${unreadCount} unread` : ''}${followUpTotal ? `, ${followUpTotal} follow-up${followUpTotal === 1 ? '' : 's'}` : ''}`}
            aria-expanded={open}
          >
            <span ref={bellIconRef} className="inline-grid place-items-center [transform-origin:50%_15%]"><FaBell /></span>
            {badge > 0 && <span className="absolute right-[2px] top-[1px] min-w-[17px] h-[17px] grid place-items-center p-[0_4px] border-[2px] border-bg rounded-[999px] text-[#fff] [background:var(--danger)] [box-shadow:0_4px_10px_color-mix(in_srgb,_var(--danger)_30%,_transparent)] text-[8px] font-[850]">{badge > 99 ? '99+' : badge}</span>}
          </button>

          {open && (
            <section aria-label="Notifications" className="absolute right-0 top-[48px] z-[60] w-[400px] max-h-[min(600px,calc(100vh-84px))] flex flex-col overflow-hidden border border-line-strong rounded-[12px] bg-panel shadow-xl [animation:popoverIn_.16s_ease-out_both] max-[520px]:fixed max-[520px]:top-[62px] max-[520px]:left-[10px] max-[520px]:right-[10px] max-[520px]:w-auto">
              <div className="flex-none flex items-end justify-between gap-3 px-[16px] pt-[6px] border-b border-line">
                {hasFollowUps ? (
                  <div role="tablist" aria-label="Notification sections" className="flex items-end gap-[18px]">
                    {[['notifications', 'Notifications', unreadCount], ['follow_ups', 'Follow-ups', followUpTotal]].map(([key, label, count]) => (
                      <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
                        className={`ui-focus inline-flex items-center gap-[7px] min-h-[42px] -mb-px px-0 bg-transparent border-0 border-b-2 border-solid text-[14px] font-semibold cursor-pointer transition-colors duration-150 ${tab === key ? 'border-[#6366f1] text-text' : 'border-transparent text-muted hover:text-text'}`}>
                        {label}{count > 0 && <CountMark label={key === 'notifications' ? 'unread' : 'to follow up'}>{count}</CountMark>}
                      </button>
                    ))}
                  </div>
                ) : (
                  <h2 className="m-0 inline-flex items-center gap-[7px] min-h-[42px] text-[14px] font-semibold text-text">Notifications{unreadCount > 0 && <CountMark label="unread">{unreadCount}</CountMark>}</h2>
                )}
              </div>
              {showFollowUps ? null : (
                <div className="flex-none flex items-center justify-between gap-3 px-[16px] py-[8px] border-b border-line">
                  <div role="group" aria-label="Show" className="flex gap-[14px]">
                    {[[false, 'All'], [true, 'Unread']].map(([value, label]) => (
                      <button key={label} type="button" aria-pressed={unreadOnly === value} onClick={() => { if (unreadOnly === value) return; setUnreadOnly(value); void loadNotifications({ unread: value }); }}
                        className={`ui-focus min-h-[24px] p-0 border-0 bg-transparent text-[12.5px] cursor-pointer ${unreadOnly === value ? 'font-semibold text-text' : 'text-muted hover:text-text'}`}>{label}</button>
                    ))}
                  </div>
                  <button type="button" onClick={markAllRead} disabled={!unreadCount} className="ui-focus min-h-[24px] p-0 border-0 bg-transparent text-[12.5px] font-semibold text-accent-text cursor-pointer hover:underline disabled:text-muted disabled:no-underline disabled:cursor-default">Mark all as read</button>
                </div>
              )}
              <div className="min-h-0 overflow-y-auto [overscroll-behavior:contain] [scrollbar-width:thin]">
              {showFollowUps ? (
                <FollowUpsTab
                  role={role}
                  items={followUps}
                  notes={followUpNotes}
                  loading={followUps === null}
                  error={followUpError}
                  onOpen={(row) => openFollowUp(row.id)}
                  onOpenNote={(note) => {
                    // Not counted in the Notifications badge, so mark it read without touching that count.
                    if (!note.read_at) void api.patch(`/notifications/${note.id}/read`, {}).catch(() => {});
                    openFollowUp(note.data?.applicant_id);
                  }}
                  onAction={(kind, row) => setFollowUpAction({ kind, applicant: row })}
                />
              ) : (
                <NotificationList role={role} items={notifications} total={listTotal} unreadOnly={unreadOnly} loading={notificationLoading} error={error} onOpen={openNotification} onMore={loadMore} />
              )}
              </div>
            </section>
          )}
          {/* Outside the panel: a click inside the dialog closes the panel, never the dialog. */}
          <FollowUpDialogs
            action={followUpAction}
            onClose={() => setFollowUpAction(null)}
            onDone={async (message) => {
              setFollowUpAction(null);
              await refreshFollowUps();
              setFollowUpDone(message);
            }}
          />
          <Notice type="success">{followUpDone}</Notice>
        </div>

        {/* Profile button: round avatar + white initials, applies to every role */}
        <button
          type="button"
          className="group flex items-center gap-[10px] min-w-0 ml-[6px] py-[4px] pl-[4px] pr-[12px] border border-transparent rounded-full text-left [background:transparent] [font-family:inherit] cursor-pointer [transition:background_.18s_ease,_border-color_.18s_ease] hover:[background:var(--hover)] hover:border-line focus-visible:[outline:2px_solid_var(--accent)] focus-visible:[outline-offset:2px] max-[681px]:pr-[4px] max-[681px]:ml-[1px]"
          title={`${user?.full_name || 'User'} · ${titleCase(role)}`}
          onClick={() => setProfileOpen(true)}
          aria-haspopup="dialog"
        >
          <span
            className="w-[38px] h-[38px] shrink-0 grid place-items-center rounded-full border-2 text-[#fff] text-[15px] font-bold leading-none uppercase select-none"
            style={{ background: roleTheme(role).avatar, borderColor: `${roleTheme(role).solid}59`, boxShadow: `0 6px 16px ${roleTheme(role).shadow}` }}
            aria-hidden="true"
          >
            {initials(user?.full_name)}
          </span>
          <div className="min-w-0 flex flex-col gap-[2px] max-[681px]:hidden">
            <strong className="block max-w-[170px] overflow-hidden text-text text-[11px] font-[760] leading-tight text-ellipsis whitespace-nowrap max-[1121px]:max-w-[120px]">
              {user?.full_name || 'User'}
            </strong>
            <span className="block max-w-[170px] overflow-hidden text-muted text-[9px] leading-tight text-ellipsis whitespace-nowrap max-[1121px]:max-w-[120px]">
              {titleCase(role)} workspace
            </span>
          </div>
        </button>
      </div>

      {profileOpen && <ProfileModal onClose={() => setProfileOpen(false)} />}
    </header>
  );
}