import {
  all, get, run, need, str, int, HttpError, requireAuth, distanceKm, config, today, DISTRICTS, publicUser,
} from '../lib/core.js';

export default function (r) {
  // ---------- GPS & telematics ----------
  // A tracker posts pings with the per-machine secret in the x-device-key header.
  r.post('/api/tracking/:id/ping', ({ req, params, body }) => {
    const eq = get('SELECT * FROM equipment WHERE id = ? AND gps_enabled = 1', +params.id);
    if (!eq || !eq.device_key || req.headers['x-device-key'] !== eq.device_key)
      throw new HttpError(401, 'Invalid device key');
    const lat = Number(body.lat), lng = Number(body.lng);
    need(Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && Number.isFinite(lat + lng), 'Invalid coordinates');
    run('INSERT INTO tracking_pings (equipment_id, lat, lng) VALUES (?,?,?)', eq.id, lat, lng);
    const km = distanceKm(eq.geo_lat, eq.geo_lng, lat, lng);
    let alert = null;
    if (km > eq.geo_radius_km) {
      const booking = get("SELECT id FROM bookings WHERE equipment_id = ? AND status = 'in_use'", eq.id);
      // Avoid flooding: one open geofence alert per machine at a time
      if (!get("SELECT 1 FROM alerts WHERE equipment_id = ? AND kind = 'geofence' AND resolved = 0", eq.id)) {
        const message = `${eq.title} is ${km.toFixed(1)} km from its base (limit ${eq.geo_radius_km} km)`;
        const { id } = run("INSERT INTO alerts (equipment_id, booking_id, kind, message) VALUES (?,?,?,?)",
          eq.id, booking?.id ?? null, 'geofence', message);
        alert = { id, message };
      }
    }
    return { ok: true, distance_km: +km.toFixed(2), outside_geofence: km > eq.geo_radius_km, alert };
  });

  // Owner, admin, or the farmer currently renting the machine can see the location
  r.get('/api/tracking/:id', requireAuth(), ({ user, params }) => {
    const eq = get('SELECT * FROM equipment WHERE id = ?', +params.id);
    if (!eq) throw new HttpError(404, 'Equipment not found');
    const renting = get("SELECT 1 FROM bookings WHERE equipment_id = ? AND farmer_id = ? AND status = 'in_use'", eq.id, user.id);
    if (user.role !== 'admin' && eq.owner_id !== user.id && !renting) throw new HttpError(403, 'Not allowed');
    return {
      equipment: { id: eq.id, title: eq.title, gps_enabled: eq.gps_enabled, base: [eq.geo_lat, eq.geo_lng], radius_km: eq.geo_radius_km },
      device_key: eq.owner_id === user.id ? eq.device_key : undefined,
      pings: all('SELECT lat, lng, created_at FROM tracking_pings WHERE equipment_id = ? ORDER BY id DESC LIMIT 50', eq.id),
    };
  });

  // ---------- Admin ----------
  const admin = requireAuth('admin');

  r.get('/api/admin/stats', admin, () => {
    const fee = config.platformFee, vc = config.variableCost;
    const txn = get("SELECT COUNT(*) n, COALESCE(SUM(rent_total),0) gmv FROM bookings WHERE status IN ('paid','in_use','completed')");
    const rentTxn = get("SELECT COUNT(*) n, COALESCE(SUM(rent_total),0) gmv FROM bookings WHERE order_type = 'rent' AND status IN ('paid','in_use','completed')");
    const buyTxn = get("SELECT COUNT(*) n, COALESCE(SUM(rent_total),0) gmv FROM bookings WHERE order_type = 'buy' AND status IN ('paid','in_use','completed')");
    const revenue = txn.n * fee, cost = txn.n * vc;
    const byStatus = Object.fromEntries(all('SELECT status, COUNT(*) n FROM bookings GROUP BY status').map((x) => [x.status, x.n]));
    const owners = get("SELECT COUNT(*) n FROM users WHERE role='owner' AND verified=1").n;
    const fleet = all(`SELECT district, COUNT(*) n, COALESCE(SUM(guaranteed_payout),0) payout
                       FROM users WHERE fleet_partner = 1 GROUP BY district`);
    return {
      users: Object.fromEntries(all('SELECT role, COUNT(*) n FROM users GROUP BY role').map((x) => [x.role, x.n])),
      pending_verification: get(`SELECT COUNT(*) n FROM users WHERE verified = 0 AND role != 'admin'`).n,
      equipment: get("SELECT COUNT(*) n FROM equipment WHERE status = 'available'").n,
      bookings: byStatus,
      transactions: txn.n, gmv: txn.gmv,
      rent_transactions: rentTxn.n, rent_gmv: rentTxn.gmv,
      buy_transactions: buyTxn.n, buy_gmv: buyTxn.gmv,
      platform_revenue: revenue, variable_cost: cost, contribution: revenue - cost,
      contribution_margin_pct: revenue ? Math.round(((revenue - cost) / revenue) * 100) : Math.round(((fee - vc) / fee) * 100),
      unit: { price: fee, variable_cost: vc, contribution: fee - vc },
      milestone: { target_owners: 10, verified_owners: owners },
      fleet_partners: { target_per_district: 20, by_district: fleet },
      open_alerts: get('SELECT COUNT(*) n FROM alerts WHERE resolved = 0').n,
    };
  });

  r.get('/api/admin/users', admin, ({ query }) => {
    const where = [], args = [];
    if (query.verified !== undefined && query.verified !== '') { where.push('u.verified = ?'); args.push(+query.verified); }
    if (query.role) { where.push('u.role = ?'); args.push(query.role); }
    return all(`SELECT u.id,u.name,u.phone,u.role,u.district,u.id_type,u.id_last4,u.verified,u.fleet_partner,
                u.guaranteed_payout,u.fleet_until,u.created_at,f.name AS fpo_name FROM users u LEFT JOIN fpos f ON f.id = u.fpo_id
                ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY u.id DESC LIMIT 200`, ...args);
  });

  r.post('/api/admin/users/:id/verify', admin, ({ params, body }) => {
    const res = run(`UPDATE users SET verified = ? WHERE id = ? AND role != 'admin'`, body.approve ? 1 : 2, +params.id);
    if (!res.changes) throw new HttpError(404, 'User not found');
    return { ok: true };
  });

  // Cold-start: guaranteed minimum monthly payout for exclusive inventory access during first 90 days
  r.post('/api/admin/fleet-partners', admin, ({ body }) => {
    const u = get("SELECT * FROM users WHERE id = ? AND role = 'owner'", +body.user_id);
    need(u, 'Owner not found');
    const payout = int(body.monthly_payout);
    need(payout > 0, 'Enter a monthly payout amount');
    const until = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
    run('UPDATE users SET fleet_partner = 1, guaranteed_payout = ?, fleet_until = ? WHERE id = ?', payout, until, u.id);
    return { ok: true, fleet_until: until };
  });
  r.delete('/api/admin/fleet-partners/:id', admin, ({ params }) => {
    run('UPDATE users SET fleet_partner = 0, guaranteed_payout = 0, fleet_until = NULL WHERE id = ?', +params.id);
    return { ok: true };
  });

  r.get('/api/admin/alerts', admin, () => all(`SELECT a.*, e.title AS equipment_title FROM alerts a
    JOIN equipment e ON e.id = a.equipment_id ORDER BY a.resolved, a.id DESC LIMIT 100`));
  r.post('/api/admin/alerts/:id/resolve', admin, ({ params }) => {
    run('UPDATE alerts SET resolved = 1 WHERE id = ?', +params.id);
    return { ok: true };
  });
}
