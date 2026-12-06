import bcrypt from "bcryptjs";

export interface User {
  id: number;
  name: string;
  email: string;
  passwordHash: string;
  role: "customer" | "admin";
  createdAt: string;
}

export interface Service {
  id: number;
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  capacity: number;
  active: boolean;
}

export interface Booking {
  id: number;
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
  createdAt: string;
}

export interface BookingServiceItem {
  id: number;
  bookingId: number;
  serviceId: number;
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

export const settings = new Map<string, string>([
  ["salon_name", "Change A Lot"],
  ["salon_capacity", "3"],
  ["opening_hour", "9"],
  ["closing_hour", "21"],
  ["timezone", "Asia/Jakarta"],
  ["google_calendar_id", "primary"],
  ["opening_time", "09:00"],
  ["closing_time", "21:00"],
  ["open_days", "0,1,2,3,4,5,6"],
  ["max_concurrent", "3"],
]);

export const users: User[] = [];
export const services: Service[] = [];
export const bookings: Booking[] = [];
export const bookingServices: BookingServiceItem[] = [];
export const bookingHistory: BookingHistoryItem[] = [];
export const inventory: InventoryItem[] = [];

let nextUserId = 1;
let nextServiceId = 1;
let nextBookingId = 1;
let nextBookingServiceId = 1;
let nextHistoryId = 1;
let nextInventoryId = 1;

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

export function nowIso(): string {
  return formatIsoSeconds(new Date());
}

export function getSetting(key: string, fallback = ""): string {
  return settings.get(key) ?? fallback;
}

export function setSetting(key: string, value: string): void {
  settings.set(key, String(value));
}

export function rupiah(n: number): string {
  return "Rp" + Math.round(n).toLocaleString("en-US").replace(/,/g, ".");
}

export function initStore(): void {
  if (services.length === 0) {
    for (const [name, price, durationMinutes, capacity] of DEFAULT_SERVICES) {
      services.push({
        id: nextServiceId++,
        name,
        description: "",
        price,
        durationMinutes,
        capacity,
        active: true,
      });
    }
  }

  const adminEmail = process.env.CHANGE_A_LOT_ADMIN_EMAIL?.trim().toLowerCase();
  const adminPassword = process.env.CHANGE_A_LOT_ADMIN_PASSWORD;
  if (adminEmail && adminPassword) {
    const existing = users.find((u) => u.email === adminEmail);
    if (!existing) {
      users.push({
        id: nextUserId++,
        name: "Administrator",
        email: adminEmail,
        passwordHash: bcrypt.hashSync(adminPassword, 10),
        role: "admin",
        createdAt: nowIso(),
      });
    }
  }
}

export function findUserById(id: number): User | undefined {
  return users.find((u) => u.id === id);
}

export function findUserByEmail(email: string): User | undefined {
  return users.find((u) => u.email === email.toLowerCase());
}

export function createUser(
  name: string,
  email: string,
  password: string,
  role: "customer" | "admin" = "customer"
): User {
  const normalized = email.trim().toLowerCase();
  if (findUserByEmail(normalized)) {
    throw new Error("DUPLICATE_EMAIL");
  }
  const user: User = {
    id: nextUserId++,
    name: name.trim(),
    email: normalized,
    passwordHash: bcrypt.hashSync(password, 10),
    role,
    createdAt: nowIso(),
  };
  users.push(user);
  return user;
}

export function getActiveServices(): Service[] {
  return services
    .filter((s) => s.active)
    .slice()
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function getAllServices(): Service[] {
  return services.slice().sort((a, b) => a.name.localeCompare(b.name));
}

export function createService(input: {
  name: string;
  description: string;
  price: number;
  durationMinutes: number;
  capacity: number;
}): Service {
  const service: Service = {
    id: nextServiceId++,
    name: input.name,
    description: input.description,
    price: input.price,
    durationMinutes: input.durationMinutes,
    capacity: input.capacity,
    active: true,
  };
  services.push(service);
  return service;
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
  }
): Service | undefined {
  const service = services.find((s) => s.id === id);
  if (!service) return undefined;
  service.name = input.name;
  service.description = input.description;
  service.price = input.price;
  service.durationMinutes = input.durationMinutes;
  service.capacity = input.capacity;
  service.active = input.active;
  return service;
}

export function isAvailable(
  start: Date,
  end: Date,
  selectedIds: number[]
): { ok: boolean; reason: string } {
  // Convert JS getDay() (0=Sun..6=Sat) to Python weekday() (0=Mon..6=Sun)
  const day = (start.getDay() + 6) % 7;
  const openDays = new Set(
    getSetting("open_days", "0,1,2,3,4,5")
      .split(",")
      .map((x) => x.trim())
      .filter((x) => /^\d+$/.test(x))
      .map((x) => Number(x))
  );
  if (!openDays.has(day)) {
    return { ok: false, reason: "Salon tutup pada hari tersebut." };
  }

  const openingTime = getSetting("opening_time", "09:00");
  const closingTime = getSetting("closing_time", "18:00");
  if (
    formatHHMM(start) < openingTime ||
    formatHHMM(end) > closingTime ||
    formatDateOnly(start) !== formatDateOnly(end)
  ) {
    return { ok: false, reason: "Jadwal berada di luar jam operasional." };
  }

  const startIso = formatIsoMinutes(start);
  const endIso = formatIsoMinutes(end);
  const maxConcurrent = Number(getSetting("max_concurrent", "3"));

  const overlapCount = bookings.filter(
    (b) =>
      b.status === "confirmed" &&
      b.startsAt < endIso &&
      b.endsAt > startIso
  ).length;

  if (overlapCount >= maxConcurrent) {
    return {
      ok: false,
      reason: "Kapasitas salon pada jam tersebut sudah penuh.",
    };
  }

  for (const sid of selectedIds) {
    const service = services.find((s) => s.id === sid);
    if (!service) {
      return { ok: false, reason: "Layanan tidak ditemukan." };
    }
    const used = bookingServices.filter((bs) => {
      if (bs.serviceId !== sid) return false;
      const parent = bookings.find((b) => b.id === bs.bookingId);
      if (!parent || parent.status !== "confirmed") return false;
      return bs.startAt < endIso && bs.endAt > startIso;
    }).length;
    if (used >= service.capacity) {
      return {
        ok: false,
        reason: "Kapasitas salah satu layanan sudah penuh.",
      };
    }
  }

  return { ok: true, reason: "" };
}

export function findAlternatives(
  start: Date,
  durationMinutes: number,
  selectedIds: number[],
  limit = 3
): Date[] {
  const options: Date[] = [];
  let candidate = new Date(start.getTime());
  for (let i = 0; i < 14 * 24 * 4; i++) {
    candidate = new Date(candidate.getTime() + 15 * 60_000);
    const end = new Date(candidate.getTime() + durationMinutes * 60_000);
    if (isAvailable(candidate, end, selectedIds).ok) {
      options.push(candidate);
      if (options.length >= limit) break;
    }
  }
  return options;
}

export function createBooking(input: {
  customerName: string;
  userId: number;
  start: Date;
  end: Date;
  durationMinutes: number;
  chosenServices: Service[];
  notes: string;
}): Booking {
  const startIso = formatIsoMinutes(input.start);
  const endIso = formatIsoMinutes(input.end);
  const totalPrice = input.chosenServices.reduce((sum, s) => sum + s.price, 0);
  const stamp = nowIso();

  const booking: Booking = {
    id: nextBookingId++,
    customerName: input.customerName,
    phone: "",
    userId: input.userId,
    startAt: startIso,
    endAt: endIso,
    startsAt: startIso,
    endsAt: endIso,
    durationMinutes: input.durationMinutes,
    totalPrice,
    status: "confirmed",
    notes: input.notes,
    createdAt: stamp,
  };
  bookings.push(booking);

  for (const service of input.chosenServices) {
    bookingServices.push({
      id: nextBookingServiceId++,
      bookingId: booking.id,
      serviceId: service.id,
      startAt: startIso,
      endAt: endIso,
      price: service.price,
      durationMinutes: service.durationMinutes,
      serviceName: service.name,
    });
  }

  bookingHistory.push({
    id: nextHistoryId++,
    bookingId: booking.id,
    action: "created",
    details: "Booking dibuat oleh pelanggan",
    createdAt: stamp,
    actorId: input.userId,
    event: "created",
  });

  return booking;
}

export function cancelBooking(bookingId: number, actorId: number): boolean {
  const booking = bookings.find((b) => b.id === bookingId);
  if (!booking || booking.status !== "confirmed") return false;
  booking.status = "cancelled";
  bookingHistory.push({
    id: nextHistoryId++,
    bookingId,
    action: "cancelled",
    details: "Booking dibatalkan",
    createdAt: nowIso(),
    actorId,
    event: "cancelled",
  });
  return true;
}

export function getCustomerBookings(userId: number): Booking[] {
  return bookings
    .filter((b) => b.userId === userId)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getNextUpcomingBooking(userId: number): Booking | undefined {
  const now = nowIso();
  return bookings
    .filter(
      (b) =>
        b.userId === userId &&
        b.status === "confirmed" &&
        b.startsAt >= now
    )
    .slice()
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))[0];
}

