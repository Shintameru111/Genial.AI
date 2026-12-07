import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import bcrypt from "bcryptjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");
const DATA_DIR = path.join(ROOT_DIR, "data");
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, "genial.db");

export interface Salon {
  id: number;
  slug: string;
  name: string;
  ownerUserId: number | null;
  inviteToken: string;
  createdAt: string;
}

export interface User {
  id: number;
  salonId: number;
  name: string;
  email: string;
  passwordHash: string;
  role: "customer" | "admin";
  createdAt: string;
}

export interface Service {
  id: number;
  salonId: number;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  capacity: number;
  active: boolean;
}

export interface Booking {
  id: number;
  salonId: number;
  customerName: string;
  phone: string;
  userId: number | null;
  startAt: string;
  endAt: string;
  startsAt: string;
  endsAt: string;
  durationMinutes: number;
  totalPrice: number;
  status: "confirmed" | "cancelled";
  notes: string;
  googleEventId: string | null;
  createdAt: string;
}

export interface BookingServiceItem {
  id: number;
  bookingId: number;
  serviceId: number | null;
  startAt: string;
  endAt: string;
  price: number;
  durationMinutes: number;
  serviceName: string;
}

export interface BookingHistoryItem {
  id: number;
  bookingId: number;
  action: string;
  details: string;
  createdAt: string;
  actorId: number | null;
  event: string;
}

export interface InventoryItem {
  id: number;
  salonId: number;
  name: string;
  sku: string;
  quantity: number;
  unit: string;
  minQuantity: number;
  updatedAt: string;
}

const DEFAULT_SERVICES: Array<[string, number, number, number]> = [
  ["Haircut", 50000, 30, 3],
  ["Haircut & Styling", 100000, 60, 2],
  ["Hair Coloring", 150000, 120, 2],
  ["Hair Highlights", 200000, 180, 1],
  ["Hair Wash", 30000, 20, 3],
  ["Hair Treatment", 100000, 60, 2],
  ["Manicure and Pedicure", 175000, 90, 2],
  ["Facial Treatment", 200000, 60, 2],
  ["Makeup Application", 250000, 60, 2],
  ["Bridal Makeup", 500000, 120, 1],
  ["Eyebrow Threading", 40000, 15, 2],
  ["Eyelash Extensions", 300000, 120, 1],
  ["Waxing", 80000, 30, 2],
  ["Skincare Consultation", 150000, 30, 2],
  ["Massage Therapy", 200000, 60, 2],
  ["bridal package", 1500000, 240, 1],
  ["spa package", 1000000, 120, 1],
  ["hair spa", 250000, 90, 2],
  ["nail art", 100000, 60, 2],
  ["bridal hair styling", 300000, 90, 1],
  ["bridal makeup trial", 200000, 90, 1],
  ["bridal hair trial", 150000, 90, 1],
  ["bridal package with makeup and hair", 2000000, 300, 1],
];

const STARTER_SERVICES_NEW_SALON: Array<[string, number, number, number]> = [
  ["Haircut", 50000, 30, 2],
  ["Hair Wash", 30000, 20, 2],
  ["Haircut & Styling", 100000, 60, 2],
  ["Hair Treatment", 120000, 60, 2],
  ["Facial Treatment", 180000, 60, 2],
];

