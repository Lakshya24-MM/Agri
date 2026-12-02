import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

process.env.DB_PATH = path.join(os.tmpdir(), `aeh-test-${Date.now()}.db`);
const { createApp } = await import('../server/app.js');
const { get, run, hashPassword } = await import('../server/lib/core.js');

let server, base;
before(async () => {
  run(`INSERT INTO users (name,phone,password_hash,role,verified,district) VALUES ('Admin','9111111111',?, 'admin',1,'Pune')`, hashPassword('adminpw'));
  server = createApp();
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

async function api(method, url, body, token, headers = {}) {
  const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, data: await res.json() };
}
const reg = (name, phone, role) => api('POST', '/api/auth/register', { name, phone, password: 'secret1', role,
  district: 'Pune', id_type: 'aadhaar', id_last4: '1234' });
const future = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);

test('full rental lifecycle with late fee and deposit settlement', async () => {
  const admin = (await api('POST', '/api/auth/login', { phone: '9111111111', password: 'adminpw' })).data.token;
  const owner = await reg('Owner One', '9222222222', 'owner');
  const farmer = await reg('Farmer One', '9333333333', 'farmer');
  assert.equal(owner.status, 200);

  // Unverified users cannot list or book
  let r = await api('POST', '/api/equipment', { title: 'X' }, owner.data.token);
  assert.equal(r.status, 403);

  for (const u of [owner, farmer]) await api('POST', `/api/admin/users/${u.data.user.id}/verify`, { approve: true }, admin);

  r = await api('POST', '/api/equipment', { title: 'Test Tractor', category: 'Tractor', tech_level: 'advanced',
    district: 'Pune', mode: 'rent', rent_per_day: 1000, deposit: 3000, gps_enabled: true }, owner.data.token);
  assert.equal(r.status, 201);
  const eq = r.data;

  r = await api('GET', `/api/quote?equipment_id=${eq.id}&start=${future(2)}&end=${future(4)}`);
  assert.deepEqual([r.data.days, r.data.rent_total, r.data.platform_fee, r.data.total_due], [3, 3000, 150, 6150]);

  r = await api('POST', '/api/bookings', { equipment_id: eq.id, start_date: future(2), end_date: future(4) }, farmer.data.token);
  assert.equal(r.status, 201);
  const id = r.data.id;

  // Out-of-order action is rejected
  assert.equal((await api('POST', `/api/bookings/${id}/pay`, {}, farmer.data.token)).status, 409);
  assert.equal((await api('POST', `/api/bookings/${id}/confirm`, {}, owner.data.token)).data.status, 'confirmed');
  assert.equal((await api('POST', `/api/bookings/${id}/pay`, {}, farmer.data.token)).data.status, 'paid');
  assert.equal((await api('POST', `/api/bookings/${id}/handover`, { notes: 'Good condition, 2 scratches' }, owner.data.token)).data.status, 'in_use');

  // Double booking blocked
  r = await api('POST', '/api/bookings', { equipment_id: eq.id, start_date: future(3), end_date: future(5) }, farmer.data.token);
  assert.equal(r.status, 400);

  // Return 2 days late -> 2 * 1000 * 1.5 = 3000 late fee, fully taken from the 3000 deposit
  r = await api('POST', `/api/bookings/${id}/return`, { returned_on: future(6), damage_charge: 500 }, owner.data.token);
  assert.equal(r.data.status, 'completed');
  assert.equal(r.data.late_fee, 3000);
  assert.equal(r.data.deposit_refund, 0);
  assert.equal(r.data.extra_due, 500);
  assert.equal(r.data.owner_payout, 3000 + 3000);

  assert.equal((await api('POST', `/api/bookings/${id}/review`, { rating: 5, review: 'Great' }, farmer.data.token)).data.rating, 5);

  const stats = (await api('GET', '/api/admin/stats', null, admin)).data;
  assert.equal(stats.transactions, 1);
  assert.equal(stats.contribution_margin_pct, 80);   // (150 - 30) / 150
});

