import crypto from 'node:crypto';
import {
  all, get, run, need, str, int, HttpError, requireAuth, requireVerified,
  quote, buyQuote, config, today, isDate, daysBetween,
} from '../lib/core.js';

const SELECT = `SELECT b.*, e.title AS equipment_title, e.emoji, e.district, e.owner_id, e.gps_enabled,
  e.mode AS equipment_mode, e.buy_price,
  f.name AS farmer_name, f.phone AS farmer_phone, o.name AS owner_name, o.phone AS owner_phone
  FROM bookings b JOIN equipment e ON e.id = b.equipment_id
  JOIN users f ON f.id = b.farmer_id JOIN users o ON o.id = e.owner_id`;

const overlaps = (equipmentId, start, end, excludeId = 0) => !!get(
  `SELECT 1 FROM bookings WHERE equipment_id = ? AND id != ? AND status IN ('confirmed','paid','in_use')
   AND start_date <= ? AND end_date >= ?`, equipmentId, excludeId, end, start);

function load(id) {
  const b = get(`${SELECT} WHERE b.id = ?`, +id);
  if (!b) throw new HttpError(404, 'Booking not found');
  return b;
}
function ownerOnly(b, user) {
  if (b.owner_id !== user.id) throw new HttpError(403, 'Only the equipment owner can do this');
}
function farmerOnly(b, user) {
  if (b.farmer_id !== user.id) throw new HttpError(403, 'Only the renting farmer can do this');
}
function expect(b, ...statuses) {
  if (!statuses.includes(b.status)) throw new HttpError(409, `Booking is "${b.status}", expected ${statuses.join(' or ')}`);
}

