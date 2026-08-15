export type BookingStatus =
  | "pending"
  | "confirmed"
  | "declined"
  | "cancelled"
  | "completed"
  | "no_show";

export type Booking = {
  id: string;
  customerName: string;
  serviceName: string;
  startsAt: string;
  durationMinutes: number;
  pricePesewas: number | null;
  status: BookingStatus;
  note?: string;
};

const transitions: Record<BookingStatus, BookingStatus[]> = {
  pending: ["confirmed", "declined", "cancelled"],
  confirmed: ["cancelled", "completed", "no_show"],
  declined: [],
  cancelled: [],
  completed: [],
  no_show: [],
};

export function canTransition(from: BookingStatus, to: BookingStatus) {
  return transitions[from].includes(to);
}

export function transitionBooking(booking: Booking, to: BookingStatus): Booking {
  if (!canTransition(booking.status, to)) {
    throw new Error(`Cannot move a ${booking.status} booking to ${to}.`);
  }
  return { ...booking, status: to };
}

export function formatGhs(pricePesewas: number | null) {
  if (pricePesewas === null) return "Price on request";
  return `GHS ${(pricePesewas / 100).toLocaleString("en-GH", { maximumFractionDigits: 2 })}`;
}

export function nextBookableDates(now = new Date(), offsetWeeks = 0) {
  const cursor = new Date(now);
  cursor.setUTCHours(12, 0, 0, 0);
  cursor.setUTCDate(cursor.getUTCDate() + 1 + offsetWeeks * 7);
  const dates: [string, string, string][] = [];
  while (dates.length < 7) {
    if (cursor.getUTCDay() !== 0) {
      dates.push([
        new Intl.DateTimeFormat("en-GH", { weekday: "short", timeZone: "Africa/Accra" }).format(cursor).toUpperCase(),
        String(cursor.getUTCDate()),
        cursor.toISOString().slice(0, 10),
      ]);
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return dates;
}

function toMinutes(value: string) {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) throw new Error(`Invalid time: ${value}`);
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours > 23 || minutes > 59) throw new Error(`Invalid time: ${value}`);
  return hours * 60 + minutes;
}

function fromMinutes(value: number) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function generateSlots({
  open,
  close,
  durationMinutes,
  intervalMinutes = 30,
  blocked = [],
}: {
  open: string;
  close: string;
  durationMinutes: number;
  intervalMinutes?: number;
  blocked?: Array<[string, string]>;
}) {
  const start = toMinutes(open);
  const end = toMinutes(close);
  if (start >= end || durationMinutes < 30 || intervalMinutes < 1) return [];
  const unavailable = blocked.map(([from, to]) => [toMinutes(from), toMinutes(to)] as const);

  const slots: string[] = [];
  for (let candidate = start; candidate + durationMinutes <= end; candidate += intervalMinutes) {
    const candidateEnd = candidate + durationMinutes;
    if (!unavailable.some(([from, to]) => candidate < to && candidateEnd > from)) {
      slots.push(fromMinutes(candidate));
    }
  }
  return slots;
}

export function hasConfirmedConflict(candidate: Booking, existing: Booking[]) {
  const start = new Date(candidate.startsAt).getTime();
  const end = start + candidate.durationMinutes * 60_000;
  return existing.some((booking) => {
    if (booking.status !== "confirmed" || booking.id === candidate.id) return false;
    const otherStart = new Date(booking.startsAt).getTime();
    const otherEnd = otherStart + booking.durationMinutes * 60_000;
    return start < otherEnd && end > otherStart;
  });
}

export function mergePendingRequest(existing: Booking[], booking: Booking) {
  return [booking, ...existing.filter((item) => !(
    item.status === "pending" &&
    item.customerName === booking.customerName &&
    item.serviceName === booking.serviceName &&
    item.startsAt === booking.startsAt
  ))];
}
