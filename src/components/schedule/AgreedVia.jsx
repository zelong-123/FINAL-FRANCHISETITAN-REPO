import React from 'react';
import { Field } from '../ApiUi';
import { AGREED_VIA } from '../../lib/scheduleSessions';

/** How Sales agreed on the schedule with the applicant. The booking then waits for Admin. */
export default function AgreedVia({ value, onChange, moving = false }) {
  return (
    <Field label="Agreed with the applicant via (optional)" full
      hint={moving ? 'The current schedule stays until Admin approves the new time.' : 'Admin approves the schedule first.'}>
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Not specified</option>
        {AGREED_VIA.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </Field>
  );
}
