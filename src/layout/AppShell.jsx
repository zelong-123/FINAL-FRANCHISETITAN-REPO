import React, { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import Sidebar from '../components/ADMIN/HeaderAndNav/Sidebar';
import Header from '../components/ADMIN/HeaderAndNav/Header';
import ApiVersionBanner from '../components/ApiVersionBanner';
import MessengerWidget from '../components/Messenger/MessengerWidget';
import { getRouteTitle } from '../lib/routes';
import { api } from '../lib/api';
import { notificationPage } from '../lib/notificationRoutes';
import { useAuth } from '../context/AuthContext';

const SIDEBAR_KEY = 'herald_sidebar_collapsed';

export default function AppShell() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(SIDEBAR_KEY) === '1');
  // The maximized month calendar needs the room: the navigation is small until it closes. The user's own choice is kept.
  const [makeRoom, setMakeRoom] = useState(false);
  useEffect(() => {
    const onRoom = (event) => setMakeRoom(Boolean(event.detail));
    window.addEventListener('herald:make-room', onRoom);
    return () => window.removeEventListener('herald:make-room', onRoom);
  }, []);
  const small = collapsed || makeRoom;
  const [mobileOpen, setMobileOpen] = useState(false);
  const [arrivedAt, setArrivedAt] = useState(''); // the page whose opening motion is done
  const [unreadByPath, setUnreadByPath] = useState({});
  // Blue dots: Sales marked an activity Complete (Admin's Applicants nav).
  const [blueByPath, setBlueByPath] = useState({});
  const location = useLocation();
  const { role } = useAuth();
  // New stock alerts (Low + Critical) on the Branches item: same source as the Branches cards.
  const [countByPath, setCountByPath] = useState({});
  // Blue numbers (Inquiries, Applicants, Activities, Supply requests): items waiting on this user.
  const [taskByPath, setTaskByPath] = useState({});

  // Blue dots on module tabs: unread notifications grouped by the page they open.
  // The same effect also listens for the Header bell's instant
  // "herald:notifications-updated" broadcast, so dots clear without the 30s poll.
  useEffect(() => {
    const loadUnread = async (fresh) => {
      try {
        const response = await api.get('/notifications', { per_page: 100, unread_only: 1 });
        const counts = {};
        const blue = {};
        (response.data || []).forEach((item) => {
          const path = notificationPage(item);
          if (!path) return;
          if (item.type === 'applicant_activity_completed') blue[path] = (blue[path] || 0) + 1;
          else counts[path] = (counts[path] || 0) + 1;
        });
        setUnreadByPath(counts);
        setBlueByPath(blue);
      } catch {
        // Keep the last known dots when the poll fails.
      }
      if (['admin', 'sales', 'marketing', 'logistics'].includes(role)) {
        // Blue numbers on Inquiries, Applicants, Activities and Supply requests: work waiting on this user.
        try {
          const n = (await api.get('/pipeline/nav-counts', fresh ? { fresh: 1 } : {})).data ?? {};
          setTaskByPath({ '/inquiries': Number(n.inquiries || 0), '/applicants': Number(n.applicants || 0), '/activities': Number(n.activities || 0), ...('supply' in n ? { '/supply-requests': Number(n.supply) } : {}) });
        } catch {
          // Keep the last known badges.
        }
      }
      if (['admin', 'logistics'].includes(role)) {
        try {
          const alerts = await api.get('/branches/stock-alerts');
          const fresh = alerts.data?.new_counts || {};
          setCountByPath((m) => ({ ...m, '/branches': Number(fresh.low || 0) + Number(fresh.critical || 0) }));
        } catch {
          // Keep the last known badge.
        }
      }
    };
    const refresh = () => void loadUnread(false);
    const refreshNow = () => void loadUnread(true); // after an action: not the reused answer
    window.addEventListener('herald:notifications-updated', refresh);
    window.addEventListener('herald:nav-counts', refreshNow);
    window.addEventListener('herald:stock-alerts-updated', refresh);
    void refresh();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void refresh();
    }, 30000);
    return () => {
      window.removeEventListener('herald:notifications-updated', refresh);
      window.removeEventListener('herald:nav-counts', refreshNow);
      window.removeEventListener('herald:stock-alerts-updated', refresh);
      window.clearInterval(interval);
    };
  }, [location.pathname, role]);

  // Pages that share the same tabs (Pipeline / Master schedule, the Applicant views) are one place: switching
  // between them fades the content in, and the tabs stay still.
  const place = /^\/(applicants|activities)(\/older)?$/.exec(location.pathname)?.[1] ?? location.pathname;
  const [visit, setVisit] = useState({ place, path: location.pathname, switched: false });
  if (visit.place !== place) setVisit({ place, path: location.pathname, switched: false });
  else if (visit.path !== location.pathname) setVisit({ place, path: location.pathname, switched: true });

  const updateCollapsed = (value) => {
    setMakeRoom(false);
    setCollapsed(value);
    localStorage.setItem(SIDEBAR_KEY, value ? '1' : '0');
  };

  useEffect(() => {
    const [title] = getRouteTitle(location.pathname);
    document.title = `${title} · Franchise Titan`;
    window.scrollTo({ top: 0, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [location.pathname]);

  useEffect(() => {
    const handleEscape = (event) => {
      if (event.key === 'Escape') setMobileOpen(false);
    };
    const handleResize = () => {
      if (window.innerWidth > 860) setMobileOpen(false);
    };
    window.addEventListener('keydown', handleEscape);
    window.addEventListener('resize', handleResize);
    return () => {
      window.removeEventListener('keydown', handleEscape);
      window.removeEventListener('resize', handleResize);
    };
  }, []);

  useEffect(() => {
    document.body.classList.toggle('navigation-open', mobileOpen);
    return () => document.body.classList.remove('navigation-open');
  }, [mobileOpen]);

  return (
    <div className={`min-h-[100vh] grid grid-cols-[var(--sidebar-width)_minmax(0,_1fr)] [transition:grid-template-columns_.32s_cubic-bezier(.2,_.8,_.2,_1)] [&.sidebar-collapsed]:grid-cols-[var(--sidebar-collapsed-width)_minmax(0,_1fr)] max-[861px]:later:block max-[861px]:[&.sidebar-collapsed]:block ${small ? ' sidebar-collapsed [&_.side-link-copy]:hidden [&_.side-link]:justify-center [&_.side-link]:px-[5px] [&_.side-link::before]:-left-[2px] max-[861px]:later:[&_.side-link-copy]:flex max-[861px]:later:[&_.side-link]:justify-start max-[861px]:later:[&_.side-link]:p-[6px_10px]' : ''}${mobileOpen ? ' mobile-sidebar-open' : ''}`}>
      <a className="fixed z-1000 left-[16px] -top-[60px] p-[10px_14px] rounded-[10px] text-[#fff] [background:var(--accent)] text-[12px] font-[750] [transition:top_.2s_ease] focus:top-[14px]" href="#main-content">Skip to main content</a>
      <Sidebar
        isCollapsed={small}
        setIsCollapsed={updateCollapsed}
        onNavigate={() => setMobileOpen(false)}
        unreadByPath={unreadByPath}
        blueByPath={blueByPath}
        countByPath={countByPath}
        taskByPath={taskByPath}
      />
      <button
        className="hidden max-[861px]:fixed max-[861px]:inset-0 max-[861px]:z-45 max-[861px]:later:block max-[861px]:[visibility:hidden] max-[861px]:opacity-[0] max-[861px]:border-0 max-[861px]:[background:rgba(3,_6,_14,_.56)] max-[861px]:[backdrop-filter:blur(4px)] max-[861px]:[transition:opacity_.24s_ease,_visibility_.24s_ease] max-[861px]:[.mobile-sidebar-open_&]:[visibility:visible] max-[861px]:[.mobile-sidebar-open_&]:opacity-[1]"
        type="button"
        aria-label="Close navigation"
        aria-hidden={!mobileOpen}
        tabIndex={mobileOpen ? 0 : -1}
        onClick={() => setMobileOpen(false)}
      />
      <div className="min-w-0">
        <Header onMenu={() => setMobileOpen((value) => !value)} mobileOpen={mobileOpen} />
        <ApiVersionBanner role={role} />
        <main id="main-content" className="min-h-[calc(100vh_-_var(--header-height))]" tabIndex="-1">
          <div key={place} onAnimationEnd={(event) => { if (event.target === event.currentTarget) setArrivedAt(place); }}
            className={`min-h-[inherit] ${arrivedAt === place ? '' : '[animation:routeIn_.38s_cubic-bezier(.2,_.8,_.2,_1)_both]'} ${visit.switched ? '[&_.page-container>*:not([data-section-tabs]):not(:has([data-section-tabs]))]:[animation:routeIn_.38s_cubic-bezier(.2,_.8,_.2,_1)_backwards]' : ''}`}><Outlet /></div>
        </main>
      </div>
      <MessengerWidget />
    </div>
  );
}
