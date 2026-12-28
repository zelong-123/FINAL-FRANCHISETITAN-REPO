// The loading view of a formal document: a white 8.5 x 13 page with its letterhead, title and lines of text.
import React from 'react';

const LINES = [100, 97, 99, 92, 64, 0, 98, 100, 95, 71, 0, 100, 96, 98, 93, 100, 58, 0, 97, 99, 80];
const Bar = ({ className = '', style }) => <span className={`sk-fill ${className}`} style={style} />;

export default function PaperSkeleton() {
  return (
    <div role="status" aria-label="Loading the document" className="bg-white rounded-[4px] shadow-sm p-[7%] flex flex-col gap-[14px] [--text:#161a2b]">
      <div className="flex items-center gap-[14px] pb-[14px] border-b border-[#e1e4ee]">
        <Bar className="w-[52px] h-[52px] flex-none" />
        <span className="flex-1 flex flex-col gap-[8px]"><Bar className="h-[13px] w-[45%]" /><Bar className="h-[10px] w-[70%]" /></span>
      </div>
      <span className="flex justify-between"><Bar className="h-[10px] w-[28%]" /><Bar className="h-[10px] w-[20%]" /></span>
      <Bar className="h-[16px] w-[38%] self-center my-[8px]" />
      {LINES.map((width, i) => (width ? <Bar key={i} className="h-[10px]" style={{ width: `${width}%` }} /> : <span key={i} className="h-[4px]" />))}
    </div>
  );
}

/** A few lines in a public page's white box. */
export function BoxSkeleton({ rows = 3 }) {
  return (
    <span role="status" aria-label="Loading" className="flex flex-col gap-[16px] [--text:#161a2b]">
      <span className="flex flex-col gap-[10px]"><Bar className="h-[22px] w-[58%]" /><Bar className="h-[12px] w-[82%]" /></span>
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="flex items-center justify-between gap-3 rounded-[12px] border border-[#dfe3ee] px-[14px] py-3">
          <span className="flex-1 flex flex-col gap-[8px]"><Bar className="h-[13px] w-[55%]" /><Bar className="h-[10px] w-[35%]" /></span><Bar className="h-[38px] w-[84px] rounded-[10px]!" />
        </span>
      ))}
    </span>
  );
}
