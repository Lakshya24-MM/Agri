import crypto from 'node:crypto';
import {
  all, get, run, need, bad, str, int, HttpError, requireAuth, requireVerified,
  DISTRICTS, CATEGORIES, DISTRICT_GEO, config,
} from '../lib/core.js';

const PUBLIC_COLS = `e.id, e.owner_id, e.title, e.category, e.tech_level, e.description, e.district, e.mode,
  e.rent_per_day, e.buy_price, e.deposit, e.emoji, e.serial_no, e.gps_enabled, e.status, e.created_at,
  u.name AS owner_name, u.fleet_partner AS owner_fleet_partner,
  (SELECT ROUND(AVG(b.rating),1) FROM bookings b WHERE b.equipment_id = e.id AND b.rating IS NOT NULL) AS avg_rating,
  (SELECT COUNT(*) FROM bookings b WHERE b.equipment_id = e.id AND b.status = 'completed') AS completed_rentals`;

function parseListing(body, existing = {}) {
  const e = {
    title: str(body.title ?? existing.title, 100),
    category: body.category ?? existing.category,
    tech_level: body.tech_level ?? existing.tech_level,
    description: str(body.description ?? existing.description ?? '', 1000),
    district: body.district ?? existing.district,
    mode: body.mode ?? existing.mode ?? 'rent',
    rent_per_day: int(body.rent_per_day ?? existing.rent_per_day ?? 0),
    buy_price: body.buy_price === '' || body.buy_price == null ? (existing.buy_price ?? null) : int(body.buy_price),
    deposit: int(body.deposit ?? existing.deposit ?? 0),
    emoji: str(body.emoji ?? existing.emoji ?? '🚜', 8) || '🚜',
    serial_no: str(body.serial_no ?? existing.serial_no ?? '', 60),
    gps_enabled: body.gps_enabled == null ? existing.gps_enabled ?? 0 : body.gps_enabled ? 1 : 0,
    geo_radius_km: Number(body.geo_radius_km ?? existing.geo_radius_km ?? 50),
  };
  need(e.title.length >= 3, 'Title is required');
  need(CATEGORIES.includes(e.category), 'Invalid category');
  need(['basic', 'advanced'].includes(e.tech_level), 'Tech level must be basic or advanced');
  need(DISTRICTS.includes(e.district), 'Invalid district');
  need(['rent', 'buy', 'both'].includes(e.mode), 'Mode must be rent, buy or both');
  if (e.mode !== 'buy') need(e.rent_per_day > 0, 'Daily rent must be greater than 0');
  if (e.mode !== 'rent') need(e.buy_price > 0, 'Buy price must be greater than 0');
  need(e.deposit >= 0, 'Deposit cannot be negative');
  need(e.geo_radius_km > 0 && e.geo_radius_km <= 500, 'Geofence radius must be 1–500 km');
  return e;
}

