// Calls for the pages without a sign-in (public inquiry form, Applicant link). Kept apart from
// lib/api.js so a 401 here never signs a staff user out or redirects to the login page.
import { API_BASE_URL } from './api';

export class PublicError extends Error {
  constructor(message, status, errors = {}) { super(message); this.status = status; this.errors = errors; }
}

export async function publicRequest(path, { method = 'GET', body, session } = {}) {
  const isForm = body instanceof FormData;
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: { Accept: 'application/json', ...(body && !isForm ? { 'Content-Type': 'application/json' } : {}), ...(session ? { 'x-link-session': session } : {}) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new PublicError('We could not reach Franchise Titan. Check your connection and try again.', 0);
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new PublicError(payload.message || 'Something went wrong. Please try again.', response.status, payload.errors || {});
  return payload;
}

let reference = null;
export const publicLocations = () => (reference ??= publicRequest('/public/locations').then((r) => r.data).catch((e) => { reference = null; throw e; }));
const barangayCache = new Map();
export const publicBarangays = (city) => {
  if (!barangayCache.has(city)) barangayCache.set(city, publicRequest(`/public/locations/${encodeURIComponent(city)}/barangays`).then((r) => r.data));
  return barangayCache.get(city);
};
