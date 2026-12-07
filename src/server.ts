import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { NextFunction, Request, Response } from "express";
import bcrypt from "bcryptjs";
import {
  Salon,
  Service,
  SessionRecord,
  cancelBooking,
  checkBookingAvailability,
  createBooking,
  createSalonWorkspace,
  createService,
  createUser,
  deleteInventory,
  deleteService,
  deleteSessionData,
  exportSalonSqliteBackup,
  findUserByEmail,
  findUserById,
  formatDisplayDateTime,
  formatIsoMinutes,
  getActiveServices,
  getAdminDailyCalendarData,
  getAdminDashboardData,
  getAllConfirmedBookings,
  getAllServices,
  getAllUsers,
  getBookingDetails,
  getCustomerPortalData,
  getDefaultSalon,
  getDurationConfig,
  getExportRows,
  getInventory,
  getOrCreateSessionSecret,
  getSalonById,
  getSalonByInviteToken,
  getSalonBySlug,
  getSalonNowParts,
  getSessionData,
  getSetting,
  getSqliteInspectorData,
  hasAdminUser,
  initDb,
  isAvailable,
  parseWallClockDateTime,
  rupiah,
  saveSessionData,
  setBookingGoogleEventId,
  setSetting,
  updateBookingDuration,
  updateSalonLinkSettings,
  updateService,
  updateUserRole,
  upsertInventory,
} from "./db.js";

interface AppSessionState {
  sid: string;
  data: SessionRecord;
}

declare global {
  namespace Express {
    interface Request {
      appSession?: AppSessionState;
    }
  }
}

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
];

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

const firebaseConfigPath = path.join(ROOT_DIR, "firebase-applet-config.json");
let firebaseWebConfig: Record<string, string> | null = null;
if (fs.existsSync(firebaseConfigPath)) {
  try {
    const raw = JSON.parse(fs.readFileSync(firebaseConfigPath, "utf-8"));
    firebaseWebConfig = {
      apiKey: String(raw.apiKey ?? ""),
      authDomain: String(raw.authDomain ?? ""),
      projectId: String(raw.projectId ?? ""),
      storageBucket: String(raw.storageBucket ?? ""),
      messagingSenderId: String(raw.messagingSenderId ?? ""),
      appId: String(raw.appId ?? ""),
    };
  } catch {
    firebaseWebConfig = null;
  }
}

initDb();
const SESSION_SECRET = getOrCreateSessionSecret();

const app = express();
app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(ROOT_DIR, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());

function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      out[key] = decodeURIComponent(val);
    } catch {
      out[key] = val;
    }
  }
  return out;
}

function signSid(sid: string): string {
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(sid)
    .digest("base64url");
  return `${sid}.${sig}`;
}

function verifySignedSid(raw: string | undefined): string | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const sid = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(sid)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return sid;
}

function setSessionCookie(
  req: Request,
  res: Response,
  sid: string,
  maxAgeSeconds = 604800
): void {
  const forwardedProto = (req.get("x-forwarded-proto") || "")
    .split(",")[0]
    .trim()
    .toLowerCase();
  const isHttps =
    req.secure ||
    forwardedProto === "https" ||
    process.env.CHANGE_A_LOT_COOKIE_SECURE === "1";
  const parts = [
    `cal_sid=${encodeURIComponent(signSid(sid))}`,
    "Path=/",
    "HttpOnly",
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isHttps) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.setHeader("Set-Cookie", parts.join("; "));
}

function generateSignedCsrf(): string {
  const nonce = crypto.randomBytes(16).toString("base64url");
  const ts = Math.floor(Date.now() / 1000).toString(36);
  const payload = `${nonce}.${ts}`;
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function isValidSignedCsrf(token: string): boolean {
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [nonce, tsStr, sig] = parts;
  if (!nonce || !tsStr || !sig) return false;
  const ts = parseInt(tsStr, 36);
  const nowSec = Math.floor(Date.now() / 1000);
  if (Number.isNaN(ts) || nowSec - ts > 86400 || ts - nowSec > 300) {
    return false;
  }
  const expectedSig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`${nonce}.${tsStr}`)
    .digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function persistSession(req: Request, res: Response): void {
  const state = req.appSession;
  if (!state) return;
  saveSessionData(state.sid, state.data);
  setSessionCookie(req, res, state.sid);
}

function rotateSession(
  req: Request,
  res: Response,
  userId: number,
  activeSalonId?: number
): void {
  if (req.appSession) {
    deleteSessionData(req.appSession.sid);
  }
  const newSid = crypto.randomBytes(24).toString("base64url");
  const data: SessionRecord = {
    userId,
    activeSalonId,
    csrf: generateSignedCsrf(),
    flashes: [],
  };
  req.appSession = { sid: newSid, data };
  persistSession(req, res);
}

function clearSession(req: Request, res: Response): void {
  if (req.appSession) {
    deleteSessionData(req.appSession.sid);
  }
  const newSid = crypto.randomBytes(24).toString("base64url");
  req.appSession = {
    sid: newSid,
    data: { csrf: generateSignedCsrf(), flashes: [] },
  };
  setSessionCookie(req, res, newSid, 0);
}

app.use((req: Request, res: Response, next: NextFunction) => {
  const cookies = parseCookies(req.headers.cookie);
  const sidFromCookie = verifySignedSid(cookies.cal_sid);
  const existingData = sidFromCookie ? getSessionData(sidFromCookie) : null;

  if (sidFromCookie && existingData) {
    req.appSession = { sid: sidFromCookie, data: existingData };
  } else {
    const newSid = crypto.randomBytes(24).toString("base64url");
    const newData: SessionRecord = {
      csrf: generateSignedCsrf(),
      flashes: [],
    };
    req.appSession = { sid: newSid, data: newData };
    saveSessionData(newSid, newData);
    setSessionCookie(req, res, newSid);
  }
  next();
});

function flash(req: Request, message: string): void {
  if (!req.appSession) return;
  if (!req.appSession.data.flashes) {
    req.appSession.data.flashes = [];
  }
  req.appSession.data.flashes.push(message);
  saveSessionData(req.appSession.sid, req.appSession.data);
}

function consumeFlashes(req: Request): string[] {
  if (!req.appSession) return [];
  const messages = req.appSession.data.flashes ?? [];
  if (messages.length > 0) {
    req.appSession.data.flashes = [];
    saveSessionData(req.appSession.sid, req.appSession.data);
  }
  return messages;
}

function ensureCsrf(req: Request): string {
  if (!req.appSession) return generateSignedCsrf();
  if (!req.appSession.data.csrf) {
    req.appSession.data.csrf = generateSignedCsrf();
    saveSessionData(req.appSession.sid, req.appSession.data);
  }
  return req.appSession.data.csrf;
}

function currentUser(req: Request) {
  const uid = req.appSession?.data.userId;
  return uid ? findUserById(uid) ?? null : null;
}

function getBaseOrigin(req: Request): string {
  const proto = (req.get("x-forwarded-proto") || req.protocol || "https")
    .split(",")[0]
    .trim();
  const host = (
    req.get("x-forwarded-host") ||
    req.get("host") ||
    "localhost:3000"
  )
    .split(",")[0]
    .trim();
  return `${proto}://${host}`;
}

function getSharedAppOrigin(req: Request): string {
  return getBaseOrigin(req).replace("://ais-dev-", "://ais-pre-");
}

function signBookingAccessToken(bookingId: number): string {
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`bk:${bookingId}`)
    .digest("base64url");
  return `${bookingId}.${sig}`;
}

