// A loading view in the exact shape of the page: the real markup is rendered with sample (or the last
// seen) rows, its contents hidden, and a moving bar is laid over every text, icon, badge and button.
// Table headings, card borders and row lines stay visible, so nothing jumps when the data arrives.
import React, { useLayoutEffect, useRef, useState } from 'react';
import { SkeletonContext } from '../lib/skeletonContext';

const BLOCKS = 'button, .status-pill, [data-sk-block]';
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
        if (child.matches(BLOCKS) && (box.width > 30 || child.hasAttribute('data-sk-block'))) add(box, clip, { radius: Math.min(parseFloat(getComputedStyle(child).borderRadius) || 6, box.height / 2) });
        else if (['svg', 'img'].includes(child.tagName.toLowerCase())) { if (box.width >= 12) add(box, clip, { radius: 4 }); }
        else walk(child, getComputedStyle(child).overflowX === 'visible' ? clip : { left: Math.max(clip.left, box.left), right: Math.min(clip.right, box.right) });
      }
    }
  };
  root.querySelectorAll(CONTENT).forEach((cell) => {
    if (cell.parentElement.closest(CONTENT)) return; // measured with the area around it
    const b = cell.getBoundingClientRect(); if (b.width) walk(cell, b); });
  return out;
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
