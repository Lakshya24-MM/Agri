import { createApp } from './app.js';
import { config, get, run, hashPassword } from './lib/core.js';

// Make sure an admin account exists (change ADMIN_* env vars before deploying)
if (!get("SELECT 1 FROM users WHERE role = 'admin'")) {
  run(`INSERT INTO users (name, phone, password_hash, role, verified, district) VALUES (?,?,?,?,1,?)`,
    'Platform Admin', config.adminPhone, hashPassword(config.adminPassword), 'admin', 'Pune');
  console.log(`Created admin account: ${config.adminPhone}`);
}

createApp().listen(config.port, () =>
  console.log(`AgriEquip Hub running → http://localhost:${config.port}`));
