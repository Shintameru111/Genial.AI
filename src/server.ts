import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express, { NextFunction, Request, Response } from "express";
import session from "express-session";
import bcrypt from "bcryptjs";
import ExcelJS from "exceljs";
import {
  Booking,
  Service,
  cancelBooking,
  createBooking,
  createService,
  createUser,
  findAlternatives,
  findUserByEmail,
  findUserById,
  formatDisplayDateTime,
  getActiveServices,
  getAdminDashboardData,
  getAllServices,
  getBookingDetails,
  getCustomerBookings,
  getExportRows,
  getInventory,
  getNextUpcomingBooking,
  getSetting,
  initStore,
  isAvailable,
  rupiah,
  setSetting,
  updateService,
  upsertInventory,
} from "./store.js";

declare module "express-session" {
  interface SessionData {
    userId?: number;
    csrf?: string;
    flashes?: string[];
  }
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, "..");

initStore();

const app = express();
app.set("trust proxy", 1);
app.set("view engine", "ejs");
app.set("views", path.join(ROOT_DIR, "views"));

app.use(express.urlencoded({ extended: true }));
app.use(express.json());
app.use(
  session({
    secret:
      process.env.CHANGE_A_LOT_SECRET ||
      crypto.randomBytes(32).toString("hex"),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.CHANGE_A_LOT_COOKIE_SECURE === "1",
    },
  })
);

function flash(req: Request, message: string): void {
  if (!req.session.flashes) {
    req.session.flashes = [];
  }
  req.session.flashes.push(message);
}

function consumeFlashes(req: Request): string[] {
  const messages = req.session.flashes ?? [];
  req.session.flashes = [];
  return messages;
}

function ensureCsrf(req: Request): string {
  if (!req.session.csrf) {
    req.session.csrf = crypto.randomBytes(24).toString("base64url");
  }
  return req.session.csrf;
}

function currentUser(req: Request) {
  const uid = req.session.userId;
  return uid ? findUserById(uid) ?? null : null;
}

app.use((req: Request, res: Response, next: NextFunction) => {
  if (req.method === "POST") {
    const token = String(req.body?._csrf ?? "");
    const expected = req.session.csrf ?? "";
    const tokenBuf = Buffer.from(token);
    const expectedBuf = Buffer.from(expected);
    if (
      !token ||
      !expected ||
      tokenBuf.length !== expectedBuf.length ||
      !crypto.timingSafeEqual(tokenBuf, expectedBuf)
    ) {
      res.status(400).send("Token formulir tidak valid. Muat ulang halaman.");
      return;
    }
  }
  next();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  res.locals.user = currentUser(req);
  res.locals.salon = getSetting("salon_name", "Change A Lot");
  res.locals.csrf_token = ensureCsrf(req);
  res.locals.rupiah = rupiah;
  res.locals.messages =
    req.method === "GET" ? consumeFlashes(req) : [];
  next();
});

function loginRequired(req: Request, res: Response, next: NextFunction) {
  if (!currentUser(req)) {
    flash(req, "Silakan masuk terlebih dahulu.");
    res.redirect(`/login?next=${encodeURIComponent(req.path)}`);
    return;
  }
  next();
}

function adminRequired(req: Request, res: Response, next: NextFunction) {
  const user = currentUser(req);
  if (!user) {
    res.redirect("/login");
    return;
  }
  if (user.role !== "admin") {
    res.status(403).send("Forbidden");
    return;
  }
  next();
}

app.get("/", (_req, res) => {
  res.render("landing");
});

app.get("/landing", (_req, res) => {
  res.redirect("/");
});

