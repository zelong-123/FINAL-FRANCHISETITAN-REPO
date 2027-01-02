// "Are you sure?" before an action that sends, approves, hands over or changes stock, so a wrong click does nothing.
//
//   const [confirm, question] = useConfirm();
//   <button onClick={() => confirm({ title, text, action, run: save })}>…   and {question} anywhere in the component.
//
// `name` and `sub` show who or what it is about. `run` does the work and reports its own error on the page.
import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Modal } from './ApiUi';
import ProfileIcon from './ProfileIcon';
import { Button } from './redesign/ui';

const FOOT = 'min-h-[38px]! px-[16px]! text-[13px]! font-semibold!';

export default function useConfirm() {
  const [ask, setAsk] = useState(null);
  const [busy, setBusy] = useState(false);
  const open = Boolean(ask);
  // Esc closes only this question, not the window under it.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => { if (event.key === 'Escape') { event.stopImmediatePropagation(); if (!busy) setAsk(null); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, busy]);
  const confirm = useCallback((question) => setAsk(question), []);
  const go = async () => {
    setBusy(true);
    try { await ask.run(); } finally { setBusy(false); setAsk(null); }
  };
  const question = ask && createPortal(
    // A form around the component must not react to what is clicked here.
    <div className="contents" onSubmit={(event) => event.stopPropagation()}>
      <Modal title={ask.title} scheduleHead flush size="small" className="w-[min(480px,100%)]!" onClose={() => { if (!busy) setAsk(null); }}>
        <div className="flex-[0_1_auto] min-h-0 overflow-y-auto grid gap-[16px] p-[20px_24px] max-[640px]:p-4">
          {ask.name && <div className="flex items-center gap-[12px]">{ask.person !== false && <ProfileIcon />}<span className="min-w-0 grid gap-[2px]"><span className="text-[14px] font-medium text-text">{ask.name}</span>{ask.sub && <span className="text-[12.5px] text-muted">{ask.sub}</span>}</span></div>}
          <p className="m-0 text-[13.5px] leading-[1.55] text-text-secondary">{ask.text}</p>
        </div>
        <div className="flex-none flex justify-end gap-[8px] p-[14px_24px] max-[640px]:p-4 border-t border-line">
          <Button className={FOOT} disabled={busy} onClick={() => setAsk(null)}>{ask.back ?? 'Cancel'}</Button>
          <Button autoFocus className={FOOT} variant={ask.variant ?? 'primary'} busy={busy} onClick={go}>{ask.action}</Button>
        </div>
      </Modal>
    </div>, document.body,
  );
  return [confirm, question];
}