const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA foreign_keys = ON;");
db.exec("PRAGMA busy_timeout = 15000;");

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function formatIsoSeconds(d: Date = new Date()): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatIsoMinutes(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatDateOnly(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function formatHHMM(d: Date): string {
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatDisplayDateTime(d: Date): string {
  return `${pad2(d.getDate())}-${pad2(d.getMonth() + 1)}-${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function getSalonTimezone(salonId = 1): string {
  return getSetting("timezone", "Asia/Jakarta", salonId) || "Asia/Jakarta";
}

export function getSalonNowParts(
  dOrSalonId: Date | number = new Date(),
  maybeDate?: Date
): {
  date: string;
  time: string;
  isoMinutes: string;
  isoSeconds: string;
} {
  const salonId = typeof dOrSalonId === "number" ? dOrSalonId : 1;
  const d = typeof dOrSalonId === "number" ? maybeDate ?? new Date() : dOrSalonId;
  const tz = getSalonTimezone(salonId);
  try {
    const fmt = new Intl.DateTimeFormat("en-CA", {
      timeZone: tz,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = Object.fromEntries(
      fmt.formatToParts(d).map((p) => [p.type, p.value])
    );
    const hour = parts.hour === "24" ? "00" : parts.hour;
    const date = `${parts.year}-${parts.month}-${parts.day}`;
    const time = `${hour}:${parts.minute}`;
    return {
      date,
      time,
      isoMinutes: `${date}T${time}`,
      isoSeconds: `${date}T${time}:${parts.second}`,
    };
  } catch {
    const date = formatDateOnly(d);
    const time = formatHHMM(d);
    return {
      date,
      time,
      isoMinutes: `${date}T${time}`,
      isoSeconds: formatIsoSeconds(d),
    };
  }
}

export function parseWallClockDateTime(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(
    iso.trim()
  );
  if (!m) return null;
  const [, y, mo, da, h, mi, s] = m;
  const d = new Date(
    Number(y),
    Number(mo) - 1,
    Number(da),
    Number(h),
    Number(mi),
    Number(s ?? "0"),
    0
  );
  if (
    d.getFullYear() !== Number(y) ||
    d.getMonth() !== Number(mo) - 1 ||
    d.getDate() !== Number(da) ||
    d.getHours() !== Number(h) ||
    d.getMinutes() !== Number(mi)
  ) {
    return null;
  }
  return d;
}

export function nowIso(salonId = 1): string {
  return getSalonNowParts(salonId).isoSeconds;
}

export function rupiah(n: number): string {
  return "Rp" + Math.round(n).toLocaleString("en-US").replace(/,/g, ".");
}

function addColumnIfMissing(
  table: string,
  column: string,
  definition: string
): void {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}

function defaultSettingsMap(salonName: string): Record<string, string> {
  return {
    salon_name: salonName,
    salon_capacity: "3",
    opening_hour: "9",
    closing_hour: "21",
    timezone: "Asia/Jakarta",
    google_calendar_id: "primary",
    opening_time: "09:00",
    closing_time: "21:00",
    open_days: "0,1,2,3,4,5,6",
    max_concurrent: "3",
    min_duration: "15",
    max_duration: "480",
    duration_step: "15",
    allow_custom_duration: "1",
  };
}

function seedSalonSettings(salonId: number, salonName: string): void {
  const insertSalonSetting = db.prepare(
    "INSERT OR IGNORE INTO salon_settings(salon_id, key, value) VALUES(?, ?, ?)"
  );
  for (const [key, value] of Object.entries(defaultSettingsMap(salonName))) {
    insertSalonSetting.run(salonId, key, value);
  }
}

export function initDb(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings(
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS salons(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      owner_user_id INTEGER,
      invite_token TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS salon_settings(
      salon_id INTEGER NOT NULL,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      PRIMARY KEY(salon_id, key)
    );
    CREATE TABLE IF NOT EXISTS services(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      price INTEGER NOT NULL,
      duration_minutes INTEGER NOT NULL,
      capacity INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      description TEXT NOT NULL DEFAULT '',
      UNIQUE(salon_id, name)
    );
    CREATE TABLE IF NOT EXISTS bookings(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon_id INTEGER NOT NULL DEFAULT 1,
      customer_name TEXT NOT NULL DEFAULT '',
      phone TEXT DEFAULT '',
      start_at TEXT,
      end_at TEXT,
      total_price INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'confirmed',
      notes TEXT DEFAULT '',
      google_event_id TEXT,
      created_at TEXT NOT NULL,
      user_id INTEGER,
      starts_at TEXT,
      ends_at TEXT,
      duration_minutes INTEGER
    );
    CREATE TABLE IF NOT EXISTS booking_services(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      service_id INTEGER REFERENCES services(id) ON DELETE SET NULL,
      start_at TEXT,
      end_at TEXT,
      price INTEGER NOT NULL,
      duration_minutes INTEGER NOT NULL,
      service_name TEXT NOT NULL DEFAULT ''
    );
    CREATE TABLE IF NOT EXISTS payments(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      amount INTEGER NOT NULL,
      method TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid',
      paid_at TEXT
    );
    CREATE TABLE IF NOT EXISTS booking_history(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      booking_id INTEGER NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
      action TEXT NOT NULL DEFAULT '',
      details TEXT,
      created_at TEXT NOT NULL,
      actor_id INTEGER,
      event TEXT
    );
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS inventory(
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      salon_id INTEGER NOT NULL DEFAULT 1,
      name TEXT NOT NULL,
      sku TEXT DEFAULT '',
      quantity REAL NOT NULL DEFAULT 0,
      unit TEXT NOT NULL DEFAULT 'pcs',
      min_quantity REAL NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions(
      sid TEXT PRIMARY KEY,
      data TEXT NOT NULL,
      expires_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_booking_times ON bookings(status, start_at, end_at);
    CREATE INDEX IF NOT EXISTS idx_service_times ON booking_services(service_id, start_at, end_at);
  `);

  addColumnIfMissing("services", "salon_id", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing("services", "description", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing("bookings", "salon_id", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing("bookings", "user_id", "INTEGER");
  addColumnIfMissing("bookings", "starts_at", "TEXT");
  addColumnIfMissing("bookings", "ends_at", "TEXT");
  addColumnIfMissing("bookings", "duration_minutes", "INTEGER");
  addColumnIfMissing("bookings", "google_event_id", "TEXT");
  addColumnIfMissing("booking_services", "service_name", "TEXT NOT NULL DEFAULT ''");
  addColumnIfMissing("booking_history", "actor_id", "INTEGER");
  addColumnIfMissing("booking_history", "event", "TEXT");
  addColumnIfMissing("users", "salon_id", "INTEGER NOT NULL DEFAULT 1");
  addColumnIfMissing("inventory", "salon_id", "INTEGER NOT NULL DEFAULT 1");

  // Rebuild legacy `services` table if `name` was globally UNIQUE instead of UNIQUE(salon_id, name)
  const svcSqlRow = db
    .prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='services'")
    .get() as { sql?: string } | undefined;
  if (svcSqlRow?.sql && !/UNIQUE\s*\(\s*salon_id\s*,\s*name\s*\)/i.test(svcSqlRow.sql)) {
    db.exec("PRAGMA foreign_keys = OFF;");
    db.exec("BEGIN IMMEDIATE");
    try {
      db.exec(`
        CREATE TABLE services_new(
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          salon_id INTEGER NOT NULL DEFAULT 1,
          name TEXT NOT NULL,
          price INTEGER NOT NULL,
          duration_minutes INTEGER NOT NULL,
          capacity INTEGER NOT NULL DEFAULT 1,
          active INTEGER NOT NULL DEFAULT 1,
          description TEXT NOT NULL DEFAULT '',
          UNIQUE(salon_id, name)
        );
        INSERT INTO services_new(id, salon_id, name, price, duration_minutes, capacity, active, description)
        SELECT id, COALESCE(salon_id, 1), name, price, duration_minutes, capacity, active, COALESCE(description, '') FROM services;
        DROP TABLE services;
        ALTER TABLE services_new RENAME TO services;
      `);
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    } finally {
      db.exec("PRAGMA foreign_keys = ON;");
    }
  }

  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_users_salon ON users(salon_id);
    CREATE INDEX IF NOT EXISTS idx_services_salon ON services(salon_id, active);
    CREATE INDEX IF NOT EXISTS idx_bookings_salon ON bookings(salon_id, status, start_at, end_at);
    CREATE INDEX IF NOT EXISTS idx_inventory_salon ON inventory(salon_id);
  `);

  const legacyNameRow = db
    .prepare("SELECT value FROM settings WHERE key = 'salon_name'")
    .get() as { value: string } | undefined;
  const defaultSalonName = legacyNameRow?.value || "Change A Lot";

  // Seed default salon #1 if missing
  const existingDefaultSalon = db
    .prepare("SELECT id FROM salons WHERE id = 1")
    .get() as { id: number } | undefined;
  if (!existingDefaultSalon) {
    db.prepare(
      "INSERT INTO salons(id, slug, name, owner_user_id, invite_token, created_at) VALUES(1, 'change-a-lot', ?, NULL, ?, ?)"
    ).run(
      defaultSalonName,
      crypto.randomBytes(8).toString("hex"),
      formatIsoSeconds(new Date())
    );
  }

  // Migrate any legacy global settings (except internal keys) into salon_settings for salon 1
  const legacySettings = db
    .prepare("SELECT key, value FROM settings WHERE key != '_session_secret'")
    .all() as Array<{ key: string; value: string }>;
  const insertSalonSetting = db.prepare(
    "INSERT OR IGNORE INTO salon_settings(salon_id, key, value) VALUES(1, ?, ?)"
  );
  for (const row of legacySettings) {
    insertSalonSetting.run(row.key, row.value);
  }
  seedSalonSettings(1, defaultSalonName);

  const serviceCount = (
    db
      .prepare("SELECT COUNT(*) AS cnt FROM services WHERE salon_id = 1")
      .get() as { cnt: number }
  ).cnt;
  if (serviceCount === 0) {
    const insertSvc = db.prepare(
      "INSERT INTO services(salon_id, name, price, duration_minutes, capacity) VALUES(1, ?, ?, ?, ?)"
    );
    for (const [name, price, duration, capacity] of DEFAULT_SERVICES) {
      insertSvc.run(name, price, duration, capacity);
    }
  }

  const adminEmail = process.env.CHANGE_A_LOT_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.CHANGE_A_LOT_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const exists = db
      .prepare("SELECT id FROM users WHERE email = ?")
      .get(adminEmail) as { id: number } | undefined;
    if (!exists) {
      const res = db
        .prepare(
          "INSERT INTO users(salon_id, name, email, password_hash, role, created_at) VALUES(1, ?, ?, ?, 'admin', ?)"
        )
        .run(
          "Administrator",
          adminEmail,
          bcrypt.hashSync(adminPassword, 10),
          formatIsoSeconds(new Date())
        );
      db.prepare(
        "UPDATE salons SET owner_user_id = ? WHERE id = 1 AND owner_user_id IS NULL"
      ).run(Number(res.lastInsertRowid));
    }
  }
}

export function getSetting(key: string, fallback = "", salonId = 1): string {
  if (key === "_session_secret") {
    const globalRow = db
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return globalRow ? globalRow.value : fallback;
  }
  const row = db
    .prepare("SELECT value FROM salon_settings WHERE salon_id = ? AND key = ?")
    .get(salonId, key) as { value: string } | undefined;
  return row ? row.value : fallback;
}

export function setSetting(key: string, value: string, salonId = 1): void {
  if (key === "_session_secret") {
    db.prepare(
      "INSERT INTO settings(key, value) VALUES(?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value"
    ).run(key, String(value));
    return;
  }
  db.prepare(
    "INSERT INTO salon_settings(salon_id, key, value) VALUES(?, ?, ?) ON CONFLICT(salon_id, key) DO UPDATE SET value = excluded.value"
  ).run(salonId, key, String(value));
  if (key === "salon_name") {
    db.prepare("UPDATE salons SET name = ? WHERE id = ?").run(String(value), salonId);
  }
}

function mapSalon(row: Record<string, unknown> | undefined): Salon | undefined {
  if (!row) return undefined;
  return {
    id: Number(row.id),
    slug: String(row.slug),
    name: String(row.name),
    ownerUserId:
      row.owner_user_id !== null && row.owner_user_id !== undefined
        ? Number(row.owner_user_id)
        : null,
    inviteToken: String(row.invite_token),
    createdAt: String(row.created_at),
  };
}

function mapUser(row: Record<string, unknown> | undefined): User | undefined {
  if (!row) return undefined;
  return {
    id: Number(row.id),
    salonId: Number(row.salon_id ?? 1),
    name: String(row.name),
    email: String(row.email),
    passwordHash: String(row.password_hash),
    role: row.role === "admin" ? "admin" : "customer",
    createdAt: String(row.created_at),
  };
}

function mapService(row: Record<string, unknown>): Service {
  return {
    id: Number(row.id),
    salonId: Number(row.salon_id ?? 1),
    name: String(row.name),
    description: String(row.description ?? ""),
    price: Number(row.price),
    durationMinutes: Number(row.duration_minutes),
    capacity: Number(row.capacity),
    active: Number(row.active) === 1,
  };
}

function mapBooking(row: Record<string, unknown>): Booking {
  return {
    id: Number(row.id),
    salonId: Number(row.salon_id ?? 1),
    customerName: String(row.customer_name ?? ""),
    phone: String(row.phone ?? ""),
    userId:
      row.user_id !== null && row.user_id !== undefined
        ? Number(row.user_id)
        : null,
    startAt: String(row.start_at ?? row.starts_at ?? ""),
    endAt: String(row.end_at ?? row.ends_at ?? ""),
    startsAt: String(row.starts_at ?? row.start_at ?? ""),
    endsAt: String(row.ends_at ?? row.end_at ?? ""),
    durationMinutes: Number(row.duration_minutes ?? 0),
    totalPrice: Number(row.total_price),
    status: row.status === "cancelled" ? "cancelled" : "confirmed",
    notes: String(row.notes ?? ""),
    googleEventId: row.google_event_id ? String(row.google_event_id) : null,
    createdAt: String(row.created_at),
  };
}

export function slugifySalonName(raw: string): string {
  const clean = raw
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return clean.length >= 2 ? clean.slice(0, 48) : "salon";
}

function generateUniqueSlug(desired: string, excludeSalonId?: number): string {
  const base = slugifySalonName(desired);
  let candidate = base;
  let n = 2;
  while (true) {
    const existing = db
      .prepare("SELECT id FROM salons WHERE slug = ?")
      .get(candidate) as { id: number } | undefined;
    if (!existing || existing.id === excludeSalonId) {
      return candidate;
    }
    candidate = `${base}-${n}`;
    n++;
  }
}

export function getSalonById(id: number): Salon | undefined {
  const row = db.prepare("SELECT * FROM salons WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return mapSalon(row);
}

export function getSalonBySlug(slug: string): Salon | undefined {
  const cleaned = slug.trim().toLowerCase();
  let row = db
    .prepare("SELECT * FROM salons WHERE slug = ?")
    .get(cleaned) as Record<string, unknown> | undefined;
  if (!row && cleaned) {
    const normalized = slugifySalonName(cleaned);
    if (normalized !== cleaned) {
      row = db
        .prepare("SELECT * FROM salons WHERE slug = ?")
        .get(normalized) as Record<string, unknown> | undefined;
    }
  }
  return mapSalon(row);
}

export function getSalonByInviteToken(token: string): Salon | undefined {
  const row = db
    .prepare("SELECT * FROM salons WHERE invite_token = ?")
    .get(token.trim()) as Record<string, unknown> | undefined;
  return mapSalon(row);
}

export function getDefaultSalon(): Salon {
  return (
    getSalonById(1) ??
    mapSalon(
      db.prepare("SELECT * FROM salons ORDER BY id ASC LIMIT 1").get() as Record<
        string,
        unknown
      >
    )!
  );
}

export function getAllSalonsPublic(): Array<{
  id: number;
  slug: string;
  name: string;
  serviceCount: number;
}> {
  const rows = db
    .prepare(
      `SELECT s.id, s.slug, s.name,
       (SELECT COUNT(*) FROM services sv WHERE sv.salon_id = s.id AND sv.active = 1) AS service_count
       FROM salons s ORDER BY s.id ASC`
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    slug: String(r.slug),
    name: String(r.name),
    serviceCount: Number(r.service_count ?? 0),
  }));
}

export function createSalonWorkspace(input: {
  salonName: string;
  desiredSlug?: string;
  adminName: string;
  adminEmail: string;
  adminPassword: string;
}): { salon: Salon; admin: User } {
  const normalizedEmail = input.adminEmail.trim().toLowerCase();
  if (findUserByEmail(normalizedEmail)) {
    throw new Error("DUPLICATE_EMAIL");
  }
  const cleanSalonName = input.salonName.trim();
  const slug = generateUniqueSlug(input.desiredSlug?.trim() || cleanSalonName);
  const inviteToken = crypto.randomBytes(8).toString("hex");
  const stamp = formatIsoSeconds(new Date());

  db.exec("BEGIN IMMEDIATE");
  try {
    const salonRes = db
      .prepare(
        "INSERT INTO salons(slug, name, owner_user_id, invite_token, created_at) VALUES(?, ?, NULL, ?, ?)"
      )
      .run(slug, cleanSalonName, inviteToken, stamp);
    const salonId = Number(salonRes.lastInsertRowid);

    const userRes = db
      .prepare(
        "INSERT INTO users(salon_id, name, email, password_hash, role, created_at) VALUES(?, ?, ?, ?, 'admin', ?)"
      )
      .run(
        salonId,
        input.adminName.trim(),
        normalizedEmail,
        bcrypt.hashSync(input.adminPassword, 10),
        stamp
      );
    const adminId = Number(userRes.lastInsertRowid);

    db.prepare("UPDATE salons SET owner_user_id = ? WHERE id = ?").run(
      adminId,
      salonId
    );

    seedSalonSettings(salonId, cleanSalonName);

    const insertSvc = db.prepare(
      "INSERT INTO services(salon_id, name, price, duration_minutes, capacity) VALUES(?, ?, ?, ?, ?)"
    );
    for (const [name, price, duration, capacity] of STARTER_SERVICES_NEW_SALON) {
      insertSvc.run(salonId, name, price, duration, capacity);
    }

    db.exec("COMMIT");
    return {
      salon: getSalonById(salonId)!,
      admin: findUserById(adminId)!,
    };
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function updateSalonLinkSettings(
  salonId: number,
  input: {
    name?: string;
    customSlug?: string;
    regenerateToken?: boolean;
  }
): { ok: boolean; reason?: string; salon?: Salon } {
  const salon = getSalonById(salonId);
  if (!salon) return { ok: false, reason: "Salon tidak ditemukan." };

  const nextName = input.name?.trim() || salon.name;
  let nextSlug = salon.slug;
  if (input.customSlug !== undefined && input.customSlug.trim()) {
    const formatted = slugifySalonName(input.customSlug);
    if (formatted.length < 3) {
      return {
        ok: false,
        reason: "Slug link harus minimal 3 karakter huruf/angka.",
      };
    }
    const conflict = db
      .prepare("SELECT id FROM salons WHERE slug = ? AND id != ?")
      .get(formatted, salonId) as { id: number } | undefined;
    if (conflict) {
      return {
        ok: false,
        reason: `Slug "${formatted}" sudah dipakai perusahaan/salon lain. Pilih nama link lain.`,
      };
    }
    nextSlug = formatted;
  }

  const nextToken = input.regenerateToken
    ? crypto.randomBytes(8).toString("hex")
    : salon.inviteToken;

  db.prepare(
    "UPDATE salons SET name = ?, slug = ?, invite_token = ? WHERE id = ?"
  ).run(nextName, nextSlug, nextToken, salonId);
  setSetting("salon_name", nextName, salonId);

  return { ok: true, salon: getSalonById(salonId)! };
}

export function hasAdminUser(salonId?: number): boolean {
  const row = (
    salonId !== undefined
      ? db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin' AND salon_id = ?"
          )
          .get(salonId)
      : db
          .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'admin'")
          .get()
  ) as { cnt: number };
  return row.cnt > 0;
}

export function findUserById(id: number): User | undefined {
  const row = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as
    | Record<string, unknown>
    | undefined;
  return mapUser(row);
}

export function findUserByEmail(email: string): User | undefined {
  const row = db
    .prepare("SELECT * FROM users WHERE email = ?")
    .get(email.toLowerCase()) as Record<string, unknown> | undefined;
  return mapUser(row);
}

export function createUser(
  name: string,
  email: string,
  password: string,
  role: "customer" | "admin" = "customer",
  salonId = 1
): User {
  const normalized = email.trim().toLowerCase();
  if (findUserByEmail(normalized)) {
    throw new Error("DUPLICATE_EMAIL");
  }
  const stamp = nowIso(salonId);
  const res = db
    .prepare(
      "INSERT INTO users(salon_id, name, email, password_hash, role, created_at) VALUES(?, ?, ?, ?, ?, ?)"
    )
    .run(
      salonId,
      name.trim(),
      normalized,
      bcrypt.hashSync(password, 10),
      role,
      stamp
    );
  return findUserById(Number(res.lastInsertRowid))!;
}

export function getActiveServices(salonId = 1): Service[] {
  const rows = db
    .prepare("SELECT * FROM services WHERE salon_id = ? AND active = 1 ORDER BY name")
    .all(salonId) as Array<Record<string, unknown>>;
  return rows.map(mapService);
}

export function getAllServices(salonId = 1): Service[] {
  const rows = db
    .prepare("SELECT * FROM services WHERE salon_id = ? ORDER BY name")
    .all(salonId) as Array<Record<string, unknown>>;
  return rows.map(mapService);
}

export function createService(input: {
  salonId?: number;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  capacity: number;
}): Service {
  const salonId = input.salonId ?? 1;
  const res = db
    .prepare(
      "INSERT INTO services(salon_id, name, description, price, duration_minutes, capacity, active) VALUES(?, ?, ?, ?, ?, ?, 1)"
    )
    .run(
      salonId,
      input.name,
      input.description,
      input.price,
      input.durationMinutes,
      input.capacity
    );
  const row = db
    .prepare("SELECT * FROM services WHERE id = ?")
    .get(Number(res.lastInsertRowid)) as Record<string, unknown>;
  return mapService(row);
}

export function updateService(
  id: number,
  input: {
    name: string;
    description: string;
    price: number;
    durationMinutes: number;
    capacity: number;
    active: boolean;
  },
  salonId = 1
): Service | undefined {
  const res = db
    .prepare(
      "UPDATE services SET name = ?, description = ?, price = ?, duration_minutes = ?, capacity = ?, active = ? WHERE id = ? AND salon_id = ?"
    )
    .run(
      input.name,
      input.description,
      input.price,
      input.durationMinutes,
      input.capacity,
      input.active ? 1 : 0,
      id,
      salonId
    );
  if (!res.changes) return undefined;
  const row = db
    .prepare("SELECT * FROM services WHERE id = ? AND salon_id = ?")
    .get(id, salonId) as Record<string, unknown>;
  return mapService(row);
}

export function deleteService(id: number, salonId = 1): boolean {
  const svc = db
    .prepare("SELECT id FROM services WHERE id = ? AND salon_id = ?")
    .get(id, salonId) as { id: number } | undefined;
  if (!svc) return false;
  db.prepare(
    "UPDATE booking_services SET service_id = NULL WHERE service_id = ?"
  ).run(id);
  const res = db
    .prepare("DELETE FROM services WHERE id = ? AND salon_id = ?")
    .run(id, salonId);
  return Number(res.changes) > 0;
}

export function getDurationConfig(salonId = 1) {
  return {
    minDuration: Number(getSetting("min_duration", "15", salonId)),
    maxDuration: Number(getSetting("max_duration", "480", salonId)),
    durationStep: Number(getSetting("duration_step", "15", salonId)),
    allowCustomDuration:
      getSetting("allow_custom_duration", "1", salonId) === "1",
  };
}

export function isAvailable(
  start: Date,
  end: Date,
  selectedIds: number[],
  excludeBookingId?: number,
  salonId = 1
): {
  ok: boolean;
  reason: string;
  code?: string;
  overlappingCount?: number;
  maxConcurrent?: number;
} {
  const day = (start.getDay() + 6) % 7;
  const openDays = new Set(
    getSetting("open_days", "0,1,2,3,4,5,6", salonId)
      .split(",")
      .map((x) => x.trim())
      .filter((x) => /^\d+$/.test(x))
      .map((x) => Number(x))
  );
  if (!openDays.has(day)) {
    return { ok: false, reason: "Salon tutup pada hari tersebut.", code: "closed_day" };
  }

  const openingTime = getSetting("opening_time", "09:00", salonId);
  const closingTime = getSetting("closing_time", "21:00", salonId);
  if (
    formatHHMM(start) < openingTime ||
    formatHHMM(end) > closingTime ||
    formatDateOnly(start) !== formatDateOnly(end)
  ) {
    return {
      ok: false,
      reason: `Jadwal berada di luar jam operasional (${openingTime}–${closingTime}).`,
      code: "outside_hours",
    };
  }

  const startIso = formatIsoMinutes(start);
  const endIso = formatIsoMinutes(end);
  const maxConcurrent = Number(getSetting("max_concurrent", "3", salonId));

  const overlapRow = (
    excludeBookingId
      ? db
          .prepare(
            `SELECT COUNT(*) AS n FROM bookings
             WHERE salon_id = ? AND status = 'confirmed' AND id != ?
             AND COALESCE(starts_at, start_at) < ? AND COALESCE(ends_at, end_at) > ?`
          )
          .get(salonId, excludeBookingId, endIso, startIso)
      : db
          .prepare(
            `SELECT COUNT(*) AS n FROM bookings
             WHERE salon_id = ? AND status = 'confirmed'
             AND COALESCE(starts_at, start_at) < ? AND COALESCE(ends_at, end_at) > ?`
          )
          .get(salonId, endIso, startIso)
  ) as { n: number };

  if (overlapRow.n >= maxConcurrent) {
    return {
      ok: false,
      code: "slot_full",
      overlappingCount: overlapRow.n,
      maxConcurrent,
      reason: `PERINGATAN: Jam ${formatHHMM(start)}–${formatHHMM(end)} pada ${formatDateOnly(start)} sudah FULL dibooking (${overlapRow.n}/${maxConcurrent} kapasitas terisi).`,
    };
  }

  for (const sid of selectedIds) {
    const service = db
      .prepare("SELECT name, capacity FROM services WHERE id = ? AND salon_id = ?")
      .get(sid, salonId) as { name: string; capacity: number } | undefined;
    if (!service) {
      return { ok: false, reason: "Layanan tidak ditemukan.", code: "invalid" };
    }
    const usedRow = (
      excludeBookingId
        ? db
            .prepare(
              `SELECT COUNT(*) AS n FROM booking_services bs
               JOIN bookings b ON b.id = bs.booking_id
               WHERE bs.service_id = ? AND b.salon_id = ? AND b.status = 'confirmed' AND b.id != ?
               AND bs.start_at < ? AND bs.end_at > ?`
            )
            .get(sid, salonId, excludeBookingId, endIso, startIso)
        : db
            .prepare(
              `SELECT COUNT(*) AS n FROM booking_services bs
               JOIN bookings b ON b.id = bs.booking_id
               WHERE bs.service_id = ? AND b.salon_id = ? AND b.status = 'confirmed'
               AND bs.start_at < ? AND bs.end_at > ?`
            )
            .get(sid, salonId, endIso, startIso)
    ) as { n: number };
    if (usedRow.n >= service.capacity) {
      return {
        ok: false,
        code: "slot_full",
        overlappingCount: overlapRow.n,
        maxConcurrent,
        reason: `PERINGATAN: Kapasitas layanan "${service.name}" pada jam ${formatHHMM(start)}–${formatHHMM(end)} sudah FULL dibooking (${usedRow.n}/${service.capacity}).`,
      };
    }
  }

  return {
    ok: true,
    reason: "",
    overlappingCount: overlapRow.n,
    maxConcurrent,
  };
}

export function findAlternatives(
  start: Date,
  durationMinutes: number,
  selectedIds: number[],
  limit = 4,
  salonId = 1
): Date[] {
  const options: Date[] = [];
  const salonNowIso = getSalonNowParts(salonId).isoMinutes;
  let candidate = new Date(start.getTime());
  for (let i = 0; i < 14 * 24 * 4; i++) {
    candidate = new Date(candidate.getTime() + 15 * 60_000);
    if (formatIsoMinutes(candidate) <= salonNowIso) continue;
    const end = new Date(candidate.getTime() + durationMinutes * 60_000);
    if (isAvailable(candidate, end, selectedIds, undefined, salonId).ok) {
      options.push(candidate);
      if (options.length >= limit) break;
    }
  }
  return options;
}

export function checkBookingAvailability(input: {
  salonId?: number;
  startsAt?: string;
  date?: string;
  durationMinutes: number;
  serviceIds: number[];
}) {
  const salonId = input.salonId ?? 1;
  const salonNow = getSalonNowParts(salonId);
  const openingTime = getSetting("opening_time", "09:00", salonId);
  const closingTime = getSetting("closing_time", "21:00", salonId);
  const maxConcurrent = Number(getSetting("max_concurrent", "3", salonId));
  const duration = Math.max(5, Number(input.durationMinutes) || 30);

  const requestedStart = input.startsAt
    ? parseWallClockDateTime(input.startsAt)
    : null;
  const targetDate = requestedStart
    ? formatDateOnly(requestedStart)
    : input.date && /^\d{4}-\d{2}-\d{2}$/.test(input.date)
      ? input.date
      : salonNow.date;

  const dayDateObj = parseWallClockDateTime(`${targetDate}T${openingTime}`)!;
  const dayIndex = (dayDateObj.getDay() + 6) % 7;
  const openDays = new Set(
    getSetting("open_days", "0,1,2,3,4,5,6", salonId)
      .split(",")
      .map((x) => x.trim())
      .filter((x) => /^\d+$/.test(x))
      .map((x) => Number(x))
  );
  const isOpenDay = openDays.has(dayIndex);

  const openHour = Number(openingTime.slice(0, 2)) || 9;
  const closeHour = Number(closingTime.slice(0, 2)) || 21;

  const hourlySlots: Array<{
    time: string;
    iso: string;
    used: number;
    max: number;
    status: "available" | "full" | "past" | "closed";
  }> = [];

  for (let h = openHour; h < closeHour; h++) {
    const hh = pad2(h);
    const slotIso = `${targetDate}T${hh}:00`;
    const slotEndIso = `${targetDate}T${pad2(h + 1)}:00`;
    const overlapRow = db
      .prepare(
        `SELECT COUNT(*) AS n FROM bookings
         WHERE salon_id = ? AND status = 'confirmed'
         AND COALESCE(starts_at, start_at) < ? AND COALESCE(ends_at, end_at) > ?`
      )
      .get(salonId, slotEndIso, slotIso) as { n: number };

    let slotStatus: "available" | "full" | "past" | "closed" = "available";
    if (!isOpenDay) {
      slotStatus = "closed";
    } else if (slotIso <= salonNow.isoMinutes) {
      slotStatus = "past";
    } else {
      const slotStart = parseWallClockDateTime(slotIso)!;
      const slotEnd = new Date(slotStart.getTime() + duration * 60_000);
      const check = isAvailable(
        slotStart,
        slotEnd,
        input.serviceIds,
        undefined,
        salonId
      );
      if (!check.ok) {
        slotStatus = check.code === "outside_hours" ? "closed" : "full";
      }
    }

    hourlySlots.push({
      time: `${hh}:00`,
      iso: slotIso,
      used: overlapRow.n,
      max: maxConcurrent,
      status: slotStatus,
    });
  }

  let hasAnySlotOnDay = false;
  if (isOpenDay) {
    const startOfDay = parseWallClockDateTime(`${targetDate}T${openingTime}`)!;
    const endOfDay = parseWallClockDateTime(`${targetDate}T${closingTime}`)!;
    for (
      let t = startOfDay.getTime();
      t + duration * 60_000 <= endOfDay.getTime();
      t += 15 * 60_000
    ) {
      const cStart = new Date(t);
      if (formatIsoMinutes(cStart) <= salonNow.isoMinutes) continue;
      const cEnd = new Date(t + duration * 60_000);
      if (isAvailable(cStart, cEnd, input.serviceIds, undefined, salonId).ok) {
        hasAnySlotOnDay = true;
        break;
      }
    }
  }

  const totalConfirmedOnDay = (
    db
      .prepare(
        "SELECT COUNT(*) AS n FROM bookings WHERE salon_id = ? AND date(COALESCE(starts_at, start_at)) = ? AND status = 'confirmed'"
      )
      .get(salonId, targetDate) as { n: number }
  ).n;

  const dayIsFull = isOpenDay && !hasAnySlotOnDay;

  if (!requestedStart) {
    const alternatives = dayIsFull
      ? findAlternatives(
          parseWallClockDateTime(`${targetDate}T${openingTime}`)!,
          duration,
          input.serviceIds,
          4,
          salonId
        ).map(formatIsoMinutes)
      : [];
    return {
      ok: !dayIsFull && isOpenDay,
      status: !isOpenDay ? "closed_day" : dayIsFull ? "day_full" : "day_info",
      reason: !isOpenDay
        ? `PERINGATAN: Salon tutup pada tanggal ${targetDate}.`
        : dayIsFull
          ? `PERINGATAN: Semua jam booking pada hari/tanggal ${targetDate} sudah FULL dibooking.`
          : `Tanggal ${targetDate} masih memiliki slot tersedia.`,
      daySummary: {
        date: targetDate,
        isOpenDay,
        dayIsFull,
        totalConfirmedOnDay,
        openingTime,
        closingTime,
        maxConcurrent,
        hourlySlots,
      },
      alternatives,
    };
  }

  const requestedIso = formatIsoMinutes(requestedStart);
  if (requestedIso <= salonNow.isoMinutes) {
    const alts = findAlternatives(
      parseWallClockDateTime(`${targetDate}T${openingTime}`)!,
      duration,
      input.serviceIds,
      4,
      salonId
    ).map(formatIsoMinutes);
    return {
      ok: false,
      status: "past",
      reason: `Waktu yang dipilih (${requestedIso.replace("T", " ")}) sudah lewat. Pilih waktu mendatang.`,
      daySummary: {
        date: targetDate,
        isOpenDay,
        dayIsFull,
        totalConfirmedOnDay,
        openingTime,
        closingTime,
        maxConcurrent,
        hourlySlots,
      },
      alternatives: alts,
    };
  }

  const requestedEnd = new Date(requestedStart.getTime() + duration * 60_000);
  const avail = isAvailable(
    requestedStart,
    requestedEnd,
    input.serviceIds,
    undefined,
    salonId
  );

  if (!avail.ok) {
    const alts = findAlternatives(
      requestedStart,
      duration,
      input.serviceIds,
      4,
      salonId
    ).map(formatIsoMinutes);
    const status =
      avail.code === "closed_day"
        ? "closed_day"
        : avail.code === "outside_hours"
          ? "outside_hours"
          : dayIsFull
            ? "day_full"
            : "slot_full";
    const reason =
      status === "day_full"
        ? `PERINGATAN: Semua jam booking pada hari/tanggal ${targetDate} sudah FULL dibooking (tidak ada slot tersisa pada hari ini).`
        : avail.reason;

    return {
      ok: false,
      status,
      reason,
      daySummary: {
        date: targetDate,
        isOpenDay,
        dayIsFull,
        totalConfirmedOnDay,
        openingTime,
        closingTime,
        maxConcurrent,
        hourlySlots,
      },
      alternatives: alts,
    };
  }

  const used = avail.overlappingCount ?? 0;
  const remaining = Math.max(0, maxConcurrent - used);
  return {
    ok: true,
    status: "available",
    reason: `Jadwal tersedia · Sisa kapasitas ${remaining} dari ${maxConcurrent} slot pada jam ${formatHHMM(requestedStart)}–${formatHHMM(requestedEnd)}.`,
    daySummary: {
      date: targetDate,
      isOpenDay,
      dayIsFull,
      totalConfirmedOnDay,
      openingTime,
      closingTime,
      maxConcurrent,
      hourlySlots,
    },
    alternatives: [],
  };
}

export function createBooking(input: {
  salonId?: number;
  customerName: string;
  phone?: string;
  userId: number | null;
  start: Date;
  end: Date;
  durationMinutes: number;
  chosenServices: Service[];
  notes: string;
}): Booking {
  const salonId = input.salonId ?? 1;
  const startIso = formatIsoMinutes(input.start);
  const endIso = formatIsoMinutes(input.end);
  const totalPrice = input.chosenServices.reduce((sum, s) => sum + s.price, 0);
  const stamp = nowIso(salonId);

  db.exec("BEGIN IMMEDIATE");
  try {
    const res = db
      .prepare(
        `INSERT INTO bookings(
          salon_id, customer_name, phone, user_id, start_at, end_at, starts_at, ends_at,
          duration_minutes, total_price, status, notes, created_at
        ) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'confirmed', ?, ?)`
      )
      .run(
        salonId,
        input.customerName,
        input.phone ?? "",
        input.userId,
        startIso,
        endIso,
        startIso,
        endIso,
        input.durationMinutes,
        totalPrice,
        input.notes,
        stamp
      );
    const bid = Number(res.lastInsertRowid);

    const insertBs = db.prepare(
      `INSERT INTO booking_services(
        booking_id, service_id, start_at, end_at, price, duration_minutes, service_name
      ) VALUES(?, ?, ?, ?, ?, ?, ?)`
    );
    for (const service of input.chosenServices) {
      insertBs.run(
        bid,
        service.id,
        startIso,
        endIso,
        service.price,
        service.durationMinutes,
        service.name
      );
    }

    db.prepare(
      `INSERT INTO booking_history(booking_id, action, details, created_at, actor_id, event)
       VALUES(?, 'created', 'Booking dibuat', ?, ?, 'created')`
    ).run(bid, stamp, input.userId);

    db.exec("COMMIT");
    const row = db
      .prepare("SELECT * FROM bookings WHERE id = ?")
      .get(bid) as Record<string, unknown>;
    return mapBooking(row);
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function updateBookingDuration(
  bookingId: number,
  newDurationMinutes: number,
  actorId: number,
  salonId = 1
): { ok: boolean; reason?: string } {
  const details = getBookingDetails(bookingId);
  if (!details || details.booking.salonId !== salonId) {
    return { ok: false, reason: "Booking tidak ditemukan." };
  }
  const b = details.booking;
  if (b.status !== "confirmed") {
    return { ok: false, reason: "Booking yang sudah dibatalkan tidak bisa diubah." };
  }
  const start = parseWallClockDateTime(b.startsAt);
  if (!start) return { ok: false, reason: "Format waktu mulai tidak valid." };
  const end = new Date(start.getTime() + newDurationMinutes * 60_000);
  const serviceIds = details.items
    .map((item) => item.serviceId)
    .filter((id): id is number => id !== null);
  const avail = isAvailable(start, end, serviceIds, bookingId, salonId);
  if (!avail.ok) {
    return avail;
  }

  const endIso = formatIsoMinutes(end);
  const stamp = nowIso(salonId);
  db.prepare(
    "UPDATE bookings SET duration_minutes = ?, end_at = ?, ends_at = ? WHERE id = ? AND salon_id = ?"
  ).run(newDurationMinutes, endIso, endIso, bookingId, salonId);
  db.prepare(
    "UPDATE booking_services SET end_at = ? WHERE booking_id = ?"
  ).run(endIso, bookingId);
  db.prepare(
    `INSERT INTO booking_history(booking_id, action, details, created_at, actor_id, event)
     VALUES(?, 'duration_updated', ?, ?, ?, 'duration_updated')`
  ).run(
    bookingId,
    `Durasi diubah menjadi ${newDurationMinutes} menit oleh admin`,
    stamp,
    actorId
  );

  return { ok: true };
}

export function setBookingGoogleEventId(
  bookingId: number,
  googleEventId: string | null,
  actorId: number | null
): void {
  const row = db
    .prepare("SELECT salon_id FROM bookings WHERE id = ?")
    .get(bookingId) as { salon_id: number } | undefined;
  const salonId = Number(row?.salon_id ?? 1);
  db.prepare("UPDATE bookings SET google_event_id = ? WHERE id = ?").run(
    googleEventId,
    bookingId
  );
  db.prepare(
    `INSERT INTO booking_history(booking_id, action, details, created_at, actor_id, event)
     VALUES(?, ?, ?, ?, ?, ?)`
  ).run(
    bookingId,
    googleEventId ? "google_calendar_synced" : "google_calendar_removed",
    googleEventId
      ? `Disinkronkan ke Google Calendar (${googleEventId})`
      : "Event dihapus dari Google Calendar",
    nowIso(salonId),
    actorId,
    googleEventId ? "google_calendar_synced" : "google_calendar_removed"
  );
}

export function cancelBooking(bookingId: number, actorId: number | null): boolean {
  const row = db
    .prepare("SELECT salon_id FROM bookings WHERE id = ?")
    .get(bookingId) as { salon_id: number } | undefined;
  const salonId = Number(row?.salon_id ?? 1);
  const res = db
    .prepare(
      "UPDATE bookings SET status = 'cancelled' WHERE id = ? AND status = 'confirmed'"
    )
    .run(bookingId);
  if (!res.changes) return false;
  db.prepare(
    `INSERT INTO booking_history(booking_id, action, details, created_at, actor_id, event)
     VALUES(?, 'cancelled', 'Booking dibatalkan', ?, ?, 'cancelled')`
  ).run(bookingId, nowIso(salonId), actorId);
  return true;
}

export function getCustomerBookings(userId: number, salonId = 1): Booking[] {
  const rows = db
    .prepare(
      "SELECT * FROM bookings WHERE user_id = ? AND salon_id = ? ORDER BY created_at DESC"
    )
    .all(userId, salonId) as Array<Record<string, unknown>>;
  return rows.map(mapBooking);
}

export function getNextUpcomingBooking(userId: number, salonId = 1): Booking | undefined {
  const now = nowIso(salonId);
  const row = db
    .prepare(
      `SELECT * FROM bookings
       WHERE user_id = ? AND salon_id = ? AND status = 'confirmed' AND COALESCE(starts_at, start_at) >= ?
       ORDER BY COALESCE(starts_at, start_at) LIMIT 1`
    )
    .get(userId, salonId, now) as Record<string, unknown> | undefined;
  return row ? mapBooking(row) : undefined;
}

export function getBookingDetails(bookingId: number) {
  const row = db
    .prepare(
      `SELECT b.*, COALESCE(u.name, b.customer_name) AS resolved_name, u.email AS resolved_email,
       sal.name AS salon_name, sal.slug AS salon_slug
       FROM bookings b
       LEFT JOIN users u ON u.id = b.user_id
       LEFT JOIN salons sal ON sal.id = b.salon_id
       WHERE b.id = ?`
    )
    .get(bookingId) as Record<string, unknown> | undefined;
  if (!row) return null;

  const booking = mapBooking(row);
  booking.customerName = String(row.resolved_name ?? booking.customerName);

  const rawItems = db
    .prepare("SELECT * FROM booking_services WHERE booking_id = ? ORDER BY id")
    .all(bookingId) as Array<Record<string, unknown>>;
  const items: BookingServiceItem[] = rawItems.map((it) => ({
    id: Number(it.id),
    bookingId: Number(it.booking_id),
    serviceId:
      it.service_id !== null && it.service_id !== undefined
        ? Number(it.service_id)
        : null,
    startAt: String(it.start_at ?? ""),
    endAt: String(it.end_at ?? ""),
    price: Number(it.price),
    durationMinutes: Number(it.duration_minutes),
    serviceName: String(it.service_name ?? ""),
  }));

  const rawHistory = db
    .prepare(
      `SELECT h.*, u.name AS actor FROM booking_history h
       LEFT JOIN users u ON u.id = h.actor_id
       WHERE booking_id = ? ORDER BY h.created_at DESC, h.id DESC`
    )
    .all(bookingId) as Array<Record<string, unknown>>;

  const history = rawHistory.map((h) => ({
    id: Number(h.id),
    bookingId: Number(h.booking_id),
    action: String(h.action ?? ""),
    details: String(h.details ?? ""),
    createdAt: String(h.created_at),
    actorId:
      h.actor_id !== null && h.actor_id !== undefined
        ? Number(h.actor_id)
        : null,
    event: String(h.event ?? h.action ?? ""),
    actor: h.actor ? String(h.actor) : null,
  }));

  return {
    booking: {
      ...booking,
      email: String(row.resolved_email ?? ""),
      salonName: String(row.salon_name ?? "Change A Lot"),
      salonSlug: String(row.salon_slug ?? "change-a-lot"),
    },
    items,
    history,
  };
}

export function getInventory(salonId = 1): InventoryItem[] {
  const rows = db
    .prepare("SELECT * FROM inventory WHERE salon_id = ? ORDER BY name")
    .all(salonId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    salonId: Number(r.salon_id ?? 1),
    name: String(r.name),
    sku: String(r.sku ?? ""),
    quantity: Number(r.quantity),
    unit: String(r.unit),
    minQuantity: Number(r.min_quantity),
    updatedAt: String(r.updated_at),
  }));
}

export function upsertInventory(input: {
  salonId?: number;
  id?: number;
  name: string;
  sku: string;
  quantity: number;
  unit: string;
  minQuantity: number;
}): void {
  const salonId = input.salonId ?? 1;
  const stamp = nowIso(salonId);
  if (input.id) {
    db.prepare(
      "UPDATE inventory SET name = ?, sku = ?, quantity = ?, unit = ?, min_quantity = ?, updated_at = ? WHERE id = ? AND salon_id = ?"
    ).run(
      input.name,
      input.sku,
      input.quantity,
      input.unit,
      input.minQuantity,
      stamp,
      input.id,
      salonId
    );
  } else {
    db.prepare(
      "INSERT INTO inventory(salon_id, name, sku, quantity, unit, min_quantity, updated_at) VALUES(?, ?, ?, ?, ?, ?, ?)"
    ).run(
      salonId,
      input.name,
      input.sku,
      input.quantity,
      input.unit,
      input.minQuantity,
      stamp
    );
  }
}

export function deleteInventory(id: number, salonId = 1): boolean {
  const res = db
    .prepare("DELETE FROM inventory WHERE id = ? AND salon_id = ?")
    .run(id, salonId);
  return Number(res.changes) > 0;
}

export function getAdminDashboardData(salonId = 1) {
  const today = getSalonNowParts(salonId).date;
  const stats = {
    today: (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM bookings WHERE salon_id = ? AND date(COALESCE(starts_at, start_at)) = ? AND status = 'confirmed'"
        )
        .get(salonId, today) as { n: number }
    ).n,
    customers: (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM users WHERE salon_id = ? AND role = 'customer'"
        )
        .get(salonId) as { n: number }
    ).n,
    services: (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM services WHERE salon_id = ? AND active = 1"
        )
        .get(salonId) as { n: number }
    ).n,
    lowStock: (
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM inventory WHERE salon_id = ? AND quantity <= min_quantity"
        )
        .get(salonId) as { n: number }
    ).n,
  };

  const rows = (
    db
      .prepare(
        `SELECT b.*, COALESCE(u.name, b.customer_name) AS resolved_name,
         GROUP_CONCAT(COALESCE(bs.service_name, s.name), ', ') AS service_names
         FROM bookings b
         LEFT JOIN users u ON u.id = b.user_id
         LEFT JOIN booking_services bs ON bs.booking_id = b.id
         LEFT JOIN services s ON s.id = bs.service_id
         WHERE b.salon_id = ?
         GROUP BY b.id
         ORDER BY b.id DESC LIMIT 100`
      )
      .all(salonId) as Array<Record<string, unknown>>
  ).map((r) => {
    const mapped = mapBooking(r);
    mapped.customerName = String(r.resolved_name ?? mapped.customerName);
    return {
      ...mapped,
      serviceNames: String(r.service_names ?? ""),
    };
  });

  return { stats, rows };
}

export function getAllConfirmedBookings(salonId = 1): Booking[] {
  const rows = db
    .prepare(
      `SELECT b.*, COALESCE(u.name, b.customer_name) AS resolved_name
       FROM bookings b LEFT JOIN users u ON u.id = b.user_id
       WHERE b.salon_id = ? AND b.status = 'confirmed'
       ORDER BY COALESCE(starts_at, start_at)`
    )
    .all(salonId) as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const mapped = mapBooking(r);
    mapped.customerName = String(r.resolved_name ?? mapped.customerName);
    return mapped;
  });
}

export function getExportRows(salonId = 1) {
  const rows = db
    .prepare(
      `SELECT b.id, COALESCE(u.name, b.customer_name) AS name, u.email,
       COALESCE(b.starts_at, b.start_at) AS starts_at, b.duration_minutes,
       b.total_price, b.status,
       GROUP_CONCAT(COALESCE(bs.service_name, s.name), ', ') AS services
       FROM bookings b
       LEFT JOIN users u ON u.id = b.user_id
       LEFT JOIN booking_services bs ON bs.booking_id = b.id
       LEFT JOIN services s ON s.id = bs.service_id
       WHERE b.salon_id = ?
       GROUP BY b.id
       ORDER BY COALESCE(b.starts_at, b.start_at)`
    )
    .all(salonId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name ?? ""),
    email: String(r.email ?? ""),
    startsAt: String(r.starts_at ?? ""),
    durationMinutes: Number(r.duration_minutes ?? 0),
    totalPrice: Number(r.total_price ?? 0),
    status: String(r.status ?? ""),
    services: String(r.services ?? ""),
  }));
}

export function getSqliteInspectorData(salonId = 1) {
  const tables = [
    {
      name: "users",
      count: (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM users WHERE salon_id = ?")
          .get(salonId) as { cnt: number }
      ).cnt,
    },
    {
      name: "services",
      count: (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM services WHERE salon_id = ?")
          .get(salonId) as { cnt: number }
      ).cnt,
    },
    {
      name: "bookings",
      count: (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM bookings WHERE salon_id = ?")
          .get(salonId) as { cnt: number }
      ).cnt,
    },
    {
      name: "booking_services",
      count: (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM booking_services bs JOIN bookings b ON b.id = bs.booking_id WHERE b.salon_id = ?"
          )
          .get(salonId) as { cnt: number }
      ).cnt,
    },
    {
      name: "booking_history",
      count: (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM booking_history h JOIN bookings b ON b.id = h.booking_id WHERE b.salon_id = ?"
          )
          .get(salonId) as { cnt: number }
      ).cnt,
    },
    {
      name: "inventory",
      count: (
        db
          .prepare("SELECT COUNT(*) AS cnt FROM inventory WHERE salon_id = ?")
          .get(salonId) as { cnt: number }
      ).cnt,
    },
    {
      name: "salon_settings",
      count: (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM salon_settings WHERE salon_id = ?"
          )
          .get(salonId) as { cnt: number }
      ).cnt,
    },
  ];

  const fileSizeBytes = fs.existsSync(DB_PATH)
    ? fs.statSync(DB_PATH).size
    : 0;

  return {
    dbPath: DB_PATH,
    fileSizeBytes,
    tables,
    recentUsers: db
      .prepare(
        "SELECT id, name, email, role, created_at FROM users WHERE salon_id = ? ORDER BY id DESC LIMIT 20"
      )
      .all(salonId) as Array<Record<string, unknown>>,
    settingsRows: db
      .prepare(
        "SELECT key, value FROM salon_settings WHERE salon_id = ? ORDER BY key"
      )
      .all(salonId) as Array<Record<string, unknown>>,
  };
}

export function exportSalonSqliteBackup(salonId: number): string {
  const tempPath = path.join(
    os.tmpdir(),
    `salon-${salonId}-${Date.now()}-${crypto.randomBytes(4).toString("hex")}.db`
  );
  const out = new DatabaseSync(tempPath);
  try {
    out.exec(`
      CREATE TABLE salons(id INTEGER PRIMARY KEY, slug TEXT, name TEXT, owner_user_id INTEGER, invite_token TEXT, created_at TEXT);
      CREATE TABLE salon_settings(salon_id INTEGER, key TEXT, value TEXT, PRIMARY KEY(salon_id, key));
      CREATE TABLE users(id INTEGER PRIMARY KEY, salon_id INTEGER, name TEXT, email TEXT, role TEXT, created_at TEXT);
      CREATE TABLE services(id INTEGER PRIMARY KEY, salon_id INTEGER, name TEXT, description TEXT, price INTEGER, duration_minutes INTEGER, capacity INTEGER, active INTEGER);
      CREATE TABLE bookings(id INTEGER PRIMARY KEY, salon_id INTEGER, customer_name TEXT, user_id INTEGER, starts_at TEXT, ends_at TEXT, duration_minutes INTEGER, total_price INTEGER, status TEXT, notes TEXT, google_event_id TEXT, created_at TEXT);
      CREATE TABLE booking_services(id INTEGER PRIMARY KEY, booking_id INTEGER, service_id INTEGER, start_at TEXT, end_at TEXT, price INTEGER, duration_minutes INTEGER, service_name TEXT);
      CREATE TABLE booking_history(id INTEGER PRIMARY KEY, booking_id INTEGER, action TEXT, details TEXT, created_at TEXT, actor_id INTEGER, event TEXT);
      CREATE TABLE inventory(id INTEGER PRIMARY KEY, salon_id INTEGER, name TEXT, sku TEXT, quantity REAL, unit TEXT, min_quantity REAL, updated_at TEXT);
    `);

    const salonRow = db
      .prepare("SELECT * FROM salons WHERE id = ?")
      .get(salonId) as Record<string, unknown> | undefined;
    if (salonRow) {
      out
        .prepare(
          "INSERT INTO salons VALUES(?, ?, ?, ?, ?, ?)"
        )
        .run(
          Number(salonRow.id),
          String(salonRow.slug),
          String(salonRow.name),
          salonRow.owner_user_id !== null ? Number(salonRow.owner_user_id) : null,
          String(salonRow.invite_token),
          String(salonRow.created_at)
        );
    }

    const insSetting = out.prepare("INSERT INTO salon_settings VALUES(?, ?, ?)");
    for (const r of db
      .prepare("SELECT salon_id, key, value FROM salon_settings WHERE salon_id = ?")
      .all(salonId) as Array<Record<string, unknown>>) {
      insSetting.run(Number(r.salon_id), String(r.key), String(r.value));
    }

    const insUser = out.prepare("INSERT INTO users VALUES(?, ?, ?, ?, ?, ?)");
    for (const r of db
      .prepare(
        "SELECT id, salon_id, name, email, role, created_at FROM users WHERE salon_id = ?"
      )
      .all(salonId) as Array<Record<string, unknown>>) {
      insUser.run(
        Number(r.id),
        Number(r.salon_id),
        String(r.name),
        String(r.email),
        String(r.role),
        String(r.created_at)
      );
    }

    const insSvc = out.prepare(
      "INSERT INTO services VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const r of db
      .prepare("SELECT * FROM services WHERE salon_id = ?")
      .all(salonId) as Array<Record<string, unknown>>) {
      insSvc.run(
        Number(r.id),
        Number(r.salon_id),
        String(r.name),
        String(r.description ?? ""),
        Number(r.price),
        Number(r.duration_minutes),
        Number(r.capacity),
        Number(r.active)
      );
    }

    const insB = out.prepare(
      "INSERT INTO bookings VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const r of db
      .prepare("SELECT * FROM bookings WHERE salon_id = ?")
      .all(salonId) as Array<Record<string, unknown>>) {
      insB.run(
        Number(r.id),
        Number(r.salon_id),
        String(r.customer_name ?? ""),
        r.user_id !== null ? Number(r.user_id) : null,
        String(r.starts_at ?? r.start_at ?? ""),
        String(r.ends_at ?? r.end_at ?? ""),
        Number(r.duration_minutes ?? 0),
        Number(r.total_price),
        String(r.status),
        String(r.notes ?? ""),
        r.google_event_id ? String(r.google_event_id) : null,
        String(r.created_at)
      );
    }

    const insBs = out.prepare(
      "INSERT INTO booking_services VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const r of db
      .prepare(
        "SELECT bs.* FROM booking_services bs JOIN bookings b ON b.id = bs.booking_id WHERE b.salon_id = ?"
      )
      .all(salonId) as Array<Record<string, unknown>>) {
      insBs.run(
        Number(r.id),
        Number(r.booking_id),
        r.service_id !== null ? Number(r.service_id) : null,
        String(r.start_at ?? ""),
        String(r.end_at ?? ""),
        Number(r.price),
        Number(r.duration_minutes),
        String(r.service_name ?? "")
      );
    }

    const insHist = out.prepare(
      "INSERT INTO booking_history VALUES(?, ?, ?, ?, ?, ?, ?)"
    );
    for (const r of db
      .prepare(
        "SELECT h.* FROM booking_history h JOIN bookings b ON b.id = h.booking_id WHERE b.salon_id = ?"
      )
      .all(salonId) as Array<Record<string, unknown>>) {
      insHist.run(
        Number(r.id),
        Number(r.booking_id),
        String(r.action ?? ""),
        String(r.details ?? ""),
        String(r.created_at),
        r.actor_id !== null ? Number(r.actor_id) : null,
        String(r.event ?? "")
      );
    }

    const insInv = out.prepare(
      "INSERT INTO inventory VALUES(?, ?, ?, ?, ?, ?, ?, ?)"
    );
    for (const r of db
      .prepare("SELECT * FROM inventory WHERE salon_id = ?")
      .all(salonId) as Array<Record<string, unknown>>) {
      insInv.run(
        Number(r.id),
        Number(r.salon_id),
        String(r.name),
        String(r.sku ?? ""),
        Number(r.quantity),
        String(r.unit),
        Number(r.min_quantity),
        String(r.updated_at)
      );
    }
  } finally {
    out.close();
  }
  return tempPath;
}

export function getAdminDailyCalendarData(
  selectedDateInput?: string,
  salonId = 1
) {
  const today = getSalonNowParts(salonId).date;
  const selectedDate =
    selectedDateInput && /^\d{4}-\d{2}-\d{2}$/.test(selectedDateInput)
      ? selectedDateInput
      : today;

  const baseDate = parseWallClockDateTime(`${selectedDate}T00:00`)!;
  const prevDate = formatDateOnly(new Date(baseDate.getTime() - 86_400_000));
  const nextDate = formatDateOnly(new Date(baseDate.getTime() + 86_400_000));

  const dayLabelsShort = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];
  const weekDays = [];
  for (let offset = -3; offset <= 3; offset++) {
    const d = new Date(baseDate.getTime() + offset * 86_400_000);
    const iso = formatDateOnly(d);
    const cntRow = db
      .prepare(
        "SELECT COUNT(*) AS n FROM bookings WHERE salon_id = ? AND date(COALESCE(starts_at, start_at)) = ? AND status = 'confirmed'"
      )
      .get(salonId, iso) as { n: number };
    weekDays.push({
      date: iso,
      dayNum: iso.slice(8, 10),
      dayName: dayLabelsShort[d.getDay()],
      confirmedCount: cntRow.n,
      isSelected: iso === selectedDate,
      isToday: iso === today,
    });
  }

  const rawDayBookings = db
    .prepare(
      `SELECT b.*, COALESCE(u.name, b.customer_name) AS resolved_name,
       u.email AS resolved_email,
       GROUP_CONCAT(COALESCE(bs.service_name, s.name), ', ') AS service_names
       FROM bookings b
       LEFT JOIN users u ON u.id = b.user_id
       LEFT JOIN booking_services bs ON bs.booking_id = b.id
       LEFT JOIN services s ON s.id = bs.service_id
       WHERE b.salon_id = ? AND date(COALESCE(b.starts_at, b.start_at)) = ?
       GROUP BY b.id
       ORDER BY COALESCE(b.starts_at, b.start_at) ASC`
    )
    .all(salonId, selectedDate) as Array<Record<string, unknown>>;

  const dayBookings = rawDayBookings.map((r) => ({
    ...mapBooking(r),
    customerName: String(r.resolved_name ?? r.customer_name ?? ""),
    email: String(r.resolved_email ?? ""),
    serviceNames: String(r.service_names ?? ""),
  }));

  const openingTime = getSetting("opening_time", "09:00", salonId);
  const closingTime = getSetting("closing_time", "21:00", salonId);
  const openHour = Number(openingTime.slice(0, 2)) || 9;
  const closeHour = Number(closingTime.slice(0, 2)) || 21;
  const maxConcurrent = Number(getSetting("max_concurrent", "3", salonId));

  const hourlySlots: Array<{
    hourLabel: string;
    activeCount: number;
    maxConcurrent: number;
    bookings: typeof dayBookings;
  }> = [];

  for (let h = openHour; h < closeHour; h++) {
    const slotStart = `${selectedDate}T${pad2(h)}:00`;
    const slotEnd = `${selectedDate}T${pad2(h + 1)}:00`;
    const overlapping = dayBookings.filter(
      (b) =>
        b.status === "confirmed" &&
        b.startsAt < slotEnd &&
        b.endsAt > slotStart
    );
    hourlySlots.push({
      hourLabel: `${pad2(h)}:00`,
      activeCount: overlapping.length,
      maxConcurrent,
      bookings: overlapping,
    });
  }

  return {
    selectedDate,
    today,
    prevDate,
    nextDate,
    weekDays,
    dayBookings,
    hourlySlots,
    openingTime,
    closingTime,
    maxConcurrent,
  };
}

export function getCustomerPortalData(userId: number, salonId = 1) {
  const now = getSalonNowParts(salonId).isoMinutes;
  const rawRows = db
    .prepare(
      `SELECT b.*,
       GROUP_CONCAT(COALESCE(bs.service_name, s.name), ', ') AS service_names
       FROM bookings b
       LEFT JOIN booking_services bs ON bs.booking_id = b.id
       LEFT JOIN services s ON s.id = bs.service_id
       WHERE b.user_id = ? AND b.salon_id = ?
       GROUP BY b.id
       ORDER BY COALESCE(b.starts_at, b.start_at) DESC`
    )
    .all(userId, salonId) as Array<Record<string, unknown>>;

  const enriched = rawRows.map((r) => ({
    ...mapBooking(r),
    serviceNames: String(r.service_names ?? ""),
  }));

  const upcomingAppointments = enriched
    .filter((b) => b.status === "confirmed" && b.startsAt >= now)
    .slice()
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));

  const pastBookings = enriched.filter(
    (b) => b.status === "cancelled" || b.startsAt < now
  );

  return {
    upcomingAppointments,
    pastBookings,
    stats: {
      total: enriched.length,
      upcoming: upcomingAppointments.length,
      past: pastBookings.length,
      cancelled: enriched.filter((b) => b.status === "cancelled").length,
    },
  };
}

export function getOrCreateSessionSecret(): string {
  const envSecret = process.env.CHANGE_A_LOT_SECRET?.trim();
  if (envSecret) return envSecret;
  const existing = getSetting("_session_secret", "");
  if (existing) return existing;
  const generated = crypto.randomBytes(32).toString("hex");
  setSetting("_session_secret", generated);
  return generated;
}

export interface SessionRecord {
  userId?: number;
  activeSalonId?: number;
  guestBookingIds?: number[];
  csrf?: string;
  flashes?: string[];
}

export function getSessionData(sid: string): SessionRecord | null {
  const nowMs = Date.now();
  const row = db
    .prepare("SELECT data, expires_at FROM sessions WHERE sid = ?")
    .get(sid) as { data: string; expires_at: number } | undefined;
  if (!row) return null;
  if (row.expires_at <= nowMs) {
    db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
    return null;
  }
  try {
    return JSON.parse(row.data) as SessionRecord;
  } catch {
    return null;
  }
}

export function saveSessionData(
  sid: string,
  data: SessionRecord,
  ttlMs = 7 * 24 * 60 * 60 * 1000
): void {
  const expiresAt = Date.now() + ttlMs;
  db.prepare(
    "INSERT INTO sessions(sid, data, expires_at) VALUES(?, ?, ?) ON CONFLICT(sid) DO UPDATE SET data = excluded.data, expires_at = excluded.expires_at"
  ).run(sid, JSON.stringify(data), expiresAt);
}

export function deleteSessionData(sid: string): void {
  db.prepare("DELETE FROM sessions WHERE sid = ?").run(sid);
}

export function getAllUsers(
  salonId = 1
): Array<Omit<User, "passwordHash">> {
  const rows = db
    .prepare(
      "SELECT id, salon_id, name, email, role, created_at FROM users WHERE salon_id = ? ORDER BY id ASC"
    )
    .all(salonId) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.id),
    salonId: Number(r.salon_id ?? salonId),
    name: String(r.name),
    email: String(r.email),
    role: r.role === "admin" ? "admin" : "customer",
    createdAt: String(r.created_at),
  }));
}

export function updateUserRole(
  userId: number,
  role: "customer" | "admin",
  salonId = 1
): { ok: boolean; reason?: string } {
  const user = findUserById(userId);
  if (!user || user.salonId !== salonId) {
    return { ok: false, reason: "Akun tidak ditemukan di salon ini." };
  }
  if (user.role === "admin" && role === "customer") {
    const adminCount = (
      db
        .prepare(
          "SELECT COUNT(*) AS cnt FROM users WHERE salon_id = ? AND role = 'admin'"
        )
        .get(salonId) as { cnt: number }
    ).cnt;
    if (adminCount <= 1) {
      return {
        ok: false,
        reason: "Minimal harus ada satu akun Admin aktif di salon ini.",
      };
    }
  }
  db.prepare("UPDATE users SET role = ? WHERE id = ? AND salon_id = ?").run(
    role,
    userId,
    salonId
  );
  return { ok: true };
}