export default function (r) {
  // Public search
  r.get('/api/equipment', ({ query }) => {
    const where = ["e.status = 'available'", "u.verified = 1"], args = [];
    if (query.district) { where.push('e.district = ?'); args.push(query.district); }
    if (query.category) { where.push('e.category = ?'); args.push(query.category); }
    if (query.tech) { where.push('e.tech_level = ?'); args.push(query.tech); }
    if (query.mode === 'rent') where.push("e.mode IN ('rent','both')");
    if (query.mode === 'buy') where.push("e.mode IN ('buy','both')");
    if (query.max_price) {
      where.push(query.mode === 'buy' ? 'e.buy_price <= ?' : 'e.rent_per_day <= ?');
      args.push(+query.max_price);
    }
    if (query.q) { where.push('(e.title LIKE ? OR e.description LIKE ?)'); args.push(`%${query.q}%`, `%${query.q}%`); }
    const priceExpr = query.mode === 'buy' ? 'e.buy_price' : "CASE WHEN e.mode = 'buy' THEN e.buy_price ELSE e.rent_per_day END";
    const order = { price_asc: `${priceExpr} ASC`, price_desc: `${priceExpr} DESC`,
                    rating: 'avg_rating DESC', newest: 'e.id DESC' }[query.sort] || 'e.id DESC';
    return all(`SELECT ${PUBLIC_COLS} FROM equipment e JOIN users u ON u.id = e.owner_id
                WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT 100`, ...args);
  });

  r.get('/api/equipment/compare', ({ query }) => {
    const ids = String(query.ids || '').split(',').map(Number).filter(Boolean).slice(0, 3);
    need(ids.length >= 2, 'Pick at least two machines to compare');
    return all(`SELECT ${PUBLIC_COLS} FROM equipment e JOIN users u ON u.id = e.owner_id
                WHERE e.id IN (${ids.map(() => '?').join(',')})`, ...ids);
  });

  r.get('/api/equipment/mine', requireAuth('owner'), ({ user }) =>
    all('SELECT * FROM equipment WHERE owner_id = ? ORDER BY id DESC', user.id));

  r.get('/api/equipment/:id', ({ params }) => {
    const eq = get(`SELECT ${PUBLIC_COLS} FROM equipment e JOIN users u ON u.id = e.owner_id WHERE e.id = ?`, +params.id);
    if (!eq) throw new HttpError(404, 'Equipment not found');
    eq.reviews = all(`SELECT b.rating, b.review, u.name AS farmer_name, b.created_at FROM bookings b
                      JOIN users u ON u.id = b.farmer_id
                      WHERE b.equipment_id = ? AND b.rating IS NOT NULL ORDER BY b.id DESC LIMIT 10`, eq.id);
    // Booked ranges so the UI can show unavailable dates
    eq.booked = all(`SELECT start_date, end_date FROM bookings
                     WHERE equipment_id = ? AND status IN ('confirmed','paid','in_use') ORDER BY start_date`, eq.id);
    return eq;
  });

  r.post('/api/equipment', requireAuth('owner'), requireVerified, ({ user, body }) => {
    const e = parseListing(body);
    const [lat, lng] = DISTRICT_GEO[e.district];
    const deviceKey = e.gps_enabled ? crypto.randomBytes(16).toString('hex') : null;
    const { id } = run(
      `INSERT INTO equipment (owner_id,title,category,tech_level,description,district,mode,rent_per_day,buy_price,
         deposit,emoji,serial_no,gps_enabled,device_key,geo_lat,geo_lng,geo_radius_km)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      user.id, e.title, e.category, e.tech_level, e.description, e.district, e.mode, e.rent_per_day, e.buy_price,
      e.deposit, e.emoji, e.serial_no, e.gps_enabled, deviceKey, lat, lng, e.geo_radius_km);
    return { status: 201, data: get('SELECT * FROM equipment WHERE id = ?', id) };
  });

  r.put('/api/equipment/:id', requireAuth('owner'), ({ user, params, body }) => {
    const ex = get('SELECT * FROM equipment WHERE id = ? AND owner_id = ?', +params.id, user.id);
    if (!ex) throw new HttpError(404, 'Equipment not found');
    const e = parseListing(body, ex);
    const status = ['available', 'maintenance', 'hidden'].includes(body.status) ? body.status : ex.status;
    const key = e.gps_enabled && !ex.device_key ? crypto.randomBytes(16).toString('hex') : ex.device_key;
    run(`UPDATE equipment SET title=?,category=?,tech_level=?,description=?,district=?,mode=?,rent_per_day=?,
         buy_price=?,deposit=?,emoji=?,serial_no=?,gps_enabled=?,device_key=?,geo_radius_km=?,status=? WHERE id=?`,
      e.title, e.category, e.tech_level, e.description, e.district, e.mode, e.rent_per_day, e.buy_price, e.deposit,
      e.emoji, e.serial_no, e.gps_enabled, key, e.geo_radius_km, status, ex.id);
    return get('SELECT * FROM equipment WHERE id = ?', ex.id);
  });

  r.delete('/api/equipment/:id', requireAuth('owner'), ({ user, params }) => {
    const open = get(`SELECT 1 FROM bookings WHERE equipment_id = ? AND status IN ('requested','confirmed','paid','in_use')`, +params.id);
    need(!open, 'Cannot remove equipment with open bookings');
    const res = run("UPDATE equipment SET status = 'hidden' WHERE id = ? AND owner_id = ?", +params.id, user.id);
    if (!res.changes) throw new HttpError(404, 'Equipment not found');
    return { ok: true };
  });
}
