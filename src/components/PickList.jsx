// A plain dropdown on a dark blue field, with nothing chosen until the user picks.
import React from 'react';
import { FaChevronDown } from 'react-icons/fa6';

/** `options` = [{ value, label }]. */
export default function PickList({ value, options, onChange, label, placeholder = 'Choose', disabled = false }) {
  return (
    <span className="relative block">
      <select aria-label={label} value={value ?? ''} disabled={disabled} onChange={(event) => onChange(event.target.value)}
        className={`w-full h-[34px] pl-[12px] pr-[30px] rounded-[6px] border border-line-strong bg-[#101a33] text-[12.5px] appearance-none outline-none cursor-pointer transition-colors hover:border-[rgba(226,232,255,.3)] focus:border-[var(--accent)] disabled:opacity-50 disabled:cursor-not-allowed [&>option]:bg-[#101a33] [&>option]:text-text ${value ? 'text-text' : 'text-muted'}`}>
        <option value="" disabled hidden>{placeholder}</option>
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
      <FaChevronDown aria-hidden="true" className="absolute right-[12px] top-1/2 -translate-y-1/2 text-[10px] text-muted pointer-events-none" />
    </span>
  );
}