function isValidBookingAccessToken(bookingId: number, rawToken: unknown): boolean {
  const raw = typeof rawToken === "string" ? rawToken.trim() : "";
  if (!raw) return false;
  const expected = signBookingAccessToken(bookingId);
  const a = Buffer.from(raw);
  const b = Buffer.from(expected);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function safeNextPath(raw: unknown, fallback: string): string {
  const val = typeof raw === "string" ? raw.trim() : "";
  if (val.startsWith("/") && !val.startsWith("//")) {
    return val;
  }
  return fallback;
}

function getEffectiveSalon(req: Request): Salon {
  const user = currentUser(req);
  if (user) {
    return getSalonById(user.salonId) ?? getDefaultSalon();
  }
  const activeId = req.appSession?.data.activeSalonId;
  if (activeId) {
    const found = getSalonById(activeId);
    if (found) return found;
  }
  return getDefaultSalon();
}

app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === "POST" || req.method === "DELETE") {
    const token = String(
      req.body?._csrf ?? req.headers["x-csrf-token"] ?? ""
    );
    const expected = req.appSession?.data.csrf ?? "";
    const tokenBuf = Buffer.from(token);
    const expectedBuf = Buffer.from(expected);
    const matchesSession =
      Boolean(token) &&
      Boolean(expected) &&
      tokenBuf.length === expectedBuf.length &&
      crypto.timingSafeEqual(tokenBuf, expectedBuf);

    let sameOriginOk = true;
    const origin = req.get("origin");
    if (origin) {
      try {
        const originHost = new URL(origin).host;
        const reqHost = (
          req.get("x-forwarded-host") ||
          req.get("host") ||
          ""
        )
          .split(",")[0]
          .trim();
        if (reqHost && originHost !== reqHost) {
          sameOriginOk = false;
        }
      } catch {
        sameOriginOk = false;
      }
    }

    const validSigned = sameOriginOk && isValidSignedCsrf(token);

    if (!matchesSession && !validSigned) {
      if (req.path.startsWith("/api/")) {
        res
          .status(400)
          .json({ error: "Token sesi tidak valid. Muat ulang halaman." });
        return;
      }
      flash(req, "Token formulir kedaluwarsa, silakan coba lagi.");
      res.redirect(req.get("referer") || "/login");
      return;
    }
  }
  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  const user = currentUser(req);
  const activeSalon = getEffectiveSalon(req);
  res.locals.user = user;
  res.locals.activeSalon = activeSalon;
  res.locals.salon = activeSalon.name;
  res.locals.csrf_token = ensureCsrf(req);
  res.locals.rupiah = rupiah;
  res.locals.messages = req.method === "GET" ? consumeFlashes(req) : [];
  res.locals.firebaseConfig = firebaseWebConfig;
  res.locals.calendarScopes = GOOGLE_CALENDAR_SCOPES;
  res.locals.hasAdmin = hasAdminUser();
  res.locals.baseOrigin = getBaseOrigin(req);
  next();
});

function loginRequired(req: Request, res: Response, next: NextFunction) {
  if (!currentUser(req)) {
    if (req.path.startsWith("/api/")) {
      res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
      return;
    }
    const activeSalon = getEffectiveSalon(req);
    flash(req, "Silakan masuk terlebih dahulu.");
    const loginPath =
      activeSalon.id !== 1 ? `/s/${activeSalon.slug}/login` : "/login";
    res.redirect(`${loginPath}?next=${encodeURIComponent(req.path)}`);
    return;
  }
  next();
}

function adminRequired(req: Request, res: Response, next: NextFunction) {
  const user = currentUser(req);
  if (!user) {
    flash(
      req,
      "Silakan masuk menggunakan akun Admin untuk mengakses Jalur Admin."
    );
    res.redirect("/admin/login");
    return;
  }
  if (user.role !== "admin") {
    res.status(403).render("forbidden", {
      title: "Akses Ditolak",
      reason: "Halaman ini hanya dapat diakses oleh Administrator salon.",
    });
    return;
  }
  next();
}

// ---------- Landing & Public Routes ----------

app.get("/", (_req, res) => {
  res.render("landing");
});

app.get("/landing", (_req, res) => {
  res.redirect("/");
});

app.get("/catalog", (req, res) => {
  const activeSalon = getEffectiveSalon(req);
  const services = getActiveServices(activeSalon.id);
  res.render("catalog", { title: "Katalog layanan", services });
});

app.get("/dashboard", loginRequired, (req, res) => {
  const user = currentUser(req)!;
  if (user.role === "admin") {
    res.redirect("/admin");
    return;
  }
  res.redirect("/my-bookings");
});

// ---------- Per-Salon Customer Links (/s/:slug and /join/:token) ----------

app.get("/join/:token", (req, res) => {
  const salon = getSalonByInviteToken(String(req.params.token ?? ""));
  if (!salon) {
    res.status(404).render("forbidden", {
      title: "Link Salon Tidak Valid",
      eyebrow: "404 · LINK TIDAK DITEMUKAN",
      heading: "Link undangan salon tidak ditemukan di server ini",
      reason:
        "Link undangan salon tidak ditemukan, sudah diperbarui Admin, atau dibuat di server/mode lain (misalnya Preview vs Shared). Minta link terbaru dari Admin salon Anda atau daftarkan salon di server ini.",
      showSalonNotFoundHelp: true,
    });
    return;
  }
  if (!currentUser(req) && req.appSession) {
    req.appSession.data.activeSalonId = salon.id;
    saveSessionData(req.appSession.sid, req.appSession.data);
  }
  res.redirect(`/s/${salon.slug}`);
});

function renderSalonPortal(req: Request, res: Response, salon: Salon) {
  const user = currentUser(req);
  if (!user && req.appSession) {
    req.appSession.data.activeSalonId = salon.id;
    saveSessionData(req.appSession.sid, req.appSession.data);
  }

  const services = getActiveServices(salon.id);
  const durationConfig = getDurationConfig(salon.id);
  const openDayIndices = getSetting("open_days", "0,1,2,3,4,5,6", salon.id)
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 6);
  const openDayNames = openDayIndices.map((i) => DAY_LABELS[i]).join(", ");

  const altParam = String(req.query?.alts ?? "").trim();
  const alternativeSlots = altParam
    ? altParam
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s))
    : [];

  const prefillStartsAt =
    typeof req.query?.starts_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(req.query.starts_at.trim())
      ? req.query.starts_at.trim()
      : "";

  const preselectServiceId = /^\d+$/.test(String(req.query?.service_id ?? ""))
    ? Number(req.query.service_id)
    : null;

  res.render("salon_portal", {
    title: `Booking · ${salon.name}`,
    targetSalon: salon,
    salon: salon.name,
    services,
    durationConfig,
    openingTime: getSetting("opening_time", "09:00", salon.id),
    closingTime: getSetting("closing_time", "21:00", salon.id),
    maxConcurrent: getSetting("max_concurrent", "3", salon.id),
    openDayNames,
    alternativeSlots,
    prefillStartsAt,
    preselectServiceId,
    salonNowIso: getSalonNowParts(salon.id).isoMinutes,
    wrongSalonLoggedIn: Boolean(user && user.salonId !== salon.id),
  });
}

app.get("/s/:slug", (req, res) => {
  const slug = String(req.params.slug ?? "");
  const salon = getSalonBySlug(slug);
  if (!salon) {
    res.status(404).render("forbidden", {
      title: "Salon Tidak Ditemukan",
      eyebrow: "404 · SALON TIDAK DITEMUKAN",
      heading: `Salon "${slug}" belum ada di server ini`,
      reason:
        "Link salon tidak ditemukan di server yang sedang dibuka (bisa terjadi jika salon dibuat di mode Preview sementara link dibuka di Shared App, atau server baru di-reset). Anda bisa langsung booking di salon utama atau daftarkan salon di server ini.",
      showSalonNotFoundHelp: true,
    });
    return;
  }
  renderSalonPortal(req, res, salon);
});

app.get("/s/:slug/catalog", (req, res) => {
  res.redirect(`/s/${encodeURIComponent(String(req.params.slug ?? ""))}`);
});

app.get("/s/:slug/book", (req, res) => {
  const slug = String(req.params.slug ?? "");
  const salon = getSalonBySlug(slug);
  if (!salon) {
    res.status(404).render("forbidden", {
      title: "Salon Tidak Ditemukan",
      eyebrow: "404 · SALON TIDAK DITEMUKAN",
      heading: `Salon "${slug}" belum ada di server ini`,
      reason:
        "Link salon tidak ditemukan di server yang sedang dibuka. Anda bisa membuka salon utama atau daftarkan salon di server ini.",
      showSalonNotFoundHelp: true,
    });
    return;
  }
  const user = currentUser(req);
  if (user && user.salonId !== salon.id) {
    res.status(403).render("forbidden", {
      title: "Salah Server Salon",
      reason: `Akun Anda terdaftar di salon lain, bukan di ${salon.name}. Keluar terlebih dahulu jika ingin booking di ${salon.name}.`,
    });
    return;
  }
  if (!user && req.appSession) {
    req.appSession.data.activeSalonId = salon.id;
    saveSessionData(req.appSession.sid, req.appSession.data);
  }
  renderSalonPortal(req, res, salon);
});

