import React from 'react';
import { Field } from '../ApiUi';
import { AGREED_VIA } from '../../lib/scheduleSessions';

/** How Sales agreed on the schedule with the applicant. The booking then waits for Admin. */
export default function AgreedVia({ value, onChange, moving = false }) {
  return (
    <Field label="Agreed with the applicant via" required full
      hint={moving ? 'The new time goes to Admin. An approved schedule stays official until Admin approves the new one.' : 'The schedule goes to Admin. Once approved, it is official and the applicant is emailed.'}>
      <select required value={value} onChange={(event) => onChange(event.target.value)}>
        <option value="">Select how you agreed</option>
        {AGREED_VIA.map((item) => <option key={item} value={item}>{item}</option>)}
      </select>
    </Field>
  );
}
