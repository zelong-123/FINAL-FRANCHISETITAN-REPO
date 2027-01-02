// The chats: conversations at the left (departments and direct messages, the staff, the franchise owners), the open
// one at the right. In a narrow window only one side shows at a time. Used by the messenger window and by /chat.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FaArrowLeft, FaBoxesStacked, FaBuilding, FaBullhorn, FaCheck, FaCheckDouble, FaComments, FaFaceSmile, FaHandshake, FaPaperPlane, FaStore, FaTrash, FaUserShield } from 'react-icons/fa6';
import { useAuth } from '../../context/AuthContext';
import { useChat } from '../../context/ChatContext';
import { initialsOf } from '../../lib/initials';
import { roleTheme } from '../../lib/roleTheme';
import Clearable from '../Clearable';

const REACTIONS = ['👍', '❤️', '👏', '🎉', '🚀', '📦', '💡', '🔥'];
const DEPARTMENT_ICON = { admin: FaUserShield, marketing: FaBullhorn, sales: FaHandshake, logistics: FaBoxesStacked, franchisee: FaStore };
const GROUP_MS = 5 * 60 * 1000; // messages of one person this close together share one name

const timeOf = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const dayOf = (iso, today = 'Today') => {
  const date = new Date(iso);
  const now = new Date();
  if (date.toDateString() === now.toDateString()) return today || timeOf(iso);
  now.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(date.getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
};
const lastActive = (iso) => {
  if (!iso) return 'Not active yet';
  const minutes = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
  const [n, unit] = minutes < 60 ? [minutes, 'minute'] : minutes < 1440 ? [Math.round(minutes / 60), 'hour'] : [Math.round(minutes / 1440), 'day'];
  return `Last active ${n} ${unit}${n === 1 ? '' : 's'} ago`;
};

/** The round icon of the person's role (the same as in the header and in Users), or the icon of a department. */
function Avatar({ name, role, department, online = false, size = 40 }) {
  const theme = roleTheme(role || department);
  const Icon = department !== undefined ? DEPARTMENT_ICON[department] ?? FaBuilding : null;
  return (
    <span className="relative block flex-none" style={{ width: size, height: size }}>
      <span aria-hidden="true" className="grid place-items-center w-full h-full rounded-full border-2 text-white font-bold leading-none select-none" style={{ background: theme.avatar, borderColor: `${theme.solid}59`, fontSize: size * 0.36 }}>{Icon ? <Icon /> : initialsOf(name)}</span>
      {online && <span aria-hidden="true" className="absolute right-0 bottom-0 w-[11px] h-[11px] rounded-full border-2 border-panel bg-[#22c55e]" />}
    </span>
  );
}

const Count = ({ n }) => <span aria-label={`${n} unread`} className="flex-none min-w-[18px] h-[18px] px-[5px] inline-grid place-items-center rounded-full bg-[#3b82f6] text-white text-[10.5px] font-bold leading-none tabular-nums">{n > 99 ? '99+' : n}</span>;
const Empty = ({ children }) => <p className="m-0 px-[16px] py-[14px] text-[13px] text-muted">{children}</p>;
const ListTitle = ({ children }) => <div className="px-[16px] pt-[12px] pb-[4px] text-[11.5px] font-semibold text-muted">{children}</div>;
const ROW = 'ui-focus w-full flex items-center gap-[12px] px-[16px] py-[10px] border-0 text-left text-text cursor-pointer transition-colors duration-150';

/** `controls`: the buttons of the window (minimize, close), at the right of the top bar. */
export default function ChatBoard({ controls = null }) {
  const { user } = useAuth();
  const { channels, activeChannel, messages, unreadTotal, sendingMessage, loadingMessages, directory, selectChannel, sendMessage, deleteMessage, startDirectChat, loadDirectory } = useChat();
  const [tab, setTab] = useState('chats');
  const [search, setSearch] = useState('');
  const [thread, setThread] = useState(Boolean(activeChannel)); // narrow window: the conversation is on screen, not the list
  useEffect(() => { void loadDirectory(); }, [loadDirectory]);

  const needle = search.trim().toLowerCase();
  const has = (...values) => !needle || values.some((v) => String(v ?? '').toLowerCase().includes(needle));
  const staff = useMemo(() => directory.filter((p) => p.department !== 'franchisee'), [directory]);
  const owners = useMemo(() => directory.filter((p) => p.department === 'franchisee'), [directory]);
  const rooms = channels.filter((c) => c.type === 'department' && has(c.name, c.department));
  const direct = channels.filter((c) => c.type === 'direct' && has(c.name, c.role_label, c.branch));
  const people = (tab === 'owners' ? owners : staff).filter((p) => has(p.full_name, p.role_label, p.email, p.branch));

  const open = (id) => { selectChannel(id); setThread(true); };
  const write = async (person) => { const channel = await startDirectChat(person.id); if (channel) setThread(true); };
  const pick = (key) => { setTab(key); setSearch(''); };

  const conversation = (c) => {
    const on = c.id === activeChannel?.id;
    const last = c.last_message;
    const mine = last && Number(last.user_id) === Number(user?.id);
    const text = last ? `${mine ? 'You: ' : c.type === 'department' ? `${last.user?.full_name?.split(' ')[0] ?? 'Someone'}: ` : ''}${last.message}` : c.type === 'direct' ? c.role_label : c.description || 'No messages yet';
    return (
      <button key={c.id} type="button" aria-current={on || undefined} onClick={() => open(c.id)} className={`${ROW} ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}>
        {c.type === 'department' ? <Avatar department={c.department ?? ''} /> : <Avatar name={c.name} role={c.role} online={Boolean(c.is_online)} />}
        <span className="flex-1 min-w-0 flex flex-col gap-[2px]">
          <span className="flex items-baseline gap-[8px]"><span className={`min-w-0 truncate text-[13.5px] ${c.unread_count > 0 ? 'font-bold' : 'font-semibold'}`}>{c.name}</span>{last && <span className="ml-auto flex-none text-[11.5px] text-muted">{dayOf(last.created_at, '')}</span>}</span>
          <span className="flex items-center gap-[8px]"><span title={text} className={`flex-1 min-w-0 truncate text-[12.5px] ${c.unread_count > 0 ? 'text-text' : 'text-muted'}`}>{text}</span>{c.unread_count > 0 ? <Count n={c.unread_count} /> : mine && <FaCheckDouble aria-label="Sent" className="flex-none text-[11px] text-muted" />}</span>
        </span>
      </button>
    );
  };

  return (
    <div className="@container/chat h-full min-h-0">
      <div className="h-full min-h-0 grid grid-cols-[minmax(0,1fr)] @min-[640px]/chat:grid-cols-[300px_minmax(0,1fr)]">
        <section aria-label="Conversations" className={`min-h-0 flex-col @min-[640px]/chat:flex @min-[640px]/chat:border-r border-line ${thread && activeChannel ? 'hidden' : 'flex'}`}>
          <div className="flex-none min-h-[60px] flex items-center justify-between gap-3 pl-[16px] pr-[10px]">
            <h2 className="m-0 text-[17px] font-bold text-text">Messages</h2>
            <span className="@min-[640px]/chat:hidden">{controls}</span>
          </div>
          <div className="flex-none px-[16px] pb-[10px]">
            <Clearable on={search} onClear={() => setSearch('')} what="search" className="flex w-full">
              <input type="text" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search messages and people" placeholder={tab === 'chats' ? 'Search conversations' : tab === 'staff' ? 'Search name or role' : 'Search name or branch'}
                className="w-full min-h-[38px] px-[12px] border border-input-line rounded-[8px] bg-input-bg text-text text-[13px] outline-none transition-colors focus:border-primary" />
            </Clearable>
          </div>
          <div role="tablist" aria-label="Messages and people" className="flex-none flex gap-[18px] px-[16px] border-b border-line">
            {[['chats', 'Chats', unreadTotal], ['staff', 'Staff'], ['owners', 'Franchise owners']].map(([key, label, unread]) => (
              <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => pick(key)}
                className={`ui-focus inline-flex items-center gap-[6px] min-h-[38px] -mb-px p-0 border-0 border-b-2 border-solid bg-transparent text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${tab === key ? 'border-primary text-text' : 'border-transparent text-muted hover:text-text'}`}>{label}{unread > 0 && <Count n={unread} />}</button>
            ))}
          </div>
          <div key={tab} className="ui-fade ui-scroll flex-1 min-h-0 overflow-y-auto pb-[8px]">
            {tab === 'chats' ? (
              <>
                {direct.length > 0 && <ListTitle>Direct messages</ListTitle>}
                {direct.map(conversation)}
                {rooms.length > 0 && <ListTitle>Departments</ListTitle>}
                {rooms.map(conversation)}
                {!rooms.length && !direct.length && <Empty>No conversation matches your search.</Empty>}
              </>
            ) : (
              <>
                {people.map((p) => (
                  <button key={p.id} type="button" title={`Message ${p.full_name}`} onClick={() => void write(p)} className={`${ROW} ${activeChannel?.other_user_id === p.id ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}>
                    <Avatar name={p.full_name} role={p.department} online={p.is_online} />
                    <span className="flex-1 min-w-0 flex flex-col gap-[2px]"><span className="truncate text-[13.5px] font-semibold">{p.full_name}</span><span className="truncate text-[12.5px] text-muted">{tab === 'owners' ? p.branch ?? 'No active branch' : p.role_label || p.department}</span></span>
                    {p.is_online && <span className="flex-none text-[11.5px] text-[#4ade80]">Active</span>}
                  </button>
                ))}
                {!people.length && <Empty>{needle ? 'No one matches your search.' : tab === 'owners' ? 'No franchise owner has an active account yet.' : 'No other staff account yet.'}</Empty>}
              </>
            )}
          </div>
        </section>

        <section aria-label="Conversation" className={`min-h-0 min-w-0 flex-col @min-[640px]/chat:flex ${thread && activeChannel ? 'flex' : 'hidden'}`}>
          <header className="flex-none min-h-[60px] flex items-center gap-[11px] pl-[16px] pr-[10px] border-b border-line">
            {activeChannel && (
              <>
                <button type="button" aria-label="Back to conversations" title="Back" onClick={() => setThread(false)} className="ui-focus @min-[640px]/chat:hidden grid place-items-center w-[30px] h-[30px] -ml-[6px] rounded-[6px] border-0 bg-transparent text-text-secondary cursor-pointer hover:bg-hover hover:text-text"><FaArrowLeft aria-hidden="true" /></button>
                {activeChannel.type === 'department' ? <Avatar size={36} department={activeChannel.department ?? ''} /> : <Avatar size={36} name={activeChannel.name} role={activeChannel.role} online={Boolean(activeChannel.is_online)} />}
                <span className="min-w-0 flex flex-col gap-[1px]">
                  <span className="truncate text-[14.5px] font-bold text-text">{activeChannel.name}</span>
                  <span className="truncate text-[12px] text-muted">{activeChannel.type === 'department' ? activeChannel.description || 'Department room'
                    : <>{[activeChannel.role_label, activeChannel.branch].filter(Boolean).join(', ')} · {activeChannel.is_online ? <span className="text-[#4ade80]">Active now</span> : lastActive(activeChannel.last_seen_at)}</>}</span>
                </span>
              </>
            )}
            <span className="ml-auto flex-none">{controls}</span>
          </header>
          {activeChannel
            ? <Thread key={activeChannel.id} name={activeChannel.name} messages={messages} loading={loadingMessages} sending={sendingMessage} me={Number(user?.id)} onSend={sendMessage} onDelete={deleteMessage} />
            : (
              <div className="flex-1 min-h-0 flex flex-col items-center justify-center gap-[6px] p-[24px] text-center">
                <FaComments aria-hidden="true" className="mb-[6px] text-[34px] text-muted opacity-50" />
                <span className="text-[14.5px] font-semibold text-text">Choose a conversation</span>
                <span className="max-w-[260px] text-[13px] text-muted">Open a department, or message someone from Staff or Franchise owners.</span>
              </div>
            )}
        </section>
      </div>
    </div>
  );
}

