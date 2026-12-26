// The tabs above Applicants and Activities: the redesigned pages plus the views that stay as they
// were (Franchisees, Archive, Application Detail; the activities table and the Master schedule).
import React from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

const SETS = {
  applicants: [
    { to: '/applicants', label: 'Monitoring', match: (p) => p === '/applicants' || /^\/applicants\/\d+$/.test(p) },
    { to: '/applicants/older?tab=franchisees', label: 'Franchisees', match: (p, s) => p === '/applicants/older' && s.get('tab') === 'franchisees' },
    { to: '/applicants/older?tab=archived', label: 'Archive', admin: true, match: (p, s) => p === '/applicants/older' && s.get('tab') === 'archived' },
    { to: '/applicants/older?tab=detail', label: 'Application Detail', match: (p, s) => (p === '/applicants/older' && s.get('tab') === 'detail') || /^\/applicants\/\d+\/detail$/.test(p) },
  ],
  activities: [
    { to: '/activities', label: 'Pipeline', match: (p) => p === '/activities' },
    { to: '/activities/older?view=master-schedule', label: 'Master schedule', match: (p) => p === '/activities/older' },
  ],
};

export default function SectionTabs({ set, extra }) {
  const { pathname, search } = useLocation();
  const { role } = useAuth();
  if (!['admin', 'sales'].includes(role)) return null;
  const params = new URLSearchParams(search);
  return (
    <nav aria-label={set === 'applicants' ? 'Applicant views' : 'Activity views'} className="flex flex-wrap items-center gap-1 border-b border-line">
      {SETS[set].filter((t) => !t.admin || role === 'admin').map((t) => {
        const on = t.match(pathname, params);
        return (
          <NavLink key={t.to} to={t.to} end aria-current={on ? 'page' : undefined}
            className={`px-[14px] py-[10px] -mb-px border-b-2 text-[14px] font-semibold no-underline ${on ? 'border-[#6366f1] text-text' : 'border-transparent text-muted hover:text-text'}`}>
            {t.label}{extra?.[t.label] ? <span className="ml-2 min-w-[20px] h-[20px] px-[6px] rounded-full leading-none tabular-nums bg-[#ef4444] text-white text-[11px] font-extrabold inline-grid place-items-center">{extra[t.label]}</span> : null}
          </NavLink>
        );
      })}
    </nav>
  );
}
