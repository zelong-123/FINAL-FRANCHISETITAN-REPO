// The Notifications tab of the bell: every notification, a page at a time, under its day.
import React, { useEffect, useRef } from 'react';
import { FaBell } from 'react-icons/fa6';
import { NAVIGATION } from '../../../lib/roleAccess';
import { groupByDay, notificationPage, notificationTime } from '../../../lib/notificationRoutes';
import { formatDate } from '../../../lib/format';
import { NOTIFICATIONS } from '../../../lib/skeletonSamples';
import { SkeletonShape } from '../../SkeletonView';

/** The icon of the page in the sidebar that the notification is about. */
const iconsOf = (role) => Object.fromEntries((NAVIGATION[role] || []).flatMap((group) => group.items).map((item) => [item.path, item]));

export default function NotificationList({ role, items, total, unreadOnly, loading, error, onOpen, onMore }) {
  const pages = iconsOf(role);
  const waiting = loading && items.length === 0;
  const more = items.length < total;
  const end = useRef(null);
  // The next page comes by itself when the end of the list is near.
  useEffect(() => {
    if (!more || loading || error || !end.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) onMore(); }, { rootMargin: '160px' });
    observer.observe(end.current);
    return () => observer.disconnect();
  }, [more, loading, error, items.length, onMore]);

  if (!waiting && !items.length) {
    return <p className={`m-0 px-[16px] py-[28px] text-center text-[13px] ${error ? 'text-danger-text' : 'text-muted'}`}>{error || (unreadOnly ? 'Nothing unread.' : 'No notifications yet.')}</p>;
  }
  return (
    <SkeletonShape when={waiting} label="Loading notifications">
      {groupByDay(waiting ? NOTIFICATIONS : items).map((group) => (
        <section key={group.label} aria-label={group.label}>
          <h3 className="m-0 px-[16px] pt-[12px] pb-[4px] text-[11.5px] font-semibold text-muted">{group.label}</h3>
          <ul className="m-0 px-[6px] py-0 list-none grid gap-[2px]">
            {group.items.map((item) => {
              const page = pages[notificationPage(item)];
              const Icon = page?.Icon ?? FaBell;
              return (
                <li key={item.id}>
                  <button type="button" data-sk-open="" onClick={() => onOpen(item)}
                    className={`ui-focus w-full grid grid-cols-[18px_minmax(0,1fr)] gap-x-[10px] px-[10px] py-[9px] rounded-[8px] border-0 text-left cursor-pointer transition-colors duration-150 hover:bg-hover ${item.read_at ? 'bg-transparent' : 'bg-[color-mix(in_srgb,var(--accent)_7%,transparent)]'}`}>
                    <Icon role="img" aria-label={page?.label ?? 'Notification'} title={page?.label} className={`mt-[2px] text-[14px] ${item.read_at ? 'text-muted' : 'text-accent-text'}`} />
                    <span className="grid gap-[2px] min-w-0">
                      <span className="flex items-baseline justify-between gap-[10px]">
                        <span className={`min-w-0 truncate text-[13.5px] ${item.read_at ? 'font-medium text-text-secondary' : 'font-semibold text-text'}`}>{item.title}</span>
                        <time dateTime={item.created_at} title={formatDate(item.created_at, true)} className="flex-none text-[11.5px] text-muted tabular-nums">{notificationTime(item.created_at)}</time>
                      </span>
                      <span className={`text-[12.5px] leading-[1.45] line-clamp-2 ${item.read_at ? 'text-muted' : 'text-text-secondary'}`}>{item.message}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {!waiting && (
        <div ref={end} className="px-[16px] py-[12px] text-center text-[12px] text-muted">
          {error ? <button type="button" className="ui-focus p-0 border-0 bg-transparent text-accent-text text-[12px] font-semibold cursor-pointer" onClick={onMore}>Could not load more. Try again</button>
            : more ? `Showing ${items.length} of ${total}` : `${total} in all`}
        </div>
      )}
    </SkeletonShape>
  );
}
