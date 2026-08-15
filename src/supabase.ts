import type { BookingStatus } from "./domain";

const url = import.meta.env.VITE_SUPABASE_URL?.replace(/\/$/, "");
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
const sessionKey = "craftslot.supabase.session";

type Session = { access_token: string; user: { id: string; email?: string } };

function session(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(sessionKey) ?? "null") as Session | null;
  } catch {
    return null;
  }
}

export const backendConfigured = Boolean(url && key);

export type AvailableSlot = { starts_at: string; ends_at: string };

async function request<T>(path: string, init: RequestInit = {}, authenticated = false): Promise<T> {
  if (!url || !key) throw new Error("Supabase is not configured.");
  const accessToken = authenticated ? session()?.access_token : null;
  const response = await fetch(`${url}${path}`, {
    ...init,
    headers: {
      apikey: key,
      Authorization: `Bearer ${accessToken ?? key}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const body = (await response.json().catch(() => null)) as T | { message?: string } | null;
  if (!response.ok) {
    throw new Error((body as { message?: string } | null)?.message ?? "The service could not complete the request.");
  }
  return body as T;
}

export async function signIn(email: string, password: string) {
  const result = await request<Session>("/auth/v1/token?grant_type=password", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
  localStorage.setItem(sessionKey, JSON.stringify(result));
  return result.user;
}

export async function getAvailableSlots(serviceId: string, date: string) {
  return request<AvailableSlot[]>("/rest/v1/rpc/available_slots", {
    method: "POST",
    body: JSON.stringify({ p_service_id: serviceId, p_date: date }),
  });
}

export async function createBooking(serviceId: string, startsAt: string, note: string) {
  return request<{ id: string }>(
    "/rest/v1/rpc/request_booking",
    { method: "POST", body: JSON.stringify({ p_service_id: serviceId, p_starts_at: startsAt, p_customer_note: note }) },
    true,
  );
}

export async function updateBookingStatus(id: string, status: BookingStatus, note = "") {
  return request<{ id: string }>(
    "/rest/v1/rpc/transition_booking",
    { method: "POST", body: JSON.stringify({ p_booking_id: id, p_new_status: status, p_note: note }) },
    true,
  );
}