function Thread({ name, messages, loading, sending, me, onSend, onDelete }) {
  const [text, setText] = useState('');
  const [emoji, setEmoji] = useState(false);
  const [asking, setAsking] = useState(null); // the message whose delete choice is open
  const [error, setError] = useState('');
  const list = useRef(null);
  const field = useRef(null);
  const atEnd = useRef(true);
  useEffect(() => { field.current?.focus({ preventScroll: true }); }, []);
  // Stays at the newest message, unless the user scrolled up to read.
  useLayoutEffect(() => { if (atEnd.current && list.current) list.current.scrollTop = list.current.scrollHeight; }, [messages]);
  useLayoutEffect(() => { const f = field.current; if (f) { f.style.height = 'auto'; f.style.height = `${Math.min(f.scrollHeight, 110)}px`; } }, [text]);

  const send = async (event) => {
    event?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setText(''); setError(''); setEmoji(false);
    atEnd.current = true;
    try { await onSend(body); } catch { setText(body); setError('The message was not sent. Try again.'); }
    field.current?.focus({ preventScroll: true });
  };
  const remove = async (message, scope) => {
    setAsking(null); setError('');
    try { await onDelete(message, scope); } catch { setError('The message was not deleted. Try again.'); }
  };

  return (
    <>
      <div ref={list} onScroll={(e) => { const box = e.currentTarget; atEnd.current = box.scrollHeight - box.scrollTop - box.clientHeight < 60; }} className="ui-scroll flex-1 min-h-0 overflow-y-auto px-[16px] py-[12px]">
        {!messages.length && (
          <div className="h-full flex flex-col items-center justify-center text-center">
            {loading ? <span className="text-[13px] text-muted">Loading messages…</span> : <><span className="text-[14px] font-semibold text-text">No messages yet</span><span className="text-[13px] text-muted">Write the first message below.</span></>}
          </div>
        )}
        {messages.map((m, i) => {
          const before = messages[i - 1];
          const newDay = !before || new Date(before.created_at).toDateString() !== new Date(m.created_at).toDateString();
          const first = newDay || before.user_id !== m.user_id || new Date(m.created_at) - new Date(before.created_at) > GROUP_MS;
          const mine = Number(m.user_id) === me;
          return (
            <React.Fragment key={m.id}>
              {newDay && <div className="flex items-center gap-[12px] my-[12px] text-[12px] text-muted before:content-[''] before:flex-1 before:h-px before:bg-line after:content-[''] after:flex-1 after:h-px after:bg-line">{dayOf(m.created_at)}</div>}
              <div className={`group/msg relative grid grid-cols-[34px_minmax(0,1fr)] gap-x-[11px] rounded-[8px] px-[6px] py-[2px] -mx-[6px] transition-colors hover:bg-hover ${first && !newDay ? 'mt-[12px]' : ''}`}>
                <span>{first && <Avatar size={34} name={m.user?.full_name} role={m.user?.role?.name} />}</span>
                <span className="min-w-0 flex flex-col">
                  {first && <span className="flex items-baseline flex-wrap gap-x-[8px]"><span className="text-[13.5px] font-semibold text-text">{m.user?.full_name ?? 'Team member'}{mine && <span className="font-normal text-muted"> (you)</span>}</span><span className="text-[11.5px] text-muted">{timeOf(m.created_at)}</span></span>}
                  <span className={`pr-[46px] text-[13.5px] leading-[1.5] break-words whitespace-pre-wrap ${m.deleted_at ? 'italic text-muted' : 'text-text-secondary'}`}>{m.deleted_at ? 'This message was deleted' : m.message}</span>
                  {asking === m.id && (
                    <span role="group" aria-label="Delete message" className="ui-fade flex flex-wrap items-center gap-[8px] my-[6px]">
                      {mine && !m.deleted_at && <button type="button" onClick={() => void remove(m, 'everyone')} className="ui-btn ui-btn-tertiary ui-btn-sm text-danger-text!">Delete for everyone</button>}
                      <button type="button" title={mine ? undefined : 'The others still see it'} onClick={() => void remove(m, 'me')} className="ui-btn ui-btn-tertiary ui-btn-sm">Delete for me</button>
                      <button type="button" onClick={() => setAsking(null)} className="ui-focus border-0 bg-transparent p-[4px] text-[12.5px] text-muted cursor-pointer hover:text-text">Cancel</button>
                    </span>
                  )}
                </span>
                <span className="absolute right-[6px] top-[4px] flex items-center gap-[8px] text-[11px] text-muted">
                  {!m._optimistic && <button type="button" aria-label="Delete message" title="Delete" aria-expanded={asking === m.id} onClick={() => setAsking(asking === m.id ? null : m.id)} className="ui-focus p-[3px] border-0 bg-transparent text-muted cursor-pointer opacity-0 transition-opacity group-hover/msg:opacity-100 focus-visible:opacity-100 hover:text-text"><FaTrash aria-hidden="true" /></button>}
                  {mine && (m._optimistic ? <FaCheck aria-label="Sending" className="opacity-50" /> : <FaCheckDouble aria-label="Sent" />)}
                </span>
              </div>
            </React.Fragment>
          );
        })}
      </div>
      {error && <p role="alert" className="flex-none m-0 px-[16px] pb-[6px] text-[12.5px] text-danger-text">{error}</p>}
      <form onSubmit={send} className="flex-none p-[0_16px_14px]">
        {emoji && (
          <div role="group" aria-label="Emoji" className="ui-fade flex flex-wrap gap-[2px] mb-[6px]">
            {REACTIONS.map((e) => <button key={e} type="button" aria-label={`Add ${e}`} onClick={() => { setText((t) => (t ? `${t} ${e}` : e)); field.current?.focus({ preventScroll: true }); }} className="ui-focus w-[32px] h-[32px] p-0 rounded-[6px] border-0 bg-transparent text-[17px] cursor-pointer hover:bg-hover">{e}</button>)}
          </div>
        )}
        <div className="flex items-end gap-[6px] p-[5px] border border-input-line rounded-[10px] bg-input-bg transition-colors focus-within:border-primary">
          <button type="button" aria-label="Emoji" title="Emoji" aria-expanded={emoji} onClick={() => setEmoji(!emoji)} className={`ui-focus flex-none grid place-items-center w-[32px] h-[32px] p-0 rounded-[6px] border-0 bg-transparent text-[16px] cursor-pointer hover:text-text ${emoji ? 'text-text' : 'text-muted'}`}><FaFaceSmile aria-hidden="true" /></button>
          <textarea ref={field} rows={1} maxLength={5000} value={text} aria-label={`Message ${name}`} placeholder={`Message ${name}`} onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) void send(e); }}
            className="flex-1 min-w-0 py-[6px] border-0 bg-transparent text-text text-[13.5px] leading-[1.45] outline-none focus-visible:outline-none! resize-none [font-family:inherit]" />
          <button type="submit" aria-label="Send message" title="Send (Enter)" disabled={!text.trim() || sending} className="ui-focus flex-none grid place-items-center w-[32px] h-[32px] p-0 rounded-[6px] border-0 bg-primary text-white text-[13px] cursor-pointer transition-opacity hover:bg-[var(--primary-hover)] disabled:opacity-40 disabled:cursor-not-allowed"><FaPaperPlane aria-hidden="true" /></button>
        </div>
      </form>
    </>
  );
}