app.post("/s/:slug/book", (req, res) => {
  const salon = getSalonBySlug(String(req.params.slug ?? ""));
  if (!salon) {
    res.status(404).send("Salon not found");
    return;
  }

  let user = currentUser(req);
  if (user && user.salonId !== salon.id) {
    res.status(403).render("forbidden", {
      title: "Salah Server Salon",
      reason: `Akun Anda terdaftar di salon lain, bukan di ${salon.name}. Keluar terlebih dahulu untuk booking di ${salon.name}.`,
    });
    return;
  }

  const startsAtRaw = String(req.body?.starts_at ?? "").trim();
  const redirectBackWithInputs = (extraQuery = "") => {
    const qs = extraQuery ? `?${extraQuery}` : "";
    res.redirect(`/s/${salon.slug}${qs}`);
  };

  let guestName = "";
  let guestPhone = "";

  if (!user) {
    const authMode = String(req.body?.auth_mode ?? "guest").trim();
    const email = String(req.body?.email ?? "").trim().toLowerCase();
    const password = String(req.body?.password ?? "");

    if (authMode === "login") {
      const found = findUserByEmail(email);
      if (!found || !bcrypt.compareSync(password, found.passwordHash)) {
        flash(req, "PERINGATAN: Email atau kata sandi salah. Periksa kembali akun Anda.");
        redirectBackWithInputs(
          startsAtRaw ? `starts_at=${encodeURIComponent(startsAtRaw)}` : ""
        );
        return;
      }
      if (found.salonId !== salon.id) {
        const ownSalon = getSalonById(found.salonId);
        flash(
          req,
          `PERINGATAN: Akun Anda terdaftar di "${ownSalon?.name ?? "salon lain"}", bukan di "${salon.name}". Gunakan link khusus salon Anda.`
        );
        redirectBackWithInputs();
        return;
      }
      user = found;
      rotateSession(req, res, user.id, salon.id);
    } else if (authMode === "register") {
      const customerName = String(req.body?.customer_name ?? "").trim();
      if (!customerName || !email.includes("@") || password.length < 8) {
        flash(
          req,
          "PERINGATAN: Isi nama lengkap, email valid, dan kata sandi minimal 8 karakter untuk mendaftar & booking."
        );
        redirectBackWithInputs(
          startsAtRaw ? `starts_at=${encodeURIComponent(startsAtRaw)}` : ""
        );
        return;
      }
      try {
        user = createUser(customerName, email, password, "customer", salon.id);
        rotateSession(req, res, user.id, salon.id);
      } catch {
        flash(
          req,
          "PERINGATAN: Email sudah terdaftar. Gunakan tab 'Masuk Akun' atau 'Booking Cepat (Tanpa Daftar)'."
        );
        redirectBackWithInputs(
          startsAtRaw ? `starts_at=${encodeURIComponent(startsAtRaw)}` : ""
        );
        return;
      }
    } else {
      guestName = String(req.body?.customer_name ?? "").trim();
      guestPhone = String(req.body?.phone ?? "").trim();
      if (!guestName) {
        flash(
          req,
          "PERINGATAN: Isi nama Anda agar Admin salon mengenali reservasi Anda."
        );
        redirectBackWithInputs(
          startsAtRaw ? `starts_at=${encodeURIComponent(startsAtRaw)}` : ""
        );
        return;
      }
    }
  }

  const rawIds = req.body?.service_ids;
  const idList = Array.isArray(rawIds)
    ? rawIds
    : rawIds !== undefined
      ? [rawIds]
      : [];
  const ids = Array.from(
    new Set(
      idList
        .map((x) => String(x).trim())
        .filter((x) => /^\d+$/.test(x))
        .map((x) => Number(x))
    )
  );

  if (ids.length === 0) {
    flash(req, "PERINGATAN: Pilih minimal satu layanan salon terlebih dahulu.");
    redirectBackWithInputs(
      startsAtRaw ? `starts_at=${encodeURIComponent(startsAtRaw)}` : ""
    );
    return;
  }

  const active = getActiveServices(salon.id);
  const chosen: Service[] = [];
  for (const sid of ids) {
    const found = active.find((s) => s.id === sid);
    if (found) chosen.push(found);
  }
  if (chosen.length !== ids.length) {
    flash(req, "PERINGATAN: Ada layanan yang tidak tersedia di salon ini.");
    redirectBackWithInputs();
    return;
  }

  const durCfg = getDurationConfig(salon.id);
  const baseDuration = chosen.reduce((sum, s) => sum + s.durationMinutes, 0);
  const durationRaw = String(req.body?.duration_minutes ?? "").trim();
  const duration = durCfg.allowCustomDuration
    ? durationRaw
      ? Number(durationRaw)
      : baseDuration
    : baseDuration;

  const start = parseWallClockDateTime(startsAtRaw);
  if (!Number.isInteger(duration) || !start) {
    flash(req, "PERINGATAN: Tanggal, waktu, atau durasi tidak valid.");
    redirectBackWithInputs();
    return;
  }

  if (duration < durCfg.minDuration || duration > durCfg.maxDuration) {
    flash(
      req,
      `PERINGATAN: Durasi booking harus ${durCfg.minDuration}–${durCfg.maxDuration} menit.`
    );
    redirectBackWithInputs(
      `starts_at=${encodeURIComponent(formatIsoMinutes(start))}`
    );
    return;
  }

  const salonNow = getSalonNowParts(salon.id);
  const startIso = formatIsoMinutes(start);
  if (startIso <= salonNow.isoMinutes) {
    const availPast = checkBookingAvailability({
      salonId: salon.id,
      startsAt: startIso,
      durationMinutes: duration,
      serviceIds: ids,
    });
    const altIso = availPast.alternatives.join(",");
    flash(
      req,
      `PERINGATAN: Pilih waktu di masa mendatang (waktu salon saat ini: ${salonNow.isoMinutes.replace("T", " ")}).`
    );
    redirectBackWithInputs(
      altIso
        ? `alts=${encodeURIComponent(altIso)}&starts_at=${encodeURIComponent(startIso)}`
        : `starts_at=${encodeURIComponent(startIso)}`
    );
    return;
  }

  const end = new Date(start.getTime() + duration * 60_000);
  const check = isAvailable(start, end, ids, undefined, salon.id);
  if (!check.ok) {
    const detailed = checkBookingAvailability({
      salonId: salon.id,
      startsAt: startIso,
      durationMinutes: duration,
      serviceIds: ids,
    });
    const altDates = detailed.alternatives
      .map((s) => parseWallClockDateTime(s))
      .filter((d): d is Date => d !== null);
    const suggestion =
      altDates.map(formatDisplayDateTime).join(", ") ||
      "Tidak ada slot dalam 14 hari berikutnya.";
    const altIso = detailed.alternatives.join(",");
    flash(req, `${detailed.reason} Alternatif tersedia: ${suggestion}`);
    redirectBackWithInputs(
      altIso
        ? `alts=${encodeURIComponent(altIso)}&starts_at=${encodeURIComponent(startIso)}`
        : `starts_at=${encodeURIComponent(startIso)}`
    );
    return;
  }

  const notes = String(req.body?.notes ?? "").trim();
  const booking = createBooking({
    salonId: salon.id,
    customerName: user ? user.name : guestName,
    phone: guestPhone,
    userId: user ? user.id : null,
    start,
    end,
    durationMinutes: duration,
    chosenServices: chosen,
    notes,
  });

  if (!user && req.appSession) {
    const existingIds = req.appSession.data.guestBookingIds ?? [];
    req.appSession.data.guestBookingIds = Array.from(
      new Set([...existingIds, booking.id])
    );
    req.appSession.data.activeSalonId = salon.id;
    persistSession(req, res);
  }

  flash(
    req,
    `Booking #${booking.id} di ${salon.name} berhasil dibuat dan langsung tercatat di sistem Admin.`
  );
  if (!user) {
    const token = signBookingAccessToken(booking.id);
    res.redirect(`/booking/${booking.id}?t=${encodeURIComponent(token)}`);
    return;
  }
  res.redirect(`/booking/${booking.id}`);
});