test('GPS geofence raises an alert', async () => {
  const admin = (await api('POST', '/api/auth/login', { phone: '9111111111', password: 'adminpw' })).data.token;
  const eq = get('SELECT * FROM equipment WHERE gps_enabled = 1');
  assert.equal((await api('POST', `/api/tracking/${eq.id}/ping`, { lat: 18.5, lng: 73.8 }, null, { 'x-device-key': 'wrong' })).status, 401);
  let r = await api('POST', `/api/tracking/${eq.id}/ping`, { lat: 18.52, lng: 73.86 }, null, { 'x-device-key': eq.device_key });
  assert.equal(r.data.outside_geofence, false);
  r = await api('POST', `/api/tracking/${eq.id}/ping`, { lat: 19.9, lng: 75.3 }, null, { 'x-device-key': eq.device_key });
  assert.equal(r.data.outside_geofence, true);
  assert.ok(r.data.alert);
  const alerts = (await api('GET', '/api/admin/alerts', null, admin)).data;
  assert.equal(alerts.length, 1);
});

test('auth validation and protection', async () => {
  assert.equal((await api('POST', '/api/auth/register', { name: 'A' })).status, 400);
  assert.equal((await api('GET', '/api/admin/stats')).status, 401);
  assert.equal((await api('POST', '/api/auth/login', { phone: '9222222222', password: 'nope' })).status, 401);
  assert.equal((await reg('Dup', '9222222222', 'farmer')).status, 400);
});

test('rent and buy options + equipment comparison API', async () => {
  const owner = (await api('POST', '/api/auth/login', { phone: '9222222222', password: 'secret1' })).data.token;
  const farmer = (await api('POST', '/api/auth/login', { phone: '9333333333', password: 'secret1' })).data.token;

  // Create a 'both' listing and a 'buy'-only listing
  const bothEq = (await api('POST', '/api/equipment', {
    title: 'Dual Mode Tractor', category: 'Tractor', tech_level: 'basic',
    district: 'Pune', mode: 'both', rent_per_day: 1500, buy_price: 550000, deposit: 4000,
  }, owner)).data;
  const buyEq = (await api('POST', '/api/equipment', {
    title: 'Solar Sprayer BuyOnly', category: 'Sprayer', tech_level: 'basic',
    district: 'Pune', mode: 'buy', rent_per_day: 0, buy_price: 6000, deposit: 0,
  }, owner)).data;

  // Buy-only cannot be rented; rent-only cannot be bought
  assert.equal((await api('POST', '/api/bookings', {
    equipment_id: buyEq.id, order_type: 'rent', start_date: future(2), end_date: future(3),
  }, farmer)).status, 400);

  // Buy quote & full purchase lifecycle on 'both' listing
  const bq = await api('GET', `/api/quote?equipment_id=${bothEq.id}&type=buy`);
  assert.equal(bq.status, 200);
  assert.deepEqual([bq.data.order_type, bq.data.buy_price, bq.data.deposit, bq.data.total_due], ['buy', 550000, 0, 550150]);

  const order = await api('POST', '/api/bookings', {
    equipment_id: bothEq.id, order_type: 'buy', start_date: future(1), fulfilment: 'delivery',
  }, farmer);
  assert.equal(order.status, 201);
  assert.equal(order.data.order_type, 'buy');
  assert.equal(order.data.rent_total, 550000);
  assert.equal(order.data.deposit, 0);

  const oid = order.data.id;
  assert.equal((await api('POST', `/api/bookings/${oid}/confirm`, {}, owner)).data.status, 'confirmed');
  assert.equal((await api('POST', `/api/bookings/${oid}/pay`, {}, farmer)).data.status, 'paid');
  assert.equal((await api('POST', `/api/bookings/${oid}/handover`, { notes: 'Delivered in new condition' }, owner)).data.status, 'in_use');
  const completed = (await api('POST', `/api/bookings/${oid}/return`, { returned_on: future(1), notes: 'Handover signed' }, owner)).data;
  assert.equal(completed.status, 'completed');
  assert.equal(completed.owner_payout, 550000);

  // Filter by mode & compare multiple equipment
  const buyList = (await api('GET', '/api/equipment?mode=buy')).data;
  assert.ok(buyList.some((x) => x.id === bothEq.id));
  assert.ok(buyList.some((x) => x.id === buyEq.id));

  const cmp = await api('GET', `/api/equipment/compare?ids=${bothEq.id},${buyEq.id}`);
  assert.equal(cmp.status, 200);
  assert.equal(cmp.data.length, 2);
});
