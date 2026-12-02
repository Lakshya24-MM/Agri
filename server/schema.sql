PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS fpos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  district TEXT NOT NULL,
  declared_members INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('farmer','owner','admin')),
  district TEXT,
  language TEXT NOT NULL DEFAULT 'en',
  id_type TEXT CHECK (id_type IN ('aadhaar','voter')),
  id_last4 TEXT,                        -- never store the full government ID
  verified INTEGER NOT NULL DEFAULT 0,  -- 0 pending, 1 verified, 2 rejected
  fpo_id INTEGER REFERENCES fpos(id),
  fleet_partner INTEGER NOT NULL DEFAULT 0,
  guaranteed_payout INTEGER NOT NULL DEFAULT 0,
  fleet_until TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER NOT NULL REFERENCES users(id),
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  tech_level TEXT NOT NULL CHECK (tech_level IN ('basic','advanced')),
  description TEXT,
  district TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'rent' CHECK (mode IN ('rent','buy','both')),
  rent_per_day INTEGER NOT NULL DEFAULT 0,
  buy_price INTEGER,
  deposit INTEGER NOT NULL DEFAULT 0,
  emoji TEXT DEFAULT '🚜',
  serial_no TEXT,                       -- engraved permanent ID
  gps_enabled INTEGER NOT NULL DEFAULT 0,
  device_key TEXT,                      -- secret the GPS tracker uses to post pings
  geo_lat REAL, geo_lng REAL, geo_radius_km REAL DEFAULT 50,
  status TEXT NOT NULL DEFAULT 'available' CHECK (status IN ('available','maintenance','hidden')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_equipment_search ON equipment(district, category, status);

CREATE TABLE IF NOT EXISTS bookings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  farmer_id INTEGER NOT NULL REFERENCES users(id),
  order_type TEXT NOT NULL DEFAULT 'rent' CHECK (order_type IN ('rent','buy')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days INTEGER NOT NULL,
  fulfilment TEXT NOT NULL DEFAULT 'pickup' CHECK (fulfilment IN ('pickup','delivery')),
  rent_total INTEGER NOT NULL,
  deposit INTEGER NOT NULL,
  platform_fee INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested','confirmed','paid','in_use','completed','rejected','cancelled')),
  payment_ref TEXT, paid_at TEXT,
  handover_notes TEXT, handed_over_at TEXT,
  return_notes TEXT, returned_on TEXT,
  late_days INTEGER DEFAULT 0, late_fee INTEGER DEFAULT 0, damage_charge INTEGER DEFAULT 0,
  deposit_refund INTEGER, extra_due INTEGER DEFAULT 0, owner_payout INTEGER,
  rating INTEGER, review TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_bookings_equipment ON bookings(equipment_id, status);

CREATE TABLE IF NOT EXISTS tracking_pings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  lat REAL NOT NULL, lng REAL NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  equipment_id INTEGER NOT NULL REFERENCES equipment(id),
  booking_id INTEGER REFERENCES bookings(id),
  kind TEXT NOT NULL,
  message TEXT NOT NULL,
  resolved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