app.get("/s/:slug/login", (req, res) => {
  const salon = getSalonBySlug(String(req.params.slug ?? ""));
  if (!salon) {
    res.status(404).render("forbidden", {
      title: "Salon Tidak Ditemukan",
      reason: "Alamat salon tidak ditemukan.",
    });
    return;
  }
  const nextPath = safeNextPath(req.query?.next, "/book");
  const user = currentUser(req);
  if (user) {
    if (user.salonId !== salon.id) {
      res.status(403).render("forbidden", {
        title: "Salah Server Salon",
        reason: `Anda sedang masuk ke akun salon lain, bukan ${salon.name}. Keluar terlebih dahulu untuk masuk melalui link ${salon.name}.`,
      });
      return;
    }
    res.redirect(user.role === "admin" ? "/admin" : nextPath);
    return;
  }
  if (req.appSession) {
    req.appSession.data.activeSalonId = salon.id;
    saveSessionData(req.appSession.sid, req.appSession.data);
  }
  res.render("login", {
    title: `Masuk · ${salon.name}`,
    loginPortal: "customer",
    targetSalon: salon,
    salon: salon.name,
    nextPath,
    hideTopFlash: true,
  });
});

app.post("/s/:slug/login", (req, res) => {
  const salon = getSalonBySlug(String(req.params.slug ?? ""));
  if (!salon) {
    res.status(404).send("Salon not found");
    return;
  }
  const nextPath = safeNextPath(req.body?.next ?? req.query?.next, "/book");
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const user = findUserByEmail(email);

  if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
    flash(req, "Email atau kata sandi salah.");
    res.redirect(`/s/${salon.slug}/login?next=${encodeURIComponent(nextPath)}`);
    return;
  }
  if (user.salonId !== salon.id) {
    const ownSalon = getSalonById(user.salonId);
    flash(
      req,
      `PERINGATAN: Akun Anda terdaftar di "${ownSalon?.name ?? "salon lain"}", bukan di "${salon.name}". Gunakan link khusus salon Anda agar tidak salah masuk server.`
    );
    res.redirect(`/s/${salon.slug}/login?next=${encodeURIComponent(nextPath)}`);
    return;
  }

  rotateSession(req, res, user.id, salon.id);
  res.redirect(user.role === "admin" ? "/admin" : nextPath);
});

app.get("/s/:slug/register", (req, res) => {
  const salon = getSalonBySlug(String(req.params.slug ?? ""));
  if (!salon) {
    res.status(404).render("forbidden", {
      title: "Salon Tidak Ditemukan",
      reason: "Alamat salon tidak ditemukan.",
    });
    return;
  }
  const nextPath = safeNextPath(req.query?.next, "/book");
  if (!currentUser(req) && req.appSession) {
    req.appSession.data.activeSalonId = salon.id;
    saveSessionData(req.appSession.sid, req.appSession.data);
  }
  res.render("register", {
    title: `Daftar Pelanggan · ${salon.name}`,
    targetSalon: salon,
    salon: salon.name,
    nextPath,
  });
});

app.post("/s/:slug/register", (req, res) => {
  const salon = getSalonBySlug(String(req.params.slug ?? ""));
  if (!salon) {
    res.status(404).send("Salon not found");
    return;
  }
  const nextPath = safeNextPath(req.body?.next ?? req.query?.next, "/book");
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");

  if (!name || !email.includes("@") || password.length < 8) {
    flash(req, "Isi nama, email valid, dan kata sandi minimal 8 karakter.");
    res.redirect(
      `/s/${salon.slug}/register?next=${encodeURIComponent(nextPath)}`
    );
    return;
  }

  try {
    const user = createUser(name, email, password, "customer", salon.id);
    rotateSession(req, res, user.id, salon.id);
    flash(
      req,
      `Selamat datang di ${salon.name}! Akun Anda terhubung khusus ke salon ini.`
    );
    res.redirect(nextPath);
  } catch {
    flash(req, "Email sudah terdaftar.");
    res.redirect(
      `/s/${salon.slug}/register?next=${encodeURIComponent(nextPath)}`
    );
  }
});

// ---------- Global Customer & Multi-Salon Admin Registration ----------

app.get("/register", (req, res) => {
  const targetSalon = getEffectiveSalon(req);
  res.render("register", {
    title: "Daftar Pelanggan",
    targetSalon,
  });
});

app.post("/register", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const salonSlugInput = String(req.body?.salon_slug ?? "").trim().toLowerCase();

  let targetSalon = getEffectiveSalon(req);
  if (salonSlugInput) {
    const foundBySlug = getSalonBySlug(salonSlugInput);
    if (!foundBySlug) {
      flash(
        req,
        `PERINGATAN: Kode/slug salon "${salonSlugInput}" tidak ditemukan. Periksa kembali link dari Admin salon Anda.`
      );
      res.redirect("/register");
      return;
    }
    targetSalon = foundBySlug;
  }

  if (!name || !email.includes("@") || password.length < 8) {
    flash(req, "Isi nama, email valid, dan kata sandi minimal 8 karakter.");
    res.redirect("/register");
    return;
  }

  try {
    const user = createUser(name, email, password, "customer", targetSalon.id);
    rotateSession(req, res, user.id, targetSalon.id);
    res.redirect("/my-bookings");
  } catch {
    flash(req, "Email sudah terdaftar.");
    res.redirect("/register");
  }
});

app.get("/admin/register", (req, res) => {
  const user = currentUser(req);
  if (user?.role === "admin") {
    res.redirect("/admin");
    return;
  }
  res.render("register_salon", {
    title: "Daftarkan Salon / Perusahaan Baru",
    hideTopFlash: true,
  });
});

app.get("/register-salon", (_req, res) => {
  res.redirect("/admin/register");
});

app.post("/admin/register", (req, res) => {
  const salonName = String(req.body?.salon_name ?? "").trim();
  const desiredSlug = String(req.body?.desired_slug ?? "").trim();
  const adminName = String(req.body?.admin_name ?? "").trim();
  const adminEmail = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");

  if (!salonName || !adminName || !adminEmail.includes("@") || password.length < 8) {
    flash(
      req,
      "PERINGATAN: Isi nama salon/perusahaan, nama admin, email valid, dan kata sandi minimal 8 karakter."
    );
    res.redirect("/admin/register");
    return;
  }

  try {
    const { salon, admin } = createSalonWorkspace({
      salonName,
      desiredSlug,
      adminName,
      adminEmail,
      adminPassword: password,
    });
    rotateSession(req, res, admin.id, salon.id);
    flash(
      req,
      `Workspace "${salon.name}" berhasil dibuat! Salin dan bagikan Link Khusus Pelanggan di bawah ini kepada pelanggan Anda.`
    );
    res.redirect("/admin");
  } catch {
    flash(req, "PERINGATAN: Email tersebut sudah terdaftar. Gunakan email lain atau masuk lewat Jalur Admin.");
    res.redirect("/admin/register");
  }
});

// One-time initial admin setup when no admin exists in SQLite yet
app.get("/setup-admin", (req, res) => {
  if (hasAdminUser()) {
    flash(req, "Akun admin sudah tersedia. Silakan masuk.");
    res.redirect("/admin/login");
    return;
  }
  res.render("setup_admin", {
    title: "Setup Admin Pertama",
  });
});

app.post("/setup-admin", (req, res) => {
  if (hasAdminUser()) {
    res.status(403).render("forbidden", {
      title: "Setup Ditutup",
      reason: "Akun administrator sudah pernah dibuat.",
    });
    return;
  }
  const name = String(req.body?.name ?? "Administrator").trim() || "Administrator";
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");

  if (!email.includes("@") || password.length < 8) {
    flash(req, "Isi email admin yang valid dan kata sandi minimal 8 karakter.");
    res.redirect("/setup-admin");
    return;
  }

  try {
    const admin = createUser(name, email, password, "admin", 1);
    rotateSession(req, res, admin.id, 1);
    flash(req, "Akun admin pertama berhasil dibuat di SQLite.");
    res.redirect("/admin");
  } catch {
    flash(req, "Email sudah digunakan.");
    res.redirect("/setup-admin");
  }
});

app.get("/login", (req, res) => {
  if (currentUser(req)) {
    res.redirect("/dashboard");
    return;
  }
  const targetSalon = getEffectiveSalon(req);
  res.render("login", {
    title: "Masuk Jalur Customer",
    loginPortal: "customer",
    targetSalon,
    hideTopFlash: true,
  });
});

app.post("/login", (req, res) => {
  if (currentUser(req)) {
    res.redirect("/dashboard");
    return;
  }
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const user = findUserByEmail(email);

  if (user && bcrypt.compareSync(password, user.passwordHash)) {
    rotateSession(req, res, user.id, user.salonId);
    res.redirect(user.role === "admin" ? "/admin" : "/my-bookings");
    return;
  }

  flash(req, "Email atau kata sandi salah.");
  res.redirect("/login");
});

