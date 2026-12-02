// Core helpers: config, database, errors, auth, router, pricing.
// Zero third-party dependencies – only Node built-ins (Node >= 22.13).
import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(__dirname, '..', '..');

// ---------- config ----------
// Minimal .env loader (no dotenv needed)
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
const num = (v, d) => (v !== undefined && v !== '' && !isNaN(+v) ? +v : d);
export const config = {
  port: num(process.env.PORT, 3000),
  secret: process.env.JWT_SECRET || 'dev-only-secret-change-me',
  dbPath: process.env.DB_PATH || path.join(ROOT, 'data', 'agriequip.db'),
  platformFee: num(process.env.PLATFORM_FEE, 150),     // ₹ flat fee per successful rental
  variableCost: num(process.env.VARIABLE_COST, 30),    // ₹ server + SMS + marketing per txn
  lateMultiplier: num(process.env.LATE_FEE_MULTIPLIER, 1.5),
  adminPhone: process.env.ADMIN_PHONE || '9000000000',
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  maxDays: 30,
};
if (process.env.NODE_ENV === 'production' && config.secret.startsWith('dev-only'))
  throw new Error('Set JWT_SECRET in production');

// ---------- database ----------
if (config.dbPath !== ':memory:') fs.mkdirSync(path.dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
db.exec(fs.readFileSync(path.join(ROOT, 'server', 'schema.sql'), 'utf8'));
if (!db.prepare("PRAGMA table_info(bookings)").all().some((c) => c.name === 'order_type')) {
  db.exec("ALTER TABLE bookings ADD COLUMN order_type TEXT NOT NULL DEFAULT 'rent' CHECK (order_type IN ('rent','buy'))");
}
export const all = (sql, ...p) => db.prepare(sql).all(...p).map((r) => ({ ...r }));
export const get = (sql, ...p) => { const r = db.prepare(sql).get(...p); return r ? { ...r } : undefined; };
export const run = (sql, ...p) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; };

// ---------- errors & validation ----------
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
export const bad = (m) => new HttpError(400, m);
export function need(cond, msg) { if (!cond) throw bad(msg); }
export const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
export const int = (v) => (Number.isFinite(+v) ? Math.round(+v) : NaN);

// ---------- passwords & tokens ----------
export function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  return salt.toString('hex') + ':' + crypto.scryptSync(pw, salt, 64).toString('hex');
}
export function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':');
  const h = crypto.scryptSync(pw, Buffer.from(salt, 'hex'), 64);
  return crypto.timingSafeEqual(h, Buffer.from(hash, 'hex'));
}
const b64 = (b) => Buffer.from(b).toString('base64url');
const mac = (data) => crypto.createHmac('sha256', config.secret).update(data).digest('base64url');
export function signToken(userId, ttlSec = 7 * 24 * 3600) {
  const body = b64(JSON.stringify({ sub: userId, exp: Math.floor(Date.now() / 1000) + ttlSec }));
  return `${body}.${mac(body)}`;
}
export function readToken(token) {
  const [body, sig] = String(token || '').split('.');
  if (!body || !sig) return null;
  const expected = mac(body);
  if (sig.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  const p = JSON.parse(Buffer.from(body, 'base64url').toString());
  return p.exp > Date.now() / 1000 ? p : null;
}
export const publicUser = (u) => u && ({
  id: u.id, name: u.name, phone: u.phone, role: u.role, district: u.district, language: u.language,
  verified: u.verified, fpo_id: u.fpo_id, fleet_partner: u.fleet_partner, id_type: u.id_type, id_last4: u.id_last4,
});

// ---------- middleware ----------
export const requireAuth = (...roles) => (ctx) => {
  const h = ctx.req.headers.authorization || '';
  const p = readToken(h.replace(/^Bearer /, ''));
  const user = p && get('SELECT * FROM users WHERE id = ?', p.sub);
  if (!user) throw new HttpError(401, 'Please log in');
  if (roles.length && !roles.includes(user.role)) throw new HttpError(403, 'Not allowed for your role');
  ctx.user = user;
};
export const requireVerified = (ctx) => {
  if (ctx.user.verified !== 1) throw new HttpError(403, 'Your ID verification is pending admin approval');
};

// ---------- router ----------
export class Router {
  routes = [];
  add(method, p, ...handlers) {
    const keys = [];
    const re = new RegExp('^' + p.replace(/:(\w+)/g, (_, k) => (keys.push(k), '([^/]+)')) + '/?$');
    this.routes.push({ method, re, keys, handlers });
    return this;
  }
  get(p, ...h) { return this.add('GET', p, ...h); }
  post(p, ...h) { return this.add('POST', p, ...h); }
  put(p, ...h) { return this.add('PUT', p, ...h); }
  delete(p, ...h) { return this.add('DELETE', p, ...h); }
  match(method, pathname) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = pathname.match(r.re);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => (params[k] = decodeURIComponent(m[i + 1])));
      return { handlers: r.handlers, params };
    }
    return { pathMatched };
  }
}

// ---------- dates & pricing ----------
export const today = () => new Date().toISOString().slice(0, 10);
const DAY = 86400000;
export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
export const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** Quote for renting equipment over [start, end] inclusive. */
export function quote(eq, start, end) {
  need(isDate(start) && isDate(end), 'Dates must be YYYY-MM-DD');
  need(start >= today(), 'Start date cannot be in the past');
  need(end >= start, 'End date must be on or after the start date');
  const days = daysBetween(start, end) + 1;
  need(days <= config.maxDays, `Maximum rental is ${config.maxDays} days`);
  const rent = days * eq.rent_per_day;
  return { order_type: 'rent', days, rent_total: rent, deposit: eq.deposit, platform_fee: config.platformFee,
           total_due: rent + eq.deposit + config.platformFee };
}

/** Quote for buying equipment outright. */
export function buyQuote(eq) {
  need(eq.mode !== 'rent' && eq.buy_price > 0, 'This machine is for rent only');
  return { order_type: 'buy', days: 0, buy_price: eq.buy_price, rent_total: eq.buy_price, deposit: 0,
           platform_fee: config.platformFee, total_due: eq.buy_price + config.platformFee };
}

/** Haversine distance in km. */
export function distanceKm(lat1, lng1, lat2, lng2) {
  const rad = (d) => (d * Math.PI) / 180;
  const a = Math.sin(rad(lat2 - lat1) / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(rad(lng2 - lng1) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(a));
}

export const DISTRICTS = ['Pune', 'Kolhapur', 'Buldhana', 'Akola', 'Nashik', 'Satara', 'Sangli', 'Solapur'];
export const CATEGORIES = ['Tractor', 'Harvester', 'Rotavator', 'Sprayer', 'Seed Drill', 'Thresher', 'Drone', 'Irrigation Pump'];
// Approximate district centres, used as default geofence centres
export const DISTRICT_GEO = {
  Pune: [18.52, 73.86], Kolhapur: [16.7, 74.24], Buldhana: [20.53, 76.18], Akola: [20.71, 77.0],
  Nashik: [20.0, 73.79], Satara: [17.69, 74.0], Sangli: [16.85, 74.56], Solapur: [17.66, 75.91],
};