export function getBookingDetails(bookingId: number) {
  const b = bookings.find((item) => item.id === bookingId);
  if (!b) return null;
  const user = b.userId ? findUserById(b.userId) : undefined;
  const items = bookingServices.filter((bs) => bs.bookingId === bookingId);
  const history = bookingHistory
    .filter((h) => h.bookingId === bookingId)
    .slice()
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .map((h) => ({
      ...h,
      actor: h.actorId ? findUserById(h.actorId)?.name ?? null : null,
    }));

  return {
    booking: {
      ...b,
      customerName: user?.name ?? b.customerName,
      email: user?.email ?? "",
    },
    items,
    history,
  };
}

export function getInventory(): InventoryItem[] {
  return inventory.slice().sort((a, b) => a.name.localeCompare(b.name));
}

export function upsertInventory(input: {
  id?: number;
  name: string;
  sku: string;
  quantity: number;
  unit: string;
  minQuantity: number;
}): InventoryItem {
  const stamp = nowIso();
  if (input.id) {
    const existing = inventory.find((item) => item.id === input.id);
    if (existing) {
      existing.name = input.name;
      existing.sku = input.sku;
      existing.quantity = input.quantity;
      existing.unit = input.unit;
      existing.minQuantity = input.minQuantity;
      existing.updatedAt = stamp;
      return existing;
    }
  }
  const created: InventoryItem = {
    id: nextInventoryId++,
    name: input.name,
    sku: input.sku,
    quantity: input.quantity,
    unit: input.unit,
    minQuantity: input.minQuantity,
    updatedAt: stamp,
  };
  inventory.push(created);
  return created;
}

