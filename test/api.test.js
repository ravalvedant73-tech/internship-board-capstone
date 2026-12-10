const test = require('node:test');
const assert = require('node:assert/strict');
const { openDb, importRecords } = require('../src/db');
const { createApp } = require('../src/app');

const RECORDS = Array.from({ length: 8 }, (_, i) => ({
  id: `INT-${200 + i}`,
  title: i === 3 ? 'Node.js Backend Intern' : `Intern ${i}`,
  domain: i % 2 ? 'UI/UX' : 'Full Stack Development',
  mode: i % 3 === 0 ? 'On-site' : 'Remote',
  location: 'India',
  skills: i === 3 ? ['Node.js', 'SQL'] : ['Figma'],
  openings: i === 7 ? 0 : 2,
}));

const VALID = { applicant_name: 'Vedant Raval', applicant_email: 'vedant@example.com', phone: '+91 95107 90244', message: 'Keen to learn.', consent: true };

function start(opts) {
  const db = openDb(':memory:');
  importRecords(db, { internships: RECORDS });
  const server = createApp(db, opts).listen(0);
  const base = `http://localhost:${server.address().port}`;
  const call = async (path, { method = 'GET', body, headers } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: body !== undefined && !headers ? { 'Content-Type': 'application/json' } : headers,
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    let json = null;
    try { json = await res.json(); } catch { /* not JSON */ }
    return { res, status: res.status, json };
  };
  return { db, server, call, stop: () => server.close() };
}

test('list: pagination, filters, search', async (t) => {
  const s = start(); t.after(s.stop);
  let r = await s.call('/api/internships?limit=3&page=2');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.length, 3);
  assert.deepEqual(r.json.meta, { page: 2, limit: 3, total: 8, total_pages: 3 });
  assert.ok(Array.isArray(r.json.data[0].skills));

  r = await s.call('/api/internships?domain=ui/ux'); assert.equal(r.json.meta.total, 4);
  r = await s.call('/api/internships?mode=on-site'); assert.equal(r.json.meta.total, 3);
  r = await s.call('/api/internships?q=node'); assert.equal(r.json.data[0].id, 'INT-203');
  r = await s.call('/api/internships?page=0'); assert.equal(r.status, 400);
  r = await s.call('/api/internships?sort=password'); assert.equal(r.status, 400);
  r = await s.call('/api/internships/filters'); assert.deepEqual(r.json.data.modes, ['On-site', 'Remote']);
});

test('detail: found and not found', async (t) => {
  const s = start(); t.after(s.stop);
  let r = await s.call('/api/internships/INT-200'); assert.equal(r.status, 200); assert.equal(r.json.data.accepting_applications, true);
  r = await s.call('/api/internships/INT-207'); assert.equal(r.json.data.accepting_applications, false);
  r = await s.call('/api/internships/NOPE'); assert.equal(r.status, 404); assert.equal(r.json.error.code, 'NOT_FOUND');
});

test('application: success (201) and duplicate (409)', async (t) => {
  const s = start(); t.after(s.stop);
  let r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: VALID });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.internship_id, 'INT-200');
  assert.equal(r.json.data.applicant_email, undefined, 'email is not echoed back');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM applications').get().n, 1);

  r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: { ...VALID, applicant_email: 'VEDANT@example.com' } });
  assert.equal(r.status, 409); assert.equal(r.json.error.code, 'DUPLICATE_APPLICATION');
});

test('application: server-side validation rejects bad input (400) with per-field details', async (t) => {
  const s = start({ applyLimit: 100 }); t.after(s.stop); // high limit: this test sends many invalid requests
  const bad = async (patch, field) => {
    const r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: { ...VALID, ...patch } });
    assert.equal(r.status, 400, `expected 400 for ${field}`);
    assert.ok(r.json.error.details.some((d) => d.field === field), `details should mention ${field}`);
  };
  await bad({ applicant_name: '' }, 'applicant_name');
  await bad({ applicant_name: '<script>alert(1)</script>' }, 'applicant_name');
  await bad({ applicant_email: 'not-an-email' }, 'applicant_email');
  await bad({ applicant_email: 'ravalvedant73@gmail./com' }, 'applicant_email');
  await bad({ applicant_email: 'a@b..com' }, 'applicant_email');
  await bad({ applicant_email: 'a@gmail,com' }, 'applicant_email');
  await bad({ applicant_email: 123 }, 'applicant_email');
  await bad({ phone: 'abc' }, 'phone');
  await bad({ message: 'x'.repeat(501) }, 'message');
  await bad({ consent: false }, 'consent');
  await bad({ consent: 'true' }, 'consent');
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM applications').get().n, 0, 'nothing stored');
});

