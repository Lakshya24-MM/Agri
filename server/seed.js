// Demo data: node server/seed.js   (safe to run repeatedly)
import { get, run, hashPassword, config, DISTRICT_GEO } from './lib/core.js';
import crypto from 'node:crypto';

const user = (name, phone, role, district, extra = {}) => {
  const ex = get('SELECT id FROM users WHERE phone = ?', phone);
  if (ex) return ex.id;
  return run(`INSERT INTO users (name,phone,password_hash,role,district,language,id_type,id_last4,verified,fpo_id,fleet_partner,guaranteed_payout)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`, name, phone, hashPassword(extra.pw || 'demo123'), role, district,
    extra.lang || 'mr', 'aadhaar', '4821', extra.verified ?? 1, extra.fpo ?? null, extra.fleet ?? 0, extra.payout ?? 0).id;
};

if (!get("SELECT 1 FROM users WHERE role = 'admin'"))
  run(`INSERT INTO users (name,phone,password_hash,role,verified,district) VALUES (?,?,?,?,1,?)`,
    'Platform Admin', config.adminPhone, hashPassword(config.adminPassword), 'admin', 'Pune');

let fpo = get("SELECT id FROM fpos WHERE name = 'Shegaon Krushi FPO'")?.id;
if (!fpo) {
  fpo = run("INSERT INTO fpos (name,district,declared_members) VALUES ('Shegaon Krushi FPO','Buldhana',520)").id;
  run("INSERT INTO fpos (name,district,declared_members) VALUES ('Kolhapur Shetkari Producer Co.','Kolhapur',610)");
  run("INSERT INTO fpos (name,district,declared_members) VALUES ('Akola Agro FPO','Akola',480)");
}

const o1 = user('Suresh Patil (Contractor)', '9000000001', 'owner', 'Buldhana', { fleet: 1, payout: 25000 });
const o2 = user('Mahesh Jadhav', '9000000002', 'owner', 'Kolhapur');
const o3 = user('Green Fields Agro Dealers', '9000000003', 'owner', 'Pune');
user('Ramesh Lahode', '9000000010', 'farmer', 'Buldhana', { fpo });     // the "Ramesh" persona: 3-acre farmer
user('Sunita Pawar (pending ID)', '9000000011', 'farmer', 'Kolhapur', { verified: 0 });

if (!get('SELECT 1 FROM equipment')) {
  const items = [
    [o1, 'Mahindra 575 DI Tractor', 'Tractor', 'basic', 'Buldhana', 'both', 1800, 650000, 5000, '🚜', 0, 'Reliable 45 HP tractor, ploughing and haulage.'],
    [o1, 'John Deere Combine Harvester', 'Harvester', 'advanced', 'Buldhana', 'rent', 6500, null, 20000, '🌾', 1, 'High-efficiency harvester for soybean, wheat and gram. Operator included.'],
    [o1, 'Rotavator 7 ft', 'Rotavator', 'basic', 'Buldhana', 'both', 700, 95000, 2000, '⚙️', 0, 'Heavy-duty seed-bed preparation after ploughing.'],
    [o2, 'Precision Seed Drill (9 row)', 'Seed Drill', 'advanced', 'Kolhapur', 'rent', 1200, null, 4000, '🌱', 1, 'Uniform seed spacing, saves seed and improves germination.'],
    [o2, 'Kubota Tractor 50 HP', 'Tractor', 'advanced', 'Kolhapur', 'both', 2200, 780000, 6000, '🚜', 1, 'Fuel-efficient modern tractor with GPS tracking.'],
    [o3, 'Agri Spraying Drone 10 L', 'Drone', 'advanced', 'Pune', 'both', 900, 450000, 5000, '🛸', 1, 'Pesticide/fertiliser spraying – covers 1 acre in about 8 minutes.'],
    [o3, 'Multi-crop Thresher', 'Thresher', 'basic', 'Pune', 'rent', 1000, null, 2500, '🌾', 0, 'Threshing for wheat, soybean and maize.'],
    [o3, 'Diesel Irrigation Pump 5 HP', 'Irrigation Pump', 'basic', 'Pune', 'both', 300, 28000, 1000, '💧', 0, 'Portable pump for drip and flood irrigation.'],
    [o3, 'Solar Battery Sprayer 16 L', 'Sprayer', 'basic', 'Pune', 'buy', 0, 5800, 0, '🧴', 0, 'Brand new dual-mode solar & manual sprayer with brass nozzles and 12V battery.'],
    [o2, 'VST Shakti Power Tiller 13 HP', 'Tractor', 'basic', 'Kolhapur', 'both', 1100, 185000, 3000, '🚜', 0, 'Compact tiller ideal for sugarcane inter-cultivation and orchard rows.'],
  ];
  items.forEach(([owner, title, cat, tech, dist, mode, rent, buy, dep, emoji, gps, desc], i) => {
    const [lat, lng] = DISTRICT_GEO[dist];
    run(`INSERT INTO equipment (owner_id,title,category,tech_level,description,district,mode,rent_per_day,buy_price,deposit,emoji,
         serial_no,gps_enabled,device_key,geo_lat,geo_lng,geo_radius_km) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      owner, title, cat, tech, desc, dist, mode, rent, buy, dep, emoji, `AEH-${1000 + i}`, gps,
      gps ? crypto.randomBytes(16).toString('hex') : null, lat, lng, 50);
  });
}
console.log(`Seeded. Logins (password "demo123" unless noted):
  Admin   ${config.adminPhone} / ${config.adminPassword}
  Farmer  9000000010 (verified)   9000000011 (pending verification)
  Owners  9000000001, 9000000002, 9000000003`);
