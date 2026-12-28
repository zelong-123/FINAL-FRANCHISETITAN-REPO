// A loading view in the exact shape of the page: the real markup is rendered with sample (or the last
// seen) rows, its contents hidden, and a moving bar is laid over every text, icon, badge and button.
// Table headings, card borders and row lines stay visible, so nothing jumps when the data arrives.
import React, { useContext, useLayoutEffect, useRef, useState } from 'react';
import { SkeletonContext } from '../lib/skeletonContext';

const BLOCKS = 'button, a.inline-flex, .status-pill, [data-sk-block], input[type="checkbox"], input[type="radio"]';
const FIELD = 'select, input:not([type="checkbox"]):not([type="radio"]), textarea'; // the box stays, one bar where its words go
const OPEN = '[data-sk-open]'; // a card or a row that is itself a button: its contents are drawn, not one bar
const SKIP = '[data-sk-skip]'; // stays as it is (e.g. a close button shown over the loading view)
// [data-sk-content]: a whole area without a table or a list, such as a side panel.
const CONTENT = 'tbody td, [role="listitem"], [data-sk-content]';

function measure(root) {
  const base = root.getBoundingClientRect();
  const out = [];
  const add = (r, clip, extra = {}) => {
    const left = Math.max(r.left, clip.left); const right = Math.min(r.right, clip.right);
    if (right - left < 6 || r.height < 4 || r.top - base.top > 6000) return;
    // Pieces of one line of text make one bar.
    const last = out[out.length - 1];
    if (extra.text && last?.text && Math.abs(last.top - (r.top - base.top)) < 2 && Math.abs(last.left + last.width - (left - base.left)) < 9) { last.width = right - base.left - last.left; return; }
    out.push({ left: left - base.left, top: r.top - base.top, width: right - left, height: r.height, ...extra });
  };
  const walk = (node, clip) => {
    for (const child of node.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (!child.textContent.trim()) continue;
        const range = document.createRange(); range.selectNodeContents(child);
        for (const r of range.getClientRects()) {
          const h = Math.min(r.height, 22) * 0.62; // the letters, not the whole line
          add({ left: r.left, right: r.right, top: r.top + (r.height - h) / 2, height: h }, clip, { radius: 5, text: true });
        }
      } else if (child.nodeType === Node.ELEMENT_NODE) {
        if (child.matches(SKIP)) continue;
        const box = child.getBoundingClientRect();
        if (!box.width || !box.height) continue;
        if (child.matches(BLOCKS) && !child.matches(OPEN) && (box.width > 30 || child.matches('[data-sk-block], input'))) add(box, clip, { radius: Math.min(parseFloat(getComputedStyle(child).borderRadius) || 6, box.height / 2) });
        else if (child.matches(FIELD)) {
          const pad = Math.max(parseFloat(getComputedStyle(child).paddingLeft) || 0, 2);
          const width = Math.min((box.width - pad * 2) * 0.62, 170);
          add({ left: box.left + pad, right: box.left + pad + width, top: box.top + box.height / 2 - 5, height: 10 }, clip, { radius: 5 });
        } else if (['svg', 'img'].includes(child.tagName.toLowerCase())) { if (box.width >= 12) add(box, clip, { radius: 4 }); }
        else walk(child, getComputedStyle(child).overflowX === 'visible' ? clip : { left: Math.max(clip.left, box.left), right: Math.min(clip.right, box.right) });
      }
    }
  };
  root.querySelectorAll(CONTENT).forEach((cell) => {
    if (cell.parentElement.closest(CONTENT)) return; // measured with the area around it
    const b = cell.getBoundingClientRect(); if (b.width) walk(cell, b); });
  // A window still growing into place (its opening motion) is measured smaller than it will be.
  const k = base.width ? root.offsetWidth / base.width : 1;
  return Math.abs(k - 1) < 0.002 ? out : out.map((b) => ({ ...b, left: b.left * k, top: b.top * k, width: b.width * k, height: b.height * k }));
}

export default function SkeletonView({ label = 'Loading', children }) {
  const ref = useRef(null);
  const [bars, setBars] = useState([]);
  useLayoutEffect(() => {
    const shape = ref.current;
    const run = () => setBars(measure(shape));
    run();
    const seen = new ResizeObserver(run);
    seen.observe(shape);
    return () => seen.disconnect();
  }, []);
  return (
    <div className="relative" role="status" aria-label={label}>
      <div ref={ref} className="sk-shape" aria-hidden="true" inert><SkeletonContext.Provider value>{children}</SkeletonContext.Provider></div>
      <div aria-hidden="true" className="absolute inset-0 z-[6] overflow-hidden pointer-events-none">
        {bars.map((b, i) => <span key={i} className="sk-bar" style={{ left: b.left, top: b.top, width: b.width, height: b.height, borderRadius: b.radius, '--sk-x': Math.round(b.left) }} />)}
      </div>
    </div>
  );
}

/** A piece of a page: as it is, or as its own loading view while `when` is true (its data is then a sample). */
export function SkeletonShape({ when, label, className = '', children }) {
  // Inside a bigger loading view: that one already draws the bars.
  const covered = useContext(SkeletonContext);
  if (!when || covered) return className ? <div className={className}>{children}</div> : children;
  return <SkeletonView label={label}><div data-sk-content="" className={className}>{children}</div></SkeletonView>;
}
