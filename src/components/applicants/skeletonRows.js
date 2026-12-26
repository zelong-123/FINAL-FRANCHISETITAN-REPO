// Sample rows for the first loading of the Applicants tabs (never shown as text: only their shape is).
const NAMES = ['Cristina Manalo', 'Ramon Del Rosario', 'Joshua Ramos', 'Grace Tolentino', 'Miguel Fernandez', 'Bea Santiago', 'Oscar Reyes', 'Hazel Morales', 'Kevin Torres', 'Lea Soriano', 'Victor Hernandez', 'Diana Rivera', 'Henry Agustin', 'Sheila Uy', 'Elaine Navarro'];
const BRANDS = ['Daily Dash', 'Kkopi', 'La Pasta', 'GoDo'];
const CITIES = ['Muntinlupa City', 'Las Piñas City', 'Bacoor City', 'Antipolo City'];
const DAY = '2026-11-26T00:00:00Z';
const person = (i) => ({ applicant_code: `APL-2026-000${10 + i}`, full_name: NAMES[i % NAMES.length], email: `${NAMES[i % NAMES.length].toLowerCase().replace(/ /g, '.')}@demo.example.com`, phone: '09171234567', preferred_brand: { name: BRANDS[i % 4] } });

export const SAMPLE_ROWS = {
  franchisees: Array.from({ length: 7 }, (_, i) => ({
    id: -1 - i, applicant: person(i), business_name: `${BRANDS[i % 4]} ${CITIES[i % 4]} – Poblacion`, has_portal_account: true, approval_date: DAY, locations: [{ city: CITIES[i % 4], name: `${BRANDS[i % 4]} ${CITIES[i % 4]} – Poblacion` }],
  })),
  archived: Array.from({ length: 4 }, (_, i) => ({
    id: -1 - i, ...person(i), application_date: DAY, assigned_sales: { id: 1, full_name: 'Herald Sales' }, status: 'rejected', status_label: 'Rejected', archived_at: DAY,
    archive_reason: 'The applicant withdrew: the family decided to postpone the business.', days_in_stage: 37,
  })),
  detail: Array.from({ length: 15 }, (_, i) => ({
    id: -1 - i, ...person(i), brand: BRANDS[i % 4], status: 'scheduled', status_label: 'Orientation & Tasting', step: 2, step_total: 7, updated_at: DAY, approved_at: DAY, rejected_at: DAY, rejection_remarks: 'Did not continue the application',
  })),
};