app.get("/catalog", (_req, res) => {
  const services = getActiveServices();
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

app.get("/register", (req, res) => {
  res.render("register", {
    title: "Daftar",
    messages: consumeFlashes(req),
  });
});

app.post("/register", (req, res) => {
  const name = String(req.body?.name ?? "").trim();
  const email = String(req.body?.email ?? "").trim().toLowerCase();
  const password = String(req.body?.password ?? "");

  if (!name || !email.includes("@") || password.length < 8) {
    flash(req, "Isi nama, email valid, dan kata sandi minimal 8 karakter.");
    res.redirect("/register");
    return;
  }

  try {
    const user = createUser(name, email, password, "customer");
    req.session.userId = user.id;
    res.redirect("/dashboard");
  } catch {
    flash(req, "Email sudah terdaftar.");
    res.redirect("/register");
  }
});

app.get("/login", (req, res) => {
  if (currentUser(req)) {
    res.redirect("/dashboard");
    return;
  }
  res.render("login", {
    title: "Masuk",
    messages: consumeFlashes(req),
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
    const nextCsrf = crypto.randomBytes(24).toString("base64url");
    req.session.regenerate((err) => {
      if (err) {
        flash(req, "Gagal membuat sesi login.");
        res.redirect("/login");
        return;
      }
      req.session.userId = user.id;
      req.session.csrf = nextCsrf;
      res.redirect("/dashboard");
    });
    return;
  }

  flash(req, "Email atau kata sandi salah.");
  res.redirect("/login");
});

app.post("/logout", loginRequired, (req, res) => {
  req.session.destroy(() => {
    res.redirect("/");
  });
});

app.get("/book", loginRequired, (req, res) => {
  const services = getActiveServices();
  res.render("book", {
    title: "Booking",
    services,
    messages: consumeFlashes(req),
  });
});

app.post("/book", loginRequired, (req, res) => {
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
    flash(req, "Pilih minimal satu layanan.");
    res.redirect("/book");
    return;
  }

  const active = getActiveServices();
  const chosen: Service[] = [];
  for (const sid of ids) {
    const found = active.find((s) => s.id === sid);
    if (found) chosen.push(found);
  }
  if (chosen.length !== ids.length) {
    flash(req, "Ada layanan yang tidak tersedia.");
    res.redirect("/book");
    return;
  }

  const baseDuration = chosen.reduce((sum, s) => sum + s.durationMinutes, 0);
  const durationRaw = String(req.body?.duration_minutes ?? "").trim();
  const duration = durationRaw ? Number(durationRaw) : baseDuration;
  const startsAtRaw = String(req.body?.starts_at ?? "").trim();
  const start = new Date(startsAtRaw);

  if (
    !Number.isInteger(duration) ||
    !startsAtRaw ||
    Number.isNaN(start.getTime())
  ) {
    flash(req, "Tanggal, waktu, atau durasi tidak valid.");
    res.redirect("/book");
    return;
  }

  if (duration < 15 || duration > 480) {
    flash(req, "Durasi booking harus 15–480 menit.");
    res.redirect("/book");
    return;
  }

  if (start.getTime() <= Date.now()) {
    flash(req, "Pilih waktu di masa mendatang.");
    res.redirect("/book");
    return;
  }

  const end = new Date(start.getTime() + duration * 60_000);
  const check = isAvailable(start, end, ids);
  if (!check.ok) {
    const alternatives = findAlternatives(start, duration, ids);
    const suggestion =
      alternatives.map(formatDisplayDateTime).join(", ") ||
      "Tidak ada slot dalam 14 hari berikutnya.";
    flash(req, `${check.reason} Alternatif: ${suggestion}`);
    res.redirect("/book");
    return;
  }

  const user = currentUser(req)!;
  const notes = String(req.body?.notes ?? "").trim();
  const booking = createBooking({
    customerName: user.name,
    userId: user.id,
    start,
    end,
    durationMinutes: duration,
    chosenServices: chosen,
    notes,
  });

  res.redirect(`/booking/${booking.id}`);
});

app.get("/my-bookings", loginRequired, (req, res) => {
  const user = currentUser(req)!;
  const rows: Booking[] = getCustomerBookings(user.id);
  const upcoming = getNextUpcomingBooking(user.id) ?? null;
  const stats = {
    total: rows.length,
    confirmed: rows.filter((b) => b.status === "confirmed").length,
    cancelled: rows.filter((b) => b.status === "cancelled").length,
  };
  res.render("my_bookings", {
    title: "Dashboard pelanggan",
    rows,
    stats,
    upcoming,
    customerName: user.name,
  });
});

function getAuthorizedBooking(req: Request, res: Response) {
  const bookingId = Number(req.params.bookingId);
  if (!Number.isInteger(bookingId)) {
    res.status(404).send("Not Found");
    return null;
  }
  const details = getBookingDetails(bookingId);
  if (!details) {
    res.status(404).send("Not Found");
    return null;
  }
  const user = currentUser(req)!;
  if (user.role !== "admin" && details.booking.userId !== user.id) {
    res.status(403).send("Forbidden");
    return null;
  }
  return details;
}

app.get("/booking/:bookingId", loginRequired, (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  res.render("booking_detail", {
    title: "Detail booking",
    b: details.booking,
    items: details.items,
    history: details.history,
    messages: consumeFlashes(req),
  });
});

app.post("/booking/:bookingId", loginRequired, (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  const user = currentUser(req)!;
  if (details.booking.status === "confirmed") {
    cancelBooking(details.booking.id, user.id);
    flash(req, "Booking berhasil dibatalkan.");
  }
  res.redirect(`/booking/${details.booking.id}`);
});

app.get("/booking/:bookingId/receipt", loginRequired, (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  res.render("receipt", {
    title: "Kuitansi",
    b: details.booking,
    items: details.items,
  });
});

app.get("/booking/:bookingId/calendar.ics", loginRequired, (req, res) => {
  const details = getAuthorizedBooking(req, res);
  if (!details) return;
  const b = details.booking;
  const toIcsStamp = (iso: string) =>
    iso.replace(/[-:]/g, "").slice(0, 15).padEnd(15, "0");
  const start = toIcsStamp(b.startsAt || b.startAt);
  const end = toIcsStamp(b.endsAt || b.endAt);
  const status = b.status === "cancelled" ? "CANCELLED" : "CONFIRMED";
  const ics = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Change A Lot//Salon Booking//ID",
    "BEGIN:VEVENT",
    `UID:change-a-lot-${b.id}@changealot`,
    `DTSTART:${start}`,
    `DTEND:${end}`,
    "SUMMARY:Booking salon - Change A Lot",
    `STATUS:${status}`,
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  res.setHeader("Content-Type", "text/calendar; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename=change-a-lot-${b.id}.ics`
  );
  res.send(ics);
});

app.get("/admin", adminRequired, (_req, res) => {
  const { stats, rows } = getAdminDashboardData();
  res.render("admin", {
    title: "Dashboard admin",
    stats,
    rows,
  });
});

app.get("/admin/services", adminRequired, (req, res) => {
  const rows = getAllServices();
  res.render("services_admin", {
    title: "Layanan",
    rows,
    messages: consumeFlashes(req),
  });
});

app.post("/admin/services", adminRequired, (req, res) => {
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

  if (sidRaw && /^\d+$/.test(sidRaw)) {
    updateService(Number(sidRaw), {
      name,
      description,
      price,
      durationMinutes: duration,
      capacity,
      active,
    });
  } else {
    createService({
      name,
      description,
      price,
      durationMinutes: duration,
      capacity,
    });
  }
  flash(req, "Layanan tersimpan.");
  res.redirect("/admin/services");
});

app.get("/admin/inventory", adminRequired, (req, res) => {
  const rows = getInventory();
  res.render("inventory_admin", {
    title: "Inventaris",
    rows,
    messages: consumeFlashes(req),
  });
});

app.post("/admin/inventory", adminRequired, (req, res) => {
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

app.get("/admin/export.xlsx", adminRequired, async (_req, res) => {
  const rows = getExportRows();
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
    "attachment; filename=change-a-lot-bookings.xlsx"
  );
  res.send(Buffer.from(buffer));
});

app.get("/admin/settings", adminRequired, (req, res) => {
  const days = getSetting("open_days", "0,1,2,3,4,5")
    .split(",")
    .filter((x) => /^\d+$/.test(x.trim()))
    .map((x) => Number(x.trim()));

  res.render("settings_admin", {
    title: "Pengaturan",
    opening: getSetting("opening_time", "09:00"),
    closing: getSetting("closing_time", "18:00"),
    capacity: getSetting("max_concurrent", "3"),
    days,
    messages: consumeFlashes(req),
  });
});

app.post("/admin/settings", adminRequired, (req, res) => {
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

  if (
    openingTime >= closingTime ||
    !openDays ||
    !/^\d+$/.test(maxConcurrent) ||
    Number(maxConcurrent) < 1
  ) {
    flash(req, "Pengaturan jam atau kapasitas tidak valid.");
    res.redirect("/admin/settings");
    return;
  }

  setSetting("opening_time", openingTime);
  setSetting("closing_time", closingTime);
  setSetting("open_days", openDays);
  setSetting("max_concurrent", maxConcurrent);
  setSetting("opening_hour", String(Number(openingTime.slice(0, 2))));
  setSetting("closing_hour", String(Number(closingTime.slice(0, 2))));
  setSetting("salon_capacity", maxConcurrent);

  flash(req, "Pengaturan operasional diperbarui.");
  res.redirect("/admin/settings");
});

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || "0.0.0.0";

app.listen(PORT, HOST, () => {
  console.log(`Change A Lot listening on http://${HOST}:${PORT}`);
});