app.get("/admin/login", (req, res) => {
  const user = currentUser(req);
  if (user) {
    if (user.role === "admin") {
      res.redirect("/admin");
      return;
    }
    res.status(403).render("forbidden", {
      title: "Akses Jalur Admin Ditolak",
      reason:
        "Anda sedang masuk sebagai Customer. Akun Customer tidak dapat mengakses Jalur Admin. Keluar terlebih dahulu jika ingin masuk menggunakan akun Admin.",
    });
    return;
  }
  res.render("login", {
    title: "Masuk Jalur Admin",
    loginPortal: "admin",
    targetSalon: getEffectiveSalon(req),
    hideTopFlash: true,
  });
});

app.post("/admin/login", (req, res) => {
  const existing = currentUser(req);
  if (existing) {
    if (existing.role === "admin") {
      res.redirect("/admin");
      return;
    }
    res.status(403).render("forbidden", {
      title: "Akses Jalur Admin Ditolak",
      reason: "Akun Customer tidak dapat masuk ke Jalur Admin.",
    });
    return;
  }

  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const user = findUserByEmail(email);

  if (!user || !bcrypt.compareSync(password, user.passwordHash)) {
    flash(req, "Email atau kata sandi admin salah.");
    res.redirect("/admin/login");
    return;
  }

  if (user.role !== "admin") {
    flash(
      req,
      "Akun ini terdaftar sebagai Customer dan tidak dapat masuk ke Jalur Admin."
    );
    res.redirect("/admin/login");
    return;
  }

  rotateSession(req, res, user.id, user.salonId);
  res.redirect("/admin");
});

app.post("/logout", loginRequired, (req, res) => {
  const user = currentUser(req);
  const salon = user ? getSalonById(user.salonId) : null;
  const nextTarget = safeNextPath(req.body?.next, "");
  clearSession(req, res);
  if (nextTarget) {
    res.redirect(nextTarget);
    return;
  }
  if (salon && salon.id !== 1) {
    res.redirect(`/s/${salon.slug}`);
    return;
  }
  res.redirect("/");
});

// ---------- Customer Path (Scoped to User's Salon; Accessible by Customers AND Admins of that Salon) ----------

const DAY_LABELS = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];

app.get("/api/availability", (req, res) => {
  const user = currentUser(req);
  const reqSlug =
    typeof req.query?.salon_slug === "string" ? req.query.salon_slug.trim() : "";
  const slugSalon = reqSlug ? getSalonBySlug(reqSlug) : undefined;
  const salonId = user
    ? user.salonId
    : slugSalon
      ? slugSalon.id
      : getEffectiveSalon(req).id;
  const startsAt =
    typeof req.query?.starts_at === "string" ? req.query.starts_at.trim() : "";
  const date =
    typeof req.query?.date === "string" ? req.query.date.trim() : "";
  const rawDuration = Number(req.query?.duration_minutes ?? "0");
  const rawServiceIds =
    typeof req.query?.service_ids === "string" ? req.query.service_ids : "";

  const serviceIds = Array.from(
    new Set(
      rawServiceIds
        .split(",")
        .map((x) => x.trim())
        .filter((x) => /^\d+$/.test(x))
        .map((x) => Number(x))
    )
  );

  const active = getActiveServices(salonId);
  const chosenDuration = serviceIds.reduce((sum, id) => {
    const svc = active.find((s) => s.id === id);
    return sum + (svc ? svc.durationMinutes : 0);
  }, 0);

  const durationMinutes =
    Number.isInteger(rawDuration) && rawDuration >= 5
      ? rawDuration
      : chosenDuration > 0
        ? chosenDuration
        : 30;

  const result = checkBookingAvailability({
    salonId,
    startsAt: startsAt || undefined,
    date: date || undefined,
    durationMinutes,
    serviceIds,
  });

  res.json(result);
});

app.get("/book", loginRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const services = getActiveServices(salonId);
  const durationConfig = getDurationConfig(salonId);
  const openDayIndices = getSetting("open_days", "0,1,2,3,4,5,6", salonId)
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 6);
  const openDayNames = openDayIndices.map((i) => DAY_LABELS[i]).join(", ");

  const altParam = String(req.query?.alts ?? "").trim();
  const alternativeSlots = altParam
    ? altParam
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s))
    : [];

  const prefillStartsAt =
    typeof req.query?.starts_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(req.query.starts_at.trim())
      ? req.query.starts_at.trim()
      : "";

  res.render("book", {
    title: "Booking",
    services,
    durationConfig,
    openingTime: getSetting("opening_time", "09:00", salonId),
    closingTime: getSetting("closing_time", "21:00", salonId),
    maxConcurrent: getSetting("max_concurrent", "3", salonId),
    openDayNames,
    alternativeSlots,
    prefillStartsAt,
    salonNowIso: getSalonNowParts(salonId).isoMinutes,
  });
});

app.post("/book", loginRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const rawIds = req.body?.service_ids;
  const idList = Array.isArray(rawIds)
    ? rawIds
    : rawIds !== undefined
      ? [rawIds]
      : [];
  const ids = Array.from(
    new Set(
      idList
        .map((x) => String(x).trim())
        .filter((x) => /^\d+$/.test(x))
        .map((x) => Number(x))
    )
  );

  const returnTo =
    req.body?.return_to === "/my-bookings" ? "/my-bookings" : "/book";
  const startsAtRaw = String(req.body?.starts_at ?? "").trim();

  if (ids.length === 0) {
    flash(req, "PERINGATAN: Pilih minimal satu layanan salon terlebih dahulu.");
    res.redirect(
      startsAtRaw
        ? `${returnTo}?starts_at=${encodeURIComponent(startsAtRaw)}`
        : returnTo
    );
    return;
  }

  const active = getActiveServices(salonId);
  const chosen: Service[] = [];
  for (const sid of ids) {
    const found = active.find((s) => s.id === sid);
    if (found) chosen.push(found);
  }
  if (chosen.length !== ids.length) {
    flash(req, "PERINGATAN: Ada layanan yang tidak tersedia di salon ini.");
    res.redirect(returnTo);
    return;
  }

  const durCfg = getDurationConfig(salonId);
  const baseDuration = chosen.reduce((sum, s) => sum + s.durationMinutes, 0);
  const durationRaw = String(req.body?.duration_minutes ?? "").trim();
  const duration = durCfg.allowCustomDuration
    ? durationRaw
      ? Number(durationRaw)
      : baseDuration
    : baseDuration;

  const start = parseWallClockDateTime(startsAtRaw);

  if (!Number.isInteger(duration) || !start) {
    flash(req, "PERINGATAN: Tanggal, waktu, atau durasi tidak valid.");
    res.redirect(returnTo);
    return;
  }

  if (duration < durCfg.minDuration || duration > durCfg.maxDuration) {
    flash(
      req,
      `PERINGATAN: Durasi booking harus ${durCfg.minDuration}–${durCfg.maxDuration} menit.`
    );
    res.redirect(
      `${returnTo}?starts_at=${encodeURIComponent(formatIsoMinutes(start))}`
    );
    return;
  }

  const salonNow = getSalonNowParts(salonId);
  const startIso = formatIsoMinutes(start);
  if (startIso <= salonNow.isoMinutes) {
    const availPast = checkBookingAvailability({
      salonId,
      startsAt: startIso,
      durationMinutes: duration,
      serviceIds: ids,
    });
    const altIso = availPast.alternatives.join(",");
    flash(
      req,
      `PERINGATAN: Pilih waktu di masa mendatang (waktu salon saat ini: ${salonNow.isoMinutes.replace("T", " ")}).`
    );
    res.redirect(
      altIso
        ? `${returnTo}?alts=${encodeURIComponent(altIso)}&starts_at=${encodeURIComponent(startIso)}`
        : `${returnTo}?starts_at=${encodeURIComponent(startIso)}`
    );
    return;
  }

  const end = new Date(start.getTime() + duration * 60_000);
  const check = isAvailable(start, end, ids, undefined, salonId);
  if (!check.ok) {
    const detailed = checkBookingAvailability({
      salonId,
      startsAt: startIso,
      durationMinutes: duration,
      serviceIds: ids,
    });
    const altDates = detailed.alternatives
      .map((s) => parseWallClockDateTime(s))
      .filter((d): d is Date => d !== null);
    const suggestion =
      altDates.map(formatDisplayDateTime).join(", ") ||
      "Tidak ada slot dalam 14 hari berikutnya.";
    const altIso = detailed.alternatives.join(",");
    flash(req, `${detailed.reason} Alternatif tersedia: ${suggestion}`);
    res.redirect(
      altIso
        ? `${returnTo}?alts=${encodeURIComponent(altIso)}&starts_at=${encodeURIComponent(startIso)}`
        : `${returnTo}?starts_at=${encodeURIComponent(startIso)}`
    );
    return;
  }

  const notes = String(req.body?.notes ?? "").trim();
  const booking = createBooking({
    salonId,
    customerName: user.name,
    userId: user.id,
    start,
    end,
    durationMinutes: duration,
    chosenServices: chosen,
    notes,
  });

  flash(
    req,
    `Booking #${booking.id} berhasil dibuat dan langsung tercatat di sistem Admin.`
  );
  res.redirect(`/booking/${booking.id}`);
});