test('application: closed, unknown, wrong content type, bad JSON, oversized body', async (t) => {
  const s = start(); t.after(s.stop);
  let r = await s.call('/api/internships/INT-207/applications', { method: 'POST', body: VALID });
  assert.equal(r.status, 409); assert.equal(r.json.error.code, 'APPLICATIONS_CLOSED');
  r = await s.call('/api/internships/NOPE/applications', { method: 'POST', body: VALID }); assert.equal(r.status, 404);
  r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: 'name=x', headers: { 'Content-Type': 'text/plain' } });
  assert.equal(r.status, 415);
  r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: '{bad', headers: { 'Content-Type': 'application/json' } });
  assert.equal(r.status, 400); assert.equal(r.json.error.code, 'INVALID_JSON');
  r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: { ...VALID, message: 'x'.repeat(20000) } });
  assert.equal(r.status, 413);
});

test('SQL injection attempts are treated as plain data', async (t) => {
  const s = start(); t.after(s.stop);
  const payloads = ["'; DROP TABLE internships; --", "' OR '1'='1", '%', '_'];
  for (const p of payloads) {
    const r = await s.call(`/api/internships?q=${encodeURIComponent(p)}`);
    assert.equal(r.status, 200);
    assert.equal(r.json.data.length, 0, `payload ${p} should match nothing`);
  }
  let r = await s.call(`/api/internships?domain=${encodeURIComponent("x' OR 1=1 --")}`); assert.equal(r.json.data.length, 0);
  r = await s.call(`/api/internships/${encodeURIComponent("INT-200' OR '1'='1")}`); assert.equal(r.status, 404);
  r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: { ...VALID, applicant_name: "Robert'); DROP TABLE applications;--" } });
  assert.equal(r.status, 400); // rejected by validation; and even if it were allowed it would be bound as a parameter
  assert.equal(s.db.prepare('SELECT COUNT(*) AS n FROM internships').get().n, 8, 'table still intact');
  assert.equal((await s.call('/api/internships')).json.meta.total, 8);
});

test('secure headers are set', async (t) => {
  const s = start(); t.after(s.stop);
  const { res } = await s.call('/api/internships');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.match(res.headers.get('content-security-policy'), /script-src 'self'/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('x-frame-options') || /frame-ancestors/.test(res.headers.get('content-security-policy')));
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.ok(res.headers.get('referrer-policy'));
});

test('rate limiting: application endpoint returns 429 after the limit', async (t) => {
  const s = start({ applyLimit: 3 }); t.after(s.stop);
  const statuses = [];
  for (let i = 0; i < 5; i++) {
    const r = await s.call('/api/internships/INT-200/applications', { method: 'POST', body: { ...VALID, applicant_email: `user${i}@example.com` } });
    statuses.push(r.status);
    if (r.status === 429) { assert.equal(r.json.error.code, 'RATE_LIMITED'); assert.ok(r.res.headers.get('retry-after')); }
  }
  assert.deepEqual(statuses, [201, 201, 201, 429, 429]);
});

test('rate limiting: general API limit returns 429', async (t) => {
  const s = start({ apiLimit: 4 }); t.after(s.stop);
  const statuses = [];
  for (let i = 0; i < 6; i++) statuses.push((await s.call('/api/internships')).status);
  assert.deepEqual(statuses, [200, 200, 200, 200, 429, 429]);
});

test('frontend is served', async (t) => {
  const s = start(); t.after(s.stop);
  const res = await fetch(`http://localhost:${s.server.address().port}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /Internship Board/);
});
