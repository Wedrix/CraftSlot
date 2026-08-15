import assert from "node:assert/strict";
import test from "node:test";
import {
  canTransition,
  formatGhs,
  generateSlots,
  hasConfirmedConflict,
  mergePendingRequest,
  nextBookableDates,
  transitionBooking,
  type Booking,
} from "../src/domain.ts";

const pending: Booking = {
  id: "request-1",
  customerName: "Ama Mensah",
  serviceName: "Signature cut",
  startsAt: "2026-08-15T11:30:00Z",
  durationMinutes: 45,
  pricePesewas: 8500,
  status: "pending",
};

test("booking state changes follow the documented lifecycle", () => {
  assert.equal(canTransition("pending", "confirmed"), true);
  assert.equal(canTransition("declined", "confirmed"), false);
  assert.equal(transitionBooking(pending, "confirmed").status, "confirmed");
  assert.throws(() => transitionBooking({ ...pending, status: "completed" }, "pending"));
});

test("slot generation respects duration and blocked periods", () => {
  assert.deepEqual(
    generateSlots({ open: "09:00", close: "12:00", durationMinutes: 60, blocked: [["10:00", "11:00"]] }),
    ["09:00", "11:00"],
  );
});

test("confirmed overlap and Ghana cedi formatting are deterministic", () => {
  const existing = [{ ...pending, id: "confirmed-1", status: "confirmed" as const }];
  assert.equal(hasConfirmedConflict({ ...pending, id: "request-2", status: "confirmed" }, existing), true);
  assert.equal(formatGhs(8500), "GHS 85");
  assert.equal(formatGhs(null), "Price on request");
});

test("repeated demo submission replaces the matching pending request", () => {
  const replacement = { ...pending, id: "request-2", note: "Updated note" };
  const merged = mergePendingRequest([pending], replacement);
  assert.deepEqual(merged.map((item) => item.id), ["request-2"]);
});

test("booking dates begin in the future and skip closed Sundays", () => {
  const dates = nextBookableDates(new Date("2026-08-15T12:00:00Z"));
  assert.deepEqual(dates.map(([, , iso]) => iso), [
    "2026-08-17", "2026-08-18", "2026-08-19", "2026-08-20",
    "2026-08-21", "2026-08-22", "2026-08-24",
  ]);
});
