// An empty place in the system: the team's drawing, what is missing, and why.
import React from 'react';
import { FaCheck } from 'react-icons/fa6';
import people from '../assets/empty-states/1.png';
import schedule from '../assets/empty-states/2.png';
import search from '../assets/empty-states/3.png';
import products from '../assets/empty-states/4.png';
import supply from '../assets/empty-states/5.png';

const ART = { people, schedule, search, products, supply };

/** `*word*` in a title takes the colour of the question mark in the drawings. */
const marked = (title, colour) => String(title).split('*').map((part, i) => (i % 2 ? <span key={i} style={{ color: colour }}>{part}</span> : part));

/**
 * `art`: people, schedule, search, products or supply; 'done' = nothing left to do, a check instead of a drawing.
 * `small` for panels, cards and windows. `light` for the public pages. `children`: buttons under the text.
 */
export default function EmptyArt({ art, title, text, small = false, light = false, className = '', children }) {
  const done = art === 'done';
  const colour = done ? 'var(--success)' : light ? '#d9434a' : '#f4696b';
  return (
    <div className={`flex flex-col items-center text-center ${small ? 'p-[20px_16px_22px]' : 'p-[44px_24px_48px]'} ${className}`}>
      {done
        ? <span aria-hidden="true" className="grid place-items-center w-[52px] h-[52px] rounded-full border-2 text-[20px]" style={{ color: colour, borderColor: colour }}><FaCheck /></span>
        : <img src={ART[art]} alt="" width="520" height="310" draggable="false" className={`block h-auto max-w-full select-none ${small ? 'w-[150px]' : 'w-[248px]'}`} />}
      <p style={{ fontFamily: "'Bricolage Grotesque', 'Segoe UI', system-ui, sans-serif", fontWeight: 700, fontSize: small ? 17 : 23, lineHeight: 1.2, letterSpacing: '-.012em', color: light ? '#1b2136' : 'var(--text)', margin: small ? '12px 0 0' : '20px 0 0' }}
        className="max-w-[460px] [text-wrap:balance] [overflow-wrap:anywhere]">{marked(title, colour)}</p>
      {text && <p style={{ fontSize: small ? 13 : 14, lineHeight: 1.55, fontWeight: 400, color: light ? '#5b6278' : 'var(--muted)', margin: small ? '5px 0 0' : '8px 0 0' }} className="max-w-[400px] [text-wrap:pretty] [overflow-wrap:anywhere]">{text}</p>}
      {children && <div className="flex flex-wrap justify-center gap-2 mt-[18px]">{children}</div>}
    </div>
  );
}