app.get("/my-bookings", loginRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const portal = getCustomerPortalData(user.id, salonId);
  const services = getActiveServices(salonId);
  const durationConfig = getDurationConfig(salonId);
  const openDayIndices = getSetting("open_days", "0,1,2,3,4,5,6", salonId)
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 6);
  const openDayNames = openDayIndices.map((i) => DAY_LABELS[i]).join(", ");

  const altParam = String(req.query?.alts ?? "").trim();
  const alternativeSlots = altParam
    ? altParam
        .split(",")
        .map((s) => s.trim())
        .filter((s) => /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(s))
    : [];

  const prefillStartsAt =
    typeof req.query?.starts_at === "string" &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(req.query.starts_at.trim())
      ? req.query.starts_at.trim()
      : "";

  res.render("my_bookings", {
    title: "Dashboard pelanggan",
    upcomingAppointments: portal.upcomingAppointments,
    pastBookings: portal.pastBookings,
    stats: portal.stats,
    customerName: user.name,
    services,
    durationConfig,
    openingTime: getSetting("opening_time", "09:00", salonId),
    closingTime: getSetting("closing_time", "21:00", salonId),
    maxConcurrent: getSetting("max_concurrent", "3", salonId),
    openDayNames,
    alternativeSlots,
    prefillStartsAt,
    salonNowIso: getSalonNowParts(salonId).isoMinutes,
  });
});

function getAuthorizedBooking(req: Request, res: Response, isApi = false) {
  const bookingId = Number(req.params.bookingId);
  if (!Number.isInteger(bookingId)) {
    if (isApi) res.status(404).json({ error: "Booking tidak ditemukan." });
    else res.status(404).send("Not Found");
    return null;
  }
  const details = getBookingDetails(bookingId);
  if (!details) {
    if (isApi) res.status(404).json({ error: "Booking tidak ditemukan." });
    else res.status(404).send("Not Found");
    return null;
  }

  const user = currentUser(req);
  const guestIds = req.appSession?.data.guestBookingIds ?? [];
  const rawToken = req.query?.t ?? req.body?.t;
  const hasGuestAccess =
    guestIds.includes(bookingId) || isValidBookingAccessToken(bookingId, rawToken);

  if (!user) {
    if (hasGuestAccess) {
      return details;
    }
    if (isApi) {
      res.status(401).json({ error: "Silakan masuk terlebih dahulu." });
      return null;
    }
    const targetSalon = getSalonById(details.booking.salonId);
    flash(req, "Silakan masuk untuk melihat booking ini.");
    res.redirect(
      targetSalon && targetSalon.id !== 1
        ? `/s/${targetSalon.slug}/login?next=${encodeURIComponent(req.path)}`
        : `/login?next=${encodeURIComponent(req.path)}`
    );
    return null;
  }

  if (details.booking.salonId !== user.salonId && !hasGuestAccess) {
    if (isApi) res.status(403).json({ error: "Akses ditolak." });
    else
      res.status(403).render("forbidden", {
        title: "Akses Ditolak",
        reason: "Booking ini milik salon/perusahaan lain.",
      });
    return null;
  }
  if (
    user.role !== "admin" &&
    details.booking.userId !== user.id &&
    !hasGuestAccess
  ) {
    if (isApi) res.status(403).json({ error: "Akses ditolak." });
    else
      res.status(403).render("forbidden", {
        title: "Akses Ditolak",
        reason: "Anda hanya dapat mengakses booking milik Anda sendiri.",
      });
    return null;
  }
  return details;
}

app.get("/booking/:bookingId", (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  const user = currentUser(req);
  const rawToken =
    typeof req.query?.t === "string" ? req.query.t.trim() : "";
  const accessToken =
    rawToken && isValidBookingAccessToken(details.booking.id, rawToken)
      ? rawToken
      : !user
        ? signBookingAccessToken(details.booking.id)
        : "";
  res.render("booking_detail", {
    title: "Detail booking",
    salon: details.booking.salonName,
    b: details.booking,
    items: details.items,
    history: details.history,
    durationConfig: getDurationConfig(details.booking.salonId),
    accessToken,
  });
});

app.post("/booking/:bookingId", (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  const user = currentUser(req);
  if (details.booking.status === "confirmed") {
    cancelBooking(details.booking.id, user ? user.id : null);
    flash(req, "Booking berhasil dibatalkan.");
  }
  const rawToken = String(req.body?.t ?? req.query?.t ?? "").trim();
  const suffix =
    rawToken && isValidBookingAccessToken(details.booking.id, rawToken)
      ? `?t=${encodeURIComponent(rawToken)}`
      : "";
  res.redirect(`/booking/${details.booking.id}${suffix}`);
});

app.post("/booking/:bookingId/duration", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const bookingId = Number(req.params.bookingId);
  const newDuration = Number(req.body?.duration_minutes ?? "0");
  const durCfg = getDurationConfig(user.salonId);
  if (
    !Number.isInteger(bookingId) ||
    !Number.isInteger(newDuration) ||
    newDuration < durCfg.minDuration ||
    newDuration > durCfg.maxDuration
  ) {
    flash(
      req,
      `Durasi tidak valid (${durCfg.minDuration}–${durCfg.maxDuration} menit).`
    );
    res.redirect(`/booking/${bookingId}`);
    return;
  }
  const result = updateBookingDuration(
    bookingId,
    newDuration,
    user.id,
    user.salonId
  );
  if (!result.ok) {
    flash(req, result.reason ?? "Tidak dapat memperbarui durasi.");
  } else {
    flash(
      req,
      `Durasi booking #${bookingId} diperbarui menjadi ${newDuration} menit.`
    );
  }
  res.redirect(`/booking/${bookingId}`);
});

app.get("/booking/:bookingId/receipt", (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  const user = currentUser(req);
  const rawToken =
    typeof req.query?.t === "string" ? req.query.t.trim() : "";
  const accessToken =
    rawToken && isValidBookingAccessToken(details.booking.id, rawToken)
      ? rawToken
      : !user
        ? signBookingAccessToken(details.booking.id)
        : "";
  res.render("receipt", {
    title: "Kuitansi",
    salon: details.booking.salonName,
    b: details.booking,
    items: details.items,
    accessToken,
  });
});

app.get("/booking/:bookingId/calendar.ics", (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  const b = details.booking;
  const toIcsStamp = (iso: string) =>
    iso.replace(/[-:]/g, "").slice(0, 15).padEnd(15, "0");
  const start = toIcsStamp(b.startsAt || b.startAt);
  const end = toIcsStamp(b.endsAt || b.endAt);
  const status = b.status === "cancelled" ? "CANCELLED" : "CONFIRMED";
  const serviceList = details.items.map((i) => i.serviceName).join(", ");
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${b.salonName}//Salon Booking//ID`,
    "BEGIN:VEVENT",
    `UID:change-a-lot-${b.id}@changealot`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    `SUMMARY:Booking salon - ${b.customerName} (${b.salonName})`,
    `DESCRIPTION:Layanan: ${serviceList} | Total: ${rupiah(b.totalPrice)}`,
    `STATUS:${status}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=booking-${b.id}.ics`
  );
  res.send(ics);
});

// ---------- Google Calendar API Proxy Routes (Bearer Token from Firebase Auth) ----------

function extractBearer(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return null;
  const token = header.slice(7).trim();
  return token || null;
}

