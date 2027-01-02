// The messenger window: the chats in a window over the page, or a small bubble while minimized.
import React, { useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { FaComments, FaMinus, FaXmark } from 'react-icons/fa6';
import { useChat } from '../../context/ChatContext';
import ChatBoard from './ChatBoard';

const BUBBLE_SIZE = 68;
const BUBBLE_RIGHT = 28;
const BUBBLE_EDGE_BOTTOM_GAP = 24;

function bubbleBottomTop() {
  return window.innerHeight - BUBBLE_SIZE - BUBBLE_EDGE_BOTTOM_GAP;
}

function MinimizedBubble({ unread, onRestore, onClose }) {
  const [pos, setPos] = useState(() => ({ left: window.innerWidth - BUBBLE_SIZE - BUBBLE_RIGHT, top: bubbleBottomTop() }));
  const [dragging, setDragging] = useState(false);
  const dragRef = useRef(null);

  const handlePointerDown = (e) => {
    if (e.target.closest('[data-bubble-close]')) return;
    dragRef.current = { startX: e.clientX, startY: e.clientY, origLeft: pos.left, origTop: pos.top, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragging(true);
  };

  const handlePointerMove = (e) => {
    const drag = dragRef.current;
    if (!drag) return;
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) drag.moved = true;
    const maxLeft = window.innerWidth - BUBBLE_SIZE;
    const maxTop = window.innerHeight - BUBBLE_SIZE;
    setPos({
      left: Math.min(Math.max(0, drag.origLeft + dx), maxLeft),
      top: Math.min(Math.max(0, drag.origTop + dy), maxTop),
    });
  };

  const handlePointerUp = () => {
    const drag = dragRef.current;
    dragRef.current = null;
    setDragging(false);
    if (!drag) return;
    if (!drag.moved) {
      onRestore();
      return;
    }
    // Always snap back to the lower-right resting position.
    setPos({ left: window.innerWidth - BUBBLE_SIZE - BUBBLE_RIGHT, top: bubbleBottomTop() });
  };

  return (
    <div
      className="fixed z-9999 w-[68px] h-[68px] touch-none select-none cursor-grab active:cursor-grabbing"
      style={{
        left: pos.left,
        top: pos.top,
        transition: dragging ? 'none' : 'left 0.35s cubic-bezier(0.16, 1, 0.3, 1), top 0.35s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    >
      <button
        type="button"
        className="w-full h-full rounded-[50%] border border-[rgba(255,_255,_255,_0.35)] text-[#fff] text-[24px] grid place-items-center cursor-pointer [background:linear-gradient(145deg,_rgba(129,_140,_248,_0.92)_0%,_rgba(79,_70,_229,_0.82)_100%)] [backdrop-filter:blur(14px)_saturate(160%)] [box-shadow:inset_0_1px_0_rgba(255,_255,_255,_0.45),_inset_0_-8px_18px_rgba(30,_27,_75,_0.35),_0_14px_32px_rgba(79,_70,_229,_0.45)] [transition:transform_0.2s_ease,_box-shadow_0.2s_ease] hover:[transform:scale(1.06)]"
        aria-label={`Open messenger${unread ? `, ${unread} unread` : ''}`}
        tabIndex={-1}
      >
        <FaComments />
      </button>
      {unread > 0 && (
        <span className="absolute right-[-2px] top-[-2px] min-w-[20px] h-[20px] grid place-items-center p-[0_5px] rounded-[999px] text-[#fff] text-[10px] font-[800] [background:var(--danger)] border-2 border-bg pointer-events-none">{unread > 99 ? '99+' : unread}</span>
      )}
      <button
        type="button"
        data-bubble-close=""
        className="absolute left-[-6px] top-[-6px] w-[20px] h-[20px] rounded-[50%] border border-line-strong grid place-items-center text-[10px] text-text cursor-pointer [background:var(--panel)]"
        onClick={onClose}
        aria-label="Close messenger"
        title="Close Messenger"
      >
        <FaXmark />
      </button>
    </div>
  );
}

const CONTROL = 'ui-focus grid place-items-center w-[30px] h-[30px] p-0 rounded-[6px] border-0 bg-transparent text-muted text-[13px] cursor-pointer transition-colors hover:bg-hover hover:text-text';

export default function MessengerWidget() {
  const { unreadTotal, isOpen, isMinimized, setIsOpen, setIsMinimized } = useChat();
  const { pathname } = useLocation();
  if (!isOpen || pathname === '/chat') return null; // the page /chat is the messenger itself
  if (isMinimized) return <MinimizedBubble unread={unreadTotal} onRestore={() => setIsMinimized(false)} onClose={() => setIsOpen(false)} />;
  return (
    <aside aria-label="Messages" className="fixed z-9999 top-[calc(var(--header-height,72px)+10px)] right-[20px] w-[min(880px,calc(100vw-40px))] h-[min(620px,calc(100vh-var(--header-height,72px)-30px))] border border-line-strong rounded-[14px] bg-panel overflow-hidden shadow-xl [animation:popoverIn_.18s_ease-out_both]">
      <ChatBoard controls={(
        <span className="flex items-center gap-[2px]">
          <button type="button" aria-label="Minimize" title="Minimize" className={CONTROL} onClick={() => setIsMinimized(true)}><FaMinus aria-hidden="true" /></button>
          <button type="button" aria-label="Close messages" title="Close" className={CONTROL} onClick={() => setIsOpen(false)}><FaXmark aria-hidden="true" /></button>
        </span>
      )} />
    </aside>
  );
}