export function getAdminDashboardData() {
  const today = formatDateOnly(new Date());
  const stats = {
    today: bookings.filter(
      (b) => b.startsAt.slice(0, 10) === today && b.status === "confirmed"
    ).length,
    customers: users.filter((u) => u.role === "customer").length,
    services: services.filter((s) => s.active).length,
    lowStock: inventory.filter((i) => i.quantity <= i.minQuantity).length,
  };

  const rows = bookings
    .slice()
    .sort((a, b) => b.startsAt.localeCompare(a.startsAt))
    .slice(0, 100)
    .map((b) => {
      const user = b.userId ? findUserById(b.userId) : undefined;
      return {
        ...b,
        customerName: user?.name ?? b.customerName,
      };
    });

  return { stats, rows };
}

export function getExportRows() {
  return bookings
    .slice()
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
    .map((b) => {
      const user = b.userId ? findUserById(b.userId) : undefined;
      const items = bookingServices
        .filter((bs) => bs.bookingId === b.id)
        .map((bs) => {
          const svc = services.find((s) => s.id === bs.serviceId);
          return bs.serviceName || svc?.name || "";
        })
        .filter(Boolean)
        .join(", ");
      return {
        id: b.id,
        name: user?.name ?? b.customerName,
        email: user?.email ?? "",
        startsAt: b.startsAt,
        durationMinutes: b.durationMinutes,
        totalPrice: b.totalPrice,
        status: b.status,
        services: items,
      };
    });
}