app.get("/api/calendar/events", loginRequired, async (req, res) => {
  const token = extractBearer(req);
  if (!token) {
    res.status(401).json({ error: "Token Google Calendar belum tersedia." });
    return;
  }
  const user = currentUser(req)!;
  const timeMin = new Date(Date.now() - 24 * 60 * 60_000).toISOString();
  const calendarId = encodeURIComponent(
    getSetting("google_calendar_id", "primary", user.salonId)
  );
  const url = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events?timeMin=${encodeURIComponent(timeMin)}&maxResults=10&singleEvents=true&orderBy=startTime`;

  try {
    const gRes = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const data = (await gRes.json()) as Record<string, unknown>;
    if (!gRes.ok) {
      res.status(gRes.status).json({
        error:
          (data.error as { message?: string } | undefined)?.message ||
          "Gagal memuat event Google Calendar.",
      });
      return;
    }
    res.json({ items: data.items ?? [] });
  } catch {
    res.status(502).json({ error: "Gagal terhubung ke Google Calendar." });
  }
});

app.post(
  "/api/calendar/bookings/:bookingId",
  loginRequired,
  async (req, res) => {
    const token = extractBearer(req);
    if (!token) {
      res
        .status(401)
        .json({ error: "Silakan hubungkan akun Google terlebih dahulu." });
      return;
    }
    const details = getAuthorizedBooking(req, res, true);
    if (!details) return;

    const b = details.booking;
    const user = currentUser(req)!;
    const timezone = getSetting("timezone", "Asia/Jakarta", user.salonId);
    const calendarId = encodeURIComponent(
      getSetting("google_calendar_id", "primary", user.salonId)
    );
    const serviceNames = details.items.map((x) => x.serviceName).join(", ");
    const toRfc3339Local = (isoMin: string) =>
      isoMin.length === 16 ? `${isoMin}:00` : isoMin;

    const eventBody = {
      summary: `${b.salonName} — ${b.customerName} (#${b.id})`,
      description: `Layanan: ${serviceNames}\nDurasi: ${b.durationMinutes} menit\nTotal: ${rupiah(b.totalPrice)}\nCatatan: ${b.notes || "-"}`,
      start: {
        dateTime: toRfc3339Local(b.startsAt),
        timeZone: timezone,
      },
      end: {
        dateTime: toRfc3339Local(b.endsAt),
        timeZone: timezone,
      },
    };

    try {
      const hasExisting = Boolean(b.googleEventId);
      const endpoint = hasExisting
        ? `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(b.googleEventId!)}`
        : `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events`;

      const gRes = await fetch(endpoint, {
        method: hasExisting ? "PATCH" : "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(eventBody),
      });
      const data = (await gRes.json()) as {
        id?: string;
        htmlLink?: string;
        error?: { message?: string };
      };
      if (!gRes.ok || !data.id) {
        res.status(gRes.status || 502).json({
          error:
            data.error?.message || "Gagal menyimpan event ke Google Calendar.",
        });
        return;
      }

      setBookingGoogleEventId(b.id, data.id, user.id);
      res.json({
        eventId: data.id,
        htmlLink: data.htmlLink ?? null,
        updated: hasExisting,
      });
    } catch {
      res.status(502).json({ error: "Gagal terhubung ke Google Calendar." });
    }
  }
);

app.delete(
  "/api/calendar/bookings/:bookingId",
  loginRequired,
  async (req, res) => {
    const token = extractBearer(req);
    if (!token) {
      res
        .status(401)
        .json({ error: "Silakan hubungkan akun Google terlebih dahulu." });
      return;
    }
    const details = getAuthorizedBooking(req, res, true);
    if (!details) return;

    const b = details.booking;
    if (!b.googleEventId) {
      res
        .status(400)
        .json({ error: "Booking belum terhubung ke Google Calendar." });
      return;
    }

    const user = currentUser(req)!;
    const calendarId = encodeURIComponent(
      getSetting("google_calendar_id", "primary", user.salonId)
    );
    const endpoint = `https://www.googleapis.com/calendar/v3/calendars/${calendarId}/events/${encodeURIComponent(b.googleEventId)}`;

    try {
      const gRes = await fetch(endpoint, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!gRes.ok && gRes.status !== 404 && gRes.status !== 410) {
        res
          .status(gRes.status)
          .json({ error: "Gagal menghapus event di Google Calendar." });
        return;
      }
      setBookingGoogleEventId(b.id, null, user.id);
      res.json({ removed: true });
    } catch {
      res.status(502).json({ error: "Gagal terhubung ke Google Calendar." });
    }
  }
);

// ---------- Admin Path (Strictly Scoped to Admin's Salon; Blocked for Customers -> 403) ----------

app.get("/admin", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const currentSalon = getSalonById(salonId) ?? getDefaultSalon();
  const { stats, rows } = getAdminDashboardData(salonId);
  const selectedDate =
    typeof req.query?.date === "string" ? req.query.date : undefined;
  const dailyCalendar = getAdminDailyCalendarData(selectedDate, salonId);
  const baseOrigin = getBaseOrigin(req);
  const sharedOrigin = getSharedAppOrigin(req);
  const isDevPreview = baseOrigin.includes("://ais-dev-");

  res.render("admin", {
    title: "Dashboard admin",
    stats,
    rows,
    dailyCalendar,
    currentSalon,
    customerPortalUrl: `${baseOrigin}/s/${currentSalon.slug}`,
    customerInviteUrl: `${baseOrigin}/join/${currentSalon.inviteToken}`,
    isDevPreview,
    sharedAdminUrl: `${sharedOrigin}/admin/register`,
  });
});

app.post("/admin/salon-link", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const regenerate = req.body?.action === "regenerate";
  const name = String(req.body?.salon_name ?? "").trim();
  const customSlug = String(req.body?.custom_slug ?? "").trim();

  const result = updateSalonLinkSettings(user.salonId, {
    name: name || undefined,
    customSlug: customSlug || undefined,
    regenerateToken: regenerate,
  });

  if (!result.ok || !result.salon) {
    flash(req, `PERINGATAN: ${result.reason ?? "Gagal memperbarui link salon."}`);
  } else if (regenerate) {
    flash(
      req,
      `Link undangan privat baru berhasil dibuat untuk ${result.salon.name}.`
    );
  } else {
    flash(
      req,
      `Link khusus pelanggan diperbarui: /s/${result.salon.slug}`
    );
  }
  res.redirect("/admin");
});

app.get("/admin/services", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const rows = getAllServices(user.salonId);
  res.render("services_admin", {
    title: "Kelola Layanan",
    rows,
  });
});

app.post("/admin/services", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const sidRaw = String(req.body?.id ?? "").trim();
  const name = String(req.body?.name ?? "").trim();
  const description = String(req.body?.description ?? "");
  const price = Number(req.body?.price ?? "0");
  const duration = Number(req.body?.duration ?? "30");
  const capacity = Number(req.body?.capacity ?? "1");
  const active = Boolean(req.body?.active);

  if (
    !name ||
    !Number.isInteger(price) ||
    price < 0 ||
    !Number.isInteger(duration) ||
    duration < 15 ||
    !Number.isInteger(capacity) ||
    capacity < 1
  ) {
    flash(
      req,
      "Periksa nama, harga, durasi (minimal 15 menit), dan kapasitas."
    );
    res.redirect("/admin/services");
    return;
  }

  try {
    if (sidRaw && /^\d+$/.test(sidRaw)) {
      updateService(
        Number(sidRaw),
        {
          name,
          description,
          price,
          durationMinutes: duration,
          capacity,
          active,
        },
        salonId
      );
    } else {
      createService({
        salonId,
        name,
        description,
        price,
        durationMinutes: duration,
        capacity,
      });
    }
    flash(req, "Layanan tersimpan.");
  } catch {
    flash(req, "Nama layanan sudah ada atau tidak valid.");
  }
  res.redirect("/admin/services");
});

app.post("/admin/services/:serviceId/delete", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const serviceId = Number(req.params.serviceId);
  if (!Number.isInteger(serviceId)) {
    flash(req, "ID layanan tidak valid.");
    res.redirect("/admin/services");
    return;
  }
  const deleted = deleteService(serviceId, user.salonId);
  flash(
    req,
    deleted
      ? "Layanan berhasil dihapus dari katalog."
      : "Layanan tidak ditemukan."
  );
  res.redirect("/admin/services");
});

app.get("/admin/inventory", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const rows = getInventory(user.salonId);
  res.render("inventory_admin", {
    title: "Inventori Salon",
    rows,
  });
});

