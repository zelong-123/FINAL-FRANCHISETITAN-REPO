// The messages as a full page (/chat): the same board as the messenger window.
import React, { useEffect } from 'react';
import { useChat } from '../context/ChatContext';
import ChatBoard from '../components/Messenger/ChatBoard';
import { PAGE_ROOM } from '../components/redesign/ui';

export default function Messenger() {
  const { setOnPage } = useChat();
  useEffect(() => { setOnPage(true); return () => setOnPage(false); }, [setOnPage]);
  return (
    <div className={`page-container w-full max-w-[1400px] mx-auto box-border ${PAGE_ROOM}`}>
      <div className="h-[calc(100vh-var(--header-height,72px)-46px)] min-h-[420px] border border-line rounded-[12px] bg-panel overflow-hidden"><ChatBoard /></div>
    </div>
  );
}
