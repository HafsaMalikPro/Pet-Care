import http from 'k6/http';
import { check, group, sleep } from 'k6';
import { Counter } from 'k6/metrics';

// Local-only load test (see docs/LOAD_TEST_RESULTS.md). Read-mostly owner workload with think time.
const D = JSON.parse(open('./tokens.json'));
// BASES: comma-separated API instances; each VU sticks to one (round robin), as behind a load balancer.
const BASES = (__ENV.BASES ?? 'http://localhost:4100/api/v1').split(',');
const BASE = BASES[(__VU - 1) % BASES.length];
const VUS = Number(__ENV.VUS ?? 50);
const HOLD = __ENV.HOLD ?? '60s';
const leaks = new Counter('cross_user_leaks');

export const options = {
  scenarios: { owners: { executor: 'ramping-vus', startVUs: 0, stages: [{ duration: '20s', target: VUS }, { duration: HOLD, target: VUS }, { duration: '10s', target: 0 }], gracefulRampDown: '10s' } },
  thresholds: { http_req_failed: ['rate<0.01'], 'http_req_duration{kind:read}': ['p(95)<500', 'p(99)<1000'], cross_user_leaks: ['count==0'] },
  summaryTrendStats: ['avg', 'min', 'med', 'p(90)', 'p(95)', 'p(99)', 'max'],
};

export default function () {
  const me = D.users[(__VU - 1) % D.users.length];
  const params = (name) => ({ headers: { Authorization: `Bearer ${me.token}` }, tags: { kind: 'read', name } });
  const r = Math.random();
  if (r < 0.4) {
    group('dashboard', () => {
      check(http.get(`${BASE}/auth/me`, params('me')), { 'me 200': (x) => x.status === 200 });
      const pets = http.get(`${BASE}/pets`, params('pets'));
      check(pets, { 'pets 200': (x) => x.status === 200 });
      if (pets.status === 200) {
        const ids = (pets.json('data') || []).map((p) => p.id);
        if (ids.length !== 1 || ids[0] !== me.petId) leaks.add(1); // only the caller's own pet may ever appear
      }
      http.get(`${BASE}/notifications/unread-count`, params('unread'));
    });
  } else if (r < 0.6) {
    group('pet profile', () => {
      check(http.get(`${BASE}/pets/${me.petId}`, params('pet')), { 'pet 200': (x) => x.status === 200 });
      http.get(`${BASE}/appointments?pageSize=10`, params('appointments'));
    });
  } else if (r < 0.8) {
    group('clinic browsing', () => {
      check(http.get(`${BASE}/clinics?pageSize=12`, params('clinics')), { 'clinics 200': (x) => x.status === 200 });
      http.get(`${BASE}/clinics/${D.slug}`, params('clinic'));
    });
  } else if (r < 0.9) {
    group('availability', () => {
      check(http.get(`${BASE}/clinics/${D.clinicId}/availability?branchId=${D.branchId}&serviceId=${D.serviceId}&days=7`, params('availability')), { 'availability 200': (x) => x.status === 200 });
    });
  } else {
    group('catalogs and content', () => {
      http.get(`${BASE}/species`, params('species'));
      http.get(`${BASE}/vaccines`, params('vaccines'));
      http.get(`${BASE}/content?type=LIBRARY`, params('content'));
    });
  }
  sleep(2 + Math.random() * 3);
}