app.post("/admin/inventory", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const name = String(req.body?.name ?? "").trim();
  const sku = String(req.body?.sku ?? "").trim();
  const qty = Number(req.body?.quantity ?? "0");
  const unit = String(req.body?.unit ?? "pcs");
  const minimum = Number(req.body?.min_quantity ?? "0");
  const iidRaw = String(req.body?.id ?? "").trim();

  if (
    !name ||
    Number.isNaN(qty) ||
    qty < 0 ||
    Number.isNaN(minimum) ||
    minimum < 0
  ) {
    flash(req, "Data inventaris tidak valid.");
    res.redirect("/admin/inventory");
    return;
  }

  upsertInventory({
    salonId: user.salonId,
    id: iidRaw && /^\d+$/.test(iidRaw) ? Number(iidRaw) : undefined,
    name,
    sku,
    quantity: qty,
    unit,
    minQuantity: minimum,
  });

  flash(req, "Inventaris tersimpan.");
  res.redirect("/admin/inventory");
});

app.post("/admin/inventory/:itemId/delete", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const itemId = Number(req.params.itemId);
  if (!Number.isInteger(itemId)) {
    flash(req, "ID inventaris tidak valid.");
    res.redirect("/admin/inventory");
    return;
  }
  const deleted = deleteInventory(itemId, user.salonId);
  flash(
    req,
    deleted ? "Item inventaris dihapus." : "Item inventaris tidak ditemukan."
  );
  res.redirect("/admin/inventory");
});

app.get("/admin/export.xlsx", adminRequired, async (req, res) => {
  const user = currentUser(req)!;
  const salon = getSalonById(user.salonId) ?? getDefaultSalon();
  const rows = getExportRows(user.salonId);
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("Bookings");
  sheet.addRow([
    "Booking ID",
    "Pelanggan",
    "Email",
    "Mulai",
    "Durasi (menit)",
    "Total (Rp)",
    "Status",
    "Layanan",
  ]);
  for (const r of rows) {
    sheet.addRow([
      r.id,
      r.name,
      r.email,
      r.startsAt,
      r.durationMinutes,
      r.totalPrice,
      r.status,
      r.services,
    ]);
  }
  const buffer = await workbook.xlsx.writeBuffer();
  res.setHeader(
    "Content-Type",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
  );
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=${salon.slug}-bookings.xlsx`
  );
  res.send(Buffer.from(buffer));
});

app.get("/admin/export.ics", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const salon = getSalonById(user.salonId) ?? getDefaultSalon();
  const rows = getAllConfirmedBookings(user.salonId);
  const toIcsStamp = (iso: string) =>
    iso.replace(/[-:]/g, "").slice(0, 15).padEnd(15, "0");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${salon.name}//Salon Booking//ID`,
    "CALSCALE:GREGORIAN",
  ];
  for (const b of rows) {
    lines.push(
      "BEGIN:VEVENT",
      `UID:salon-${salon.id}-booking-${b.id}@changealot`,
      `DTSTART:${toIcsStamp(b.startsAt)}`,
      `DTEND:${toIcsStamp(b.endsAt)}`,
      `SUMMARY:Booking - ${b.customerName} (${salon.name})`,
      `DESCRIPTION:Durasi ${b.durationMinutes} menit | Total ${rupiah(b.totalPrice)}`,
      "STATUS:CONFIRMED",
      "END:VEVENT"
    );
  }
  lines.push("END:VCALENDAR", "");
  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=${salon.slug}-all-bookings.ics`
  );
  res.send(lines.join("\r\n"));
});

app.get("/admin/settings", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const days = getSetting("open_days", "0,1,2,3,4,5,6", salonId)
    .split(",")
    .filter((x) => /^\d+$/.test(x.trim()))
    .map((x) => Number(x.trim()));

  res.render("settings_admin", {
    title: "Pengaturan Operasional & Durasi",
    opening: getSetting("opening_time", "09:00", salonId),
    closing: getSetting("closing_time", "21:00", salonId),
    capacity: getSetting("max_concurrent", "3", salonId),
    durationConfig: getDurationConfig(salonId),
    days,
  });
});

app.post("/admin/settings", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const salonId = user.salonId;
  const openingTime = String(req.body?.opening_time ?? "09:00");
  const closingTime = String(req.body?.closing_time ?? "21:00");
  const rawDays = req.body?.open_days;
  const openDaysList = Array.isArray(rawDays)
    ? rawDays.map((x) => String(x))
    : rawDays !== undefined
      ? [String(rawDays)]
      : [];
  const openDays = openDaysList.join(",");
  const maxConcurrent = String(req.body?.max_concurrent ?? "3").trim();
  const minDuration = Number(req.body?.min_duration ?? "15");
  const maxDuration = Number(req.body?.max_duration ?? "480");
  const durationStep = Number(req.body?.duration_step ?? "15");
  const allowCustomDuration = req.body?.allow_custom_duration ? "1" : "0";

  if (
    openingTime >= closingTime ||
    !openDays ||
    !/^\d+$/.test(maxConcurrent) ||
    Number(maxConcurrent) < 1 ||
    !Number.isInteger(minDuration) ||
    minDuration < 5 ||
    !Number.isInteger(maxDuration) ||
    maxDuration < minDuration ||
    !Number.isInteger(durationStep) ||
    durationStep < 5
  ) {
    flash(req, "Pengaturan jam, kapasitas, atau durasi tidak valid.");
    res.redirect("/admin/settings");
    return;
  }

  setSetting("opening_time", openingTime, salonId);
  setSetting("closing_time", closingTime, salonId);
  setSetting("open_days", openDays, salonId);
  setSetting("max_concurrent", maxConcurrent, salonId);
  setSetting("opening_hour", String(Number(openingTime.slice(0, 2))), salonId);
  setSetting("closing_hour", String(Number(closingTime.slice(0, 2))), salonId);
  setSetting("salon_capacity", maxConcurrent, salonId);
  setSetting("min_duration", String(minDuration), salonId);
  setSetting("max_duration", String(maxDuration), salonId);
  setSetting("duration_step", String(durationStep), salonId);
  setSetting("allow_custom_duration", allowCustomDuration, salonId);

  flash(req, "Pengaturan operasional & durasi diperbarui.");
  res.redirect("/admin/settings");
});

app.get("/admin/database", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const inspector = getSqliteInspectorData(user.salonId);
  res.render("database_admin", {
    title: "Database SQLite",
    inspector,
  });
});

app.get("/admin/database/download", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  const salon = getSalonById(user.salonId) ?? getDefaultSalon();
  const tempPath = exportSalonSqliteBackup(user.salonId);
  res.download(tempPath, `${salon.slug}.db`, () => {
    fs.unlink(tempPath, () => {});
  });
});

app.get("/admin/users", adminRequired, (req, res) => {
  const user = currentUser(req)!;
  res.render("users_admin", {
    title: "Kelola Akun & Peran",
    users: getAllUsers(user.salonId),
    currentAdminId: user.id,
  });
});

app.post("/admin/users", adminRequired, (req, res) => {
  const adminUser = currentUser(req)!;
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");
  const role: "admin" | "customer" =
    req.body?.role === "admin" ? "admin" : "customer";

  if (!name || !email.includes("@") || password.length < 8) {
    flash(req, "Isi nama, email valid, dan kata sandi minimal 8 karakter.");
    res.redirect("/admin/users");
    return;
  }

  try {
    createUser(name, email, password, role, adminUser.salonId);
    flash(
      req,
      `Akun ${role === "admin" ? "Admin" : "Customer"} (${email}) berhasil dibuat di salon Anda.`
    );
  } catch {
    flash(req, "Email sudah terdaftar.");
  }
  res.redirect("/admin/users");
});

app.post("/admin/users/:userId/role", adminRequired, (req, res) => {
  const adminUser = currentUser(req)!;
  const userId = Number(req.params.userId);
  const role: "admin" | "customer" =
    req.body?.role === "admin" ? "admin" : "customer";
  if (!Number.isInteger(userId)) {
    flash(req, "ID akun tidak valid.");
    res.redirect("/admin/users");
    return;
  }
  const result = updateUserRole(userId, role, adminUser.salonId);
  if (!result.ok) {
    flash(req, result.reason ?? "Tidak dapat memperbarui peran akun.");
  } else {
    flash(req, `Peran akun #${userId} diperbarui menjadi ${role}.`);
  }
  res.redirect("/admin/users");
});

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";

const server = app.listen(PORT, HOST, () => {
  console.log(`Change A Lot listening on http://${HOST}:${PORT}`);
});
server.on("error", (err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
