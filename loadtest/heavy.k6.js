import http from 'k6/http';
import { check, sleep } from 'k6';
import { Counter } from 'k6/metrics';
const limited = new Counter('rate_limited_429');

// Dashboards, reports and pagination over large datasets (loadtest/setup-heavy.js). Local only.
// Each staff scenario uses ONE account, so it is paced under the per-user limit (300/min, not raised for tests);
// owners rotate over 199 accounts with think time. 429 answers are counted separately (the limiter working).
//   k6 run -e VUS=20 -e DURATION=60s heavy.k6.js
const D = JSON.parse(open('./tokens-heavy.json'));
const BASE = __ENV.BASE ?? 'http://localhost:4100/api/v1';
const VUS = Number(__ENV.VUS ?? 20);
const DURATION = __ENV.DURATION ?? '60s';

export const options = {
  scenarios: {
    owner_dashboard: { executor: 'constant-vus', vus: VUS, duration: DURATION, exec: 'ownerDashboard' },
    // one staff account each: 6-9 requests per iteration, one iteration every 2.5 s = under 300/min
    clinic: { executor: 'constant-vus', vus: 1, duration: DURATION, exec: 'clinic' },
    admin: { executor: 'constant-vus', vus: 1, duration: DURATION, exec: 'admin' },
    paging: { executor: 'constant-vus', vus: 1, duration: DURATION, exec: 'paging' },
  },
  thresholds: {
    checks: ['rate>0.99'], rate_limited_429: ['count==0'],
    // one entry per endpoint so the summary reports each (budget: p95 under 500 ms)
    ...Object.fromEntries(['owner_dashboard', 'clinic_dashboard', 'clinic_report_year', 'invoices_page1', 'invoices_page700', 'inventory_low_stock', 'inventory_search', 'admin_analytics', 'audit_first_page', 'audit_keyset_next', 'audit_offset_page2000', 'admin_user_search', 'notif_first_page', 'notif_keyset_next', 'notif_offset_page5000', 'notif_unread_count'].map((n) => [`http_req_duration{name:${n}}`, ['p(95)<500']])),
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};
const get = (path, token, name, clinic) => {
  const r = http.get(`${BASE}${path}`, { headers: { Authorization: `Bearer ${token}`, ...(clinic ? { 'X-Clinic-Id': D.clinicId } : {}) }, tags: { name } });
  if (r.status === 429) limited.add(1, { name });
  check(r, { [`${name} 200`]: (x) => x.status === 200 });
  return r;
};

export function ownerDashboard() {
  get('/dashboard/owner', D.owners[Math.floor(Math.random() * D.owners.length)], 'owner_dashboard');
  sleep(0.5 + Math.random());
}

export function clinic() {
  const from = new Date(Date.now() - 365 * 86400000).toISOString(), to = new Date().toISOString();
  get('/clinic/dashboard', D.vet, 'clinic_dashboard', true);
  get(`/clinic/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`, D.vet, 'clinic_report_year', true); // 20k invoices
  get('/clinic/invoices?pageSize=25', D.vet, 'invoices_page1', true);
  get('/clinic/invoices?pageSize=25&page=700', D.vet, 'invoices_page700', true);
  get('/clinic/inventory?pageSize=25&lowStock=true', D.vet, 'inventory_low_stock', true); // 5k items
  get('/clinic/inventory?pageSize=25&q=Load%20item%204999', D.vet, 'inventory_search', true);
  sleep(2.5);
}

export function admin() {
  get('/admin/analytics', D.admin, 'admin_analytics');
  let r = get('/admin/audit-logs?pageSize=50', D.admin, 'audit_first_page'); // 200k rows
  for (let i = 0; i < 5 && r.status === 200; i++) {
    const cursor = r.json('meta.nextCursor');
    if (!cursor) break;
    r = get(`/admin/audit-logs?pageSize=50&cursor=${encodeURIComponent(cursor)}`, D.admin, 'audit_keyset_next');
  }
  get('/admin/audit-logs?pageSize=50&page=2000', D.admin, 'audit_offset_page2000');
  get('/admin/users?pageSize=25&q=loadtest.9', D.admin, 'admin_user_search');
  sleep(2.5);
}

export function paging() {
  let r = get('/notifications?pageSize=20', D.heavyOwner, 'notif_first_page'); // 200k rows for this user
  for (let i = 0; i < 5 && r.status === 200; i++) {
    const cursor = r.json('meta.nextCursor');
    if (!cursor) break;
    r = get(`/notifications?pageSize=20&cursor=${encodeURIComponent(cursor)}`, D.heavyOwner, 'notif_keyset_next');
  }
  get('/notifications?pageSize=20&page=5000', D.heavyOwner, 'notif_offset_page5000');
  get('/notifications/unread-count', D.heavyOwner, 'notif_unread_count');
  sleep(2.5);
}
