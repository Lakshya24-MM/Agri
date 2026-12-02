import {
  all, get, run, need, str, HttpError, hashPassword, checkPassword, signToken, publicUser,
  requireAuth, DISTRICTS, CATEGORIES,
} from '../lib/core.js';

// Simple in-memory login throttle: 10 attempts / 15 min per phone+ip
const attempts = new Map();
function throttle(key) {
  const now = Date.now();
  const list = (attempts.get(key) || []).filter((t) => now - t < 15 * 60 * 1000);
  if (list.length >= 10) throw new HttpError(429, 'Too many attempts. Try again in a few minutes.');
  list.push(now);
  attempts.set(key, list);
}

export default function (r) {
  r.get('/api/meta', () => ({
    districts: DISTRICTS, categories: CATEGORIES,
    fpos: all('SELECT id, name, district FROM fpos ORDER BY name'),
  }));

  r.post('/api/auth/register', ({ body }) => {
    const name = str(body.name, 80), phone = str(body.phone, 15).replace(/\s/g, '');
    const password = str(body.password, 100), role = body.role;
    need(name.length >= 2, 'Name is required');
    need(/^[6-9]\d{9}$/.test(phone), 'Enter a valid 10-digit Indian mobile number');
    need(password.length >= 6, 'Password must be at least 6 characters');
    need(['farmer', 'owner'].includes(role), 'Role must be farmer or owner');
    need(DISTRICTS.includes(body.district), 'Choose a district');
    need(['aadhaar', 'voter'].includes(body.id_type), 'Choose an ID type (Aadhaar / Voter ID)');
    need(/^\d{4}$/.test(str(body.id_last4, 4)), 'Enter the last 4 digits of your ID');
    need(!get('SELECT 1 FROM users WHERE phone = ?', phone), 'This phone number is already registered');
    const fpo = body.fpo_id ? get('SELECT id FROM fpos WHERE id = ?', +body.fpo_id) : null;
    const { id } = run(
      `INSERT INTO users (name, phone, password_hash, role, district, language, id_type, id_last4, fpo_id)
       VALUES (?,?,?,?,?,?,?,?,?)`,
      name, phone, hashPassword(password), role, body.district,
      ['en', 'hi', 'mr'].includes(body.language) ? body.language : 'en',
      body.id_type, str(body.id_last4, 4), fpo?.id ?? null);
    const user = get('SELECT * FROM users WHERE id = ?', id);
    return { token: signToken(id), user: publicUser(user) };
  });

  r.post('/api/auth/login', ({ req, body }) => {
    const phone = str(body.phone, 15);
    throttle(`${phone}|${req.socket.remoteAddress}`);
    const user = get('SELECT * FROM users WHERE phone = ?', phone);
    if (!user || !checkPassword(str(body.password, 100), user.password_hash))
      throw new HttpError(401, 'Wrong phone number or password');
    return { token: signToken(user.id), user: publicUser(user) };
  });

  r.get('/api/auth/me', requireAuth(), ({ user }) => ({ user: publicUser(user) }));

  r.put('/api/auth/language', requireAuth(), ({ user, body }) => {
    need(['en', 'hi', 'mr'].includes(body.language), 'Unsupported language');
    run('UPDATE users SET language = ? WHERE id = ?', body.language, user.id);
    return { ok: true };
  });

  // FPO (Farmer Producer Organisation) channel – B2B2C demand aggregation
  r.get('/api/fpos', () => all(`
    SELECT f.*, (SELECT COUNT(*) FROM users u WHERE u.fpo_id = f.id) AS registered_members
    FROM fpos f ORDER BY f.name`));

  r.post('/api/fpos/:id/join', requireAuth('farmer'), ({ user, params }) => {
    need(get('SELECT 1 FROM fpos WHERE id = ?', +params.id), 'FPO not found');
    run('UPDATE users SET fpo_id = ? WHERE id = ?', +params.id, user.id);
    return { ok: true };
  });
}
