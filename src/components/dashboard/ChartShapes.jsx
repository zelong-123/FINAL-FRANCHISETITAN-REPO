// The charts of the loading views: the same frame as the real chart, with grey shapes in place of the
// bars, lines and slices, and a light passing over them (.sk-fill in tailwind.css).
import React from 'react';

const COLUMNS = [34, 48, 42, 60, 52, 70, 62, 82, 74, 92, 80, 58];
const BARS = [92, 76, 63, 52, 41, 34, 27, 20];
const WAVE = [70, 58, 62, 46, 50, 36, 40, 26, 30, 16, 20, 44];

const at = (index) => ({ '--sk-x': index * 60 });
/** A thin band that follows the points, as a line of the chart. */
const band = (shift) => {
  const x = (i) => `${((i / (WAVE.length - 1)) * 100).toFixed(1)}%`;
  const top = WAVE.map((y, i) => `${x(i)} ${y + shift}%`);
  const bottom = WAVE.map((y, i) => `${x(i)} calc(${y + shift}% + 3px)`).reverse();
  return `polygon(${[...top, ...bottom].join(', ')})`;
};

/** Left scale, the drawing area with its base line, and the labels under it. */
function Axes({ right = false, children }) {
  const ticks = (side) => <span className={`flex flex-col justify-between py-[8px] ${side}`}>{[0, 1, 2, 3, 4].map((i) => <i key={i} className="sk-fill w-[18px] h-[7px]" style={at(i)} />)}</span>;
  return (
    <div className="absolute inset-0 grid grid-cols-[34px_minmax(0,1fr)_auto] grid-rows-[minmax(0,1fr)_24px] gap-x-[8px] p-[8px_10px_0]">
      {ticks('items-end')}
      <div className="relative min-w-0 border-b border-line">{children}</div>
      {right ? ticks('items-start') : <span />}
      <span />
      <span className="flex items-center justify-between">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <i key={i} className="sk-fill w-[30px] h-[7px]" style={at(i)} />)}</span>
    </div>
  );
}

function Columns() {
  return (
    <Axes right>
      <div className="absolute inset-0 flex items-end justify-around">{COLUMNS.map((h, i) => <i key={i} className="sk-fill w-[min(30px,5%)] rounded-b-none!" style={{ height: `${h}%`, ...at(i) }} />)}</div>
      <i className="sk-fill absolute! inset-0 rounded-none!" style={{ clipPath: band(-8) }} />
    </Axes>
  );
}

function Lines() {
  return (
    <Axes>
      <i className="sk-fill absolute! inset-0 rounded-none!" style={{ clipPath: band(0) }} />
      <i className="sk-fill absolute! inset-0 rounded-none!" style={{ clipPath: band(14) }} />
    </Axes>
  );
}

function Bars({ count, label }) {
  return (
    <div className="absolute inset-0 grid grid-rows-[minmax(0,1fr)_24px] p-[8px_64px_0_8px]">
      <div className="flex flex-col justify-around border-b border-line">
        {Array.from({ length: count }, (_, i) => (
          <span key={i} className="flex items-center gap-[8px]">
            <span className="flex-none flex justify-end" style={{ width: label }}><i className="sk-fill h-[9px]" style={{ width: `${[72, 88, 60, 80, 66][i % 5]}%`, ...at(0) }} /></span>
            <span className="flex-1 min-w-0"><i className="sk-fill h-[22px]" style={{ width: `${BARS[i % BARS.length]}%`, ...at(2) }} /></span>
          </span>
        ))}
      </div>
      <span className="flex items-center justify-between" style={{ paddingLeft: label + 8 }}>{[0, 1, 2, 3, 4].map((i) => <i key={i} className="sk-fill w-[22px] h-[7px]" style={at(i)} />)}</span>
    </div>
  );
}

function Ring() {
  return <div className="absolute inset-0 grid place-items-center"><i className="sk-fill h-[88%] aspect-square rounded-full! [mask:radial-gradient(closest-side,transparent_67%,#000_68%)]" /></div>;
}

export default function ChartShape({ kind, count = 5, label = 92 }) {
  return (
    <div data-sk-skip="" className="absolute inset-0">
      {kind === 'columns' ? <Columns /> : kind === 'lines' ? <Lines /> : kind === 'ring' ? <Ring /> : <Bars count={count} label={label} />}
    </div>
  );
}
