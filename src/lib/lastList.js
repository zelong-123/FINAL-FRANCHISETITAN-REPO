// Where the user was in Applicant monitoring: the stage category, the filters, the page and the picked row.
// "Back" on an applicant's page returns there. Kept for this browser tab only.
const KEY = 'applicants-last-list';

export function saveLastList(userId, list) {
  try { sessionStorage.setItem(KEY, JSON.stringify({ userId, ...list })); } catch { /* not remembered */ }
}
export function readLastList(userId) {
  try { const v = JSON.parse(sessionStorage.getItem(KEY)); return v && v.userId === userId ? v : null; } catch { return null; }
}
