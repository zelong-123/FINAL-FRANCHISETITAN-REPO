// The × inside a search box or a filter dropdown: shows once something is typed or chosen, clears it with one click.
import React from 'react';
import { FaXmark } from 'react-icons/fa6';

/** For a box that is already a flex row (label + field): put it after the field. */
export function ClearButton({ show, onClear, what = 'search', className = '' }) {
  if (!show) return null;
  const clear = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const field = event.currentTarget.parentElement?.querySelector('input:not([type="date"])');
    onClear();
    field?.focus();
  };
  return (
    <button type="button" data-sk-skip="" aria-label={`Clear ${what}`} title="Clear" onMouseDown={(event) => event.preventDefault()} onClick={clear}
      className={`flex-none inline-grid place-items-center w-[22px] h-[22px] min-h-0! p-0! m-0 border-0! rounded-[6px]! bg-transparent! shadow-none! text-[#f4696b]! text-[14px]! cursor-pointer transition-colors duration-150 hover:bg-[rgba(244,105,107,.14)]! focus-visible:outline-2 focus-visible:outline-[#f4696b] ${className}`}>
      <FaXmark aria-hidden="true" />
    </button>
  );
}

/** For a field with its own border. In a dropdown the × stands before the arrow, which cannot be moved. */
export default function Clearable({ on, onClear, what, className = '', children }) {
  const room = on ? '[&>select]:pr-[52px]! [&>input]:pr-[36px]!' : '';
  return (
    <div className={`relative [&>input::-webkit-search-cancel-button]:hidden ${className || 'inline-flex'} ${room}`}>
      {children}
      <ClearButton show={on} onClear={onClear} what={what} className={`absolute! top-1/2 -translate-y-1/2 z-2 right-[7px] [select~&]:right-[27px]`} />
    </div>
  );
}
