// k6 run: warm-up, then 2 scenarios for 60 s each.
// reports: weekly report reads across 20 clients x 4 weeks (cache-aside in front of Airtable)
// webhooks: signed Stripe events, unique ids (inbox insert + queue send per call)
import http from 'k6/http';
import crypto from 'k6/crypto';
import { check } from 'k6';

const BASE = __ENV.BASE_URL || 'http://localhost:8080';
const KEY = 'k'.repeat(32);
const CLIENTS = JSON.parse(__ENV.CLIENT_IDS);
const WEEKS = ['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23'];

export const options = {
  scenarios: {
    reports: {
      executor: 'constant-arrival-rate',
      rate: 200,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 50,
      exec: 'reports',
    },
    webhooks: {
      executor: 'constant-arrival-rate',
      rate: 100,
      timeUnit: '1s',
      duration: '60s',
      preAllocatedVUs: 50,
      exec: 'webhooks',
    },
  },
  thresholds: {
    'http_req_duration{scenario:reports}': ['p(95)<300'],
    'http_req_duration{scenario:webhooks}': ['p(95)<300'],
    http_req_failed: ['rate<0.01'],
  },
  summaryTrendStats: ['avg', 'p(50)', 'p(95)', 'p(99)', 'max'],
};

// Warm the cache first (one cold load of the Airtable snapshot); the scenarios then measure steady state.
export function setup() {
  const t0 = Date.now();
  for (const c of CLIENTS)
    for (const w of WEEKS)
      http.get(`${BASE}/v1/reports/weekly?clientId=${c}&weekStart=${w}`, {
        headers: { Authorization: `Bearer ${KEY}` },
        timeout: '120s',
      });
  console.log(`warm-up: ${CLIENTS.length * WEEKS.length} reports in ${Date.now() - t0} ms`);
}

export function reports() {
  const c = CLIENTS[Math.floor(Math.random() * CLIENTS.length)];
  const w = WEEKS[Math.floor(Math.random() * WEEKS.length)];
  const r = http.get(`${BASE}/v1/reports/weekly?clientId=${c}&weekStart=${w}`, { headers: { Authorization: `Bearer ${KEY}` } });
  check(r, { 'report 200': (x) => x.status === 200 });
}

export function webhooks() {
  const id = `evt_${__VU}_${__ITER}_${Date.now()}`;
  const payload = JSON.stringify({
    id,
    object: 'event',
    type: 'invoice.paid',
    data: { object: { object: 'invoice', id: 'in_load' } },
  });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.hmac('sha256', 'whsec_load', `${t}.${payload}`, 'hex');
  const r = http.post(`${BASE}/v1/webhooks/stripe`, payload, {
    headers: { 'Content-Type': 'application/json', 'Stripe-Signature': `t=${t},v1=${sig}` },
  });
  check(r, { 'webhook 200': (x) => x.status === 200 });
}
