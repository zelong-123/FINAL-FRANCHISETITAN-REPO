// The profile icon of a person without a photo, the same one in Activities and in Applicant monitoring.
import React from 'react';

export default function ProfileIcon({ size = 36, className = '' }) {
  return (
    <svg data-sk-block="" aria-hidden="true" viewBox="0 0 36 36" width={size} height={size} className={`flex-none rounded-full ${className}`}>
      <circle cx="18" cy="18" r="18" fill="#2f3b94" />
      <circle cx="18" cy="13.6" r="5.4" fill="#111726" />
      <path d="M7.4 27.2c1.9-4.2 6-6.6 10.6-6.6s8.7 2.4 10.6 6.6A14 14 0 0 1 18 32a14 14 0 0 1-10.6-4.8Z" fill="#111726" />
    </svg>
  );
}