export default function (r) {
  // Price preview (public)
  r.get('/api/quote', ({ query }) => {
    const eq = get("SELECT * FROM equipment WHERE id = ? AND status = 'available'", +query.equipment_id);
    if (!eq) throw new HttpError(404, 'Equipment not found');
    if (query.type === 'buy') return buyQuote(eq);
    need(eq.mode !== 'buy', 'This machine is for sale only');
    return quote(eq, str(query.start, 10), str(query.end, 10));
  });

  r.post('/api/bookings', requireAuth('farmer'), requireVerified, ({ user, body }) => {
    const eq = get("SELECT * FROM equipment WHERE id = ? AND status = 'available'", +body.equipment_id);
    if (!eq) throw new HttpError(404, 'Equipment not found');
    const orderType = body.order_type === 'buy' ? 'buy' : 'rent';
    const fulfilment = body.fulfilment === 'delivery' ? 'delivery' : 'pickup';

    if (orderType === 'buy') {
      need(eq.mode !== 'rent' && eq.buy_price > 0, 'This machine is for rent only');
      need(eq.owner_id !== user.id, 'You cannot buy your own equipment');
      const startDate = body.start_date ? str(body.start_date, 10) : today();
      need(isDate(startDate), 'Dates must be YYYY-MM-DD');
      need(startDate >= today(), 'Preferred date cannot be in the past');
      const q = buyQuote(eq);
      const { id } = run(
        `INSERT INTO bookings (equipment_id,farmer_id,order_type,start_date,end_date,days,fulfilment,rent_total,deposit,platform_fee)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        eq.id, user.id, 'buy', startDate, startDate, 0, fulfilment, q.buy_price, 0, q.platform_fee);
      return { status: 201, data: load(id) };
    }

    need(eq.mode !== 'buy', 'This machine is for sale only – switch to Buy option');
    need(eq.owner_id !== user.id, 'You cannot rent your own equipment');
    const q = quote(eq, str(body.start_date, 10), str(body.end_date, 10));
    need(!overlaps(eq.id, body.start_date, body.end_date), 'Those dates are already booked');
    const { id } = run(
      `INSERT INTO bookings (equipment_id,farmer_id,order_type,start_date,end_date,days,fulfilment,rent_total,deposit,platform_fee)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      eq.id, user.id, 'rent', body.start_date, body.end_date, q.days, fulfilment, q.rent_total, q.deposit, q.platform_fee);
    return { status: 201, data: load(id) };
  });

  // My bookings (farmer: bookings I made; owner: bookings on my machines; admin: all)
  r.get('/api/bookings', requireAuth(), ({ user }) => {
    if (user.role === 'farmer') return all(`${SELECT} WHERE b.farmer_id = ? ORDER BY b.id DESC`, user.id);
    if (user.role === 'owner') return all(`${SELECT} WHERE e.owner_id = ? ORDER BY b.id DESC`, user.id);
    return all(`${SELECT} ORDER BY b.id DESC LIMIT 200`);
  });

  r.get('/api/bookings/:id', requireAuth(), ({ user, params }) => {
    const b = load(params.id);
    if (user.role !== 'admin' && b.farmer_id !== user.id && b.owner_id !== user.id) throw new HttpError(403, 'Not your booking');
    return b;
  });

  // Owner accepts / rejects
  r.post('/api/bookings/:id/confirm', requireAuth('owner'), ({ user, params }) => {
    const b = load(params.id); ownerOnly(b, user); expect(b, 'requested');
    if (b.order_type !== 'buy') {
      need(!overlaps(b.equipment_id, b.start_date, b.end_date, b.id), 'Dates were booked by someone else in the meantime');
    }
    run("UPDATE bookings SET status = 'confirmed' WHERE id = ?", b.id);
    return load(b.id);
  });
  r.post('/api/bookings/:id/reject', requireAuth('owner'), ({ user, params }) => {
    const b = load(params.id); ownerOnly(b, user); expect(b, 'requested', 'confirmed');
    run("UPDATE bookings SET status = 'rejected' WHERE id = ?", b.id);
    return load(b.id);
  });
  r.post('/api/bookings/:id/cancel', requireAuth('farmer'), ({ user, params }) => {
    const b = load(params.id); farmerOnly(b, user); expect(b, 'requested', 'confirmed');
    run("UPDATE bookings SET status = 'cancelled' WHERE id = ?", b.id);
    return load(b.id);
  });

  // Upfront collection: rent + deposit + platform fee before machinery is released.
  // NOTE: simulated. Replace with Razorpay/UPI order creation + webhook verification.
  r.post('/api/bookings/:id/pay', requireAuth('farmer'), ({ user, params }) => {
    const b = load(params.id); farmerOnly(b, user); expect(b, 'confirmed');
    run("UPDATE bookings SET status = 'paid', paid_at = datetime('now'), payment_ref = ? WHERE id = ?",
      'SIM-' + crypto.randomBytes(5).toString('hex').toUpperCase(), b.id);
    return load(b.id);
  });

  // Delivery / pickup with joint condition inspection (only after payment)
  r.post('/api/bookings/:id/handover', requireAuth('owner'), ({ user, params, body }) => {
    const b = load(params.id); ownerOnly(b, user); expect(b, 'paid');
    const notes = str(body.notes, 1000);
    need(notes.length >= 5, 'Record the machine condition at handover (min 5 characters)');
    run("UPDATE bookings SET status = 'in_use', handover_notes = ?, handed_over_at = datetime('now') WHERE id = ?", notes, b.id);
    return load(b.id);
  });

  // Return inspection + settlement of late fee / damage against the deposit (or final delivery completion for buy orders)
  r.post('/api/bookings/:id/return', requireAuth('owner'), ({ user, params, body }) => {
    const b = load(params.id); ownerOnly(b, user); expect(b, 'in_use');
    const returnedOn = body.returned_on ? str(body.returned_on, 10) : today();
    need(isDate(returnedOn), 'returned_on must be YYYY-MM-DD');
    if (b.order_type === 'buy') {
      run(`UPDATE bookings SET status = 'completed', returned_on = ?, return_notes = ?, late_days = 0, late_fee = 0,
           damage_charge = 0, deposit_refund = 0, extra_due = 0, owner_payout = ? WHERE id = ?`,
        returnedOn, str(body.notes, 1000), b.rent_total, b.id);
      return load(b.id);
    }
    const eq = get('SELECT rent_per_day FROM equipment WHERE id = ?', b.equipment_id);
    const lateDays = Math.max(0, daysBetween(b.end_date, returnedOn));
    const lateFee = Math.round(lateDays * eq.rent_per_day * config.lateMultiplier);
    const damage = Math.max(0, int(body.damage_charge || 0));
    need(Number.isFinite(damage), 'Invalid damage charge');
    const deductions = lateFee + damage;
    const fromDeposit = Math.min(b.deposit, deductions);
    run(`UPDATE bookings SET status = 'completed', returned_on = ?, return_notes = ?, late_days = ?, late_fee = ?,
         damage_charge = ?, deposit_refund = ?, extra_due = ?, owner_payout = ? WHERE id = ?`,
      returnedOn, str(body.notes, 1000), lateDays, lateFee, damage, b.deposit - fromDeposit,
      deductions - fromDeposit, b.rent_total + fromDeposit, b.id);
    return load(b.id);
  });

  r.post('/api/bookings/:id/review', requireAuth('farmer'), ({ user, params, body }) => {
    const b = load(params.id); farmerOnly(b, user); expect(b, 'completed');
    need(!b.rating, 'Already reviewed');
    const rating = int(body.rating);
    need(rating >= 1 && rating <= 5, 'Rating must be 1–5');
    run('UPDATE bookings SET rating = ?, review = ? WHERE id = ?', rating, str(body.review, 500), b.id);
    return load(b.id);
  });
}
