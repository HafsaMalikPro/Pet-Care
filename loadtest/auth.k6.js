import http from 'k6/http';
import { check } from 'k6';

// Sign-in under load: argon2 verification, session + refresh token creation, audit and login events.
// Run against an instance started for this measurement only (see docs/PERFORMANCE_TEST_REPORT.md), never production.
const D = JSON.parse(open('./auth-users.json'));
const BASE = __ENV.BASE ?? 'http://localhost:4101/api/v1';
export const options = {
  scenarios: { signin: { executor: 'constant-vus', vus: Number(__ENV.VUS ?? 10), duration: __ENV.DURATION ?? '60s' } },
  thresholds: { http_req_failed: ['rate<0.01'], 'http_req_duration{name:login}': ['p(95)<1500'], 'http_req_duration{name:me}': ['p(95)<300'], 'http_req_duration{name:refresh}': ['p(95)<500'] },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'max'],
};
export default function () {
  const email = D.emails[Math.floor(Math.random() * D.emails.length)];
  const r = http.post(`${BASE}/auth/token`, JSON.stringify({ email, password: D.password, deviceName: 'k6' }), { headers: { 'Content-Type': 'application/json' }, tags: { name: 'login' } });
  check(r, { 'login 200': (x) => x.status === 200 || x.status === 201 });
  if (r.status >= 300) return;
  const { accessToken, refreshToken } = r.json('data');
  check(http.get(`${BASE}/auth/me`, { headers: { Authorization: `Bearer ${accessToken}` }, tags: { name: 'me' } }), { 'me 200': (x) => x.status === 200 });
  const rf = http.post(`${BASE}/auth/token/refresh`, JSON.stringify({ refreshToken }), { headers: { 'Content-Type': 'application/json' }, tags: { name: 'refresh' } });
  check(rf, { 'refresh 200': (x) => x.status === 200 || x.status === 201 });
}
