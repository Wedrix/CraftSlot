#!/usr/bin/env node

const required = [
  "SUPABASE_URL",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_OWNER_EMAIL",
  "SUPABASE_OWNER_PASSWORD",
  "SUPABASE_CUSTOMER_EMAIL",
  "SUPABASE_CUSTOMER_PASSWORD",
];

let step = "configuration";

function check(value) {
  if (!value) throw new Error(step);
}

function pass(label, id = "") {
  console.log(`PASS ${label}${id ? ` ${id}` : ""}`);
}

function jwtRole(token) {
  try {
    const payload = token.split(".")[1];
    return payload ? JSON.parse(Buffer.from(payload, "base64url").toString()).role : null;
  } catch {
    return null;
  }
}

async function main() {
  check(required.every((name) => typeof process.env[name] === "string" && process.env[name].length > 0));

  const baseUrl = process.env.SUPABASE_URL.replace(/\/$/, "");
  const key = process.env.SUPABASE_PUBLISHABLE_KEY;
  const parsedUrl = new URL(baseUrl);
  check(parsedUrl.protocol === "https:" && !parsedUrl.username && !parsedUrl.password);
  check(!key.startsWith("sb_secret_") && jwtRole(key) !== "service_role");
  check(process.env.SUPABASE_OWNER_EMAIL.toLowerCase() !== process.env.SUPABASE_CUSTOMER_EMAIL.toLowerCase());
  pass(step);

  async function call(path, { token = key, method = "GET", body, headers = {} } = {}) {
    const response = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        ...headers,
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // A non-JSON response is always rejected by the checks below.
    }
    return { response, data };
  }

  async function ok(path, options) {
    const result = await call(path, options);
    check(result.response.ok);
    return result.data;
  }

  async function denied(path, options, code) {
    const result = await call(path, options);
    check(!result.response.ok && result.data?.code === code);
  }

  async function signIn(email, password) {
    const data = await ok("/auth/v1/token?grant_type=password", {
      method: "POST",
      body: { email, password },
    });
    check(typeof data?.access_token === "string" && typeof data?.user?.id === "string");
    return data;
  }

  step = "auth-owner";
  const owner = await signIn(process.env.SUPABASE_OWNER_EMAIL, process.env.SUPABASE_OWNER_PASSWORD);
  pass(step, owner.user.id);

  step = "auth-customer";
  const customer = await signIn(process.env.SUPABASE_CUSTOMER_EMAIL, process.env.SUPABASE_CUSTOMER_PASSWORD);
  check(customer.user.id !== owner.user.id);
  pass(step, customer.user.id);

  step = "owner-business";
  const businesses = await ok(
    `/rest/v1/businesses?select=id&owner_id=eq.${owner.user.id}&is_active=eq.true&limit=1`,
    { token: owner.access_token },
  );
  check(Array.isArray(businesses) && businesses.length === 1);
  const businessId = businesses[0].id;
  pass(step, businessId);

  step = "active-service";
  const services = await ok(
    `/rest/v1/services?select=id,business_id&business_id=eq.${businessId}&is_active=eq.true&limit=20`,
    { token: owner.access_token },
  );
  check(Array.isArray(services) && services.length > 0);

  const dayInAccra = (offset) => {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone: "Africa/Accra",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date(Date.now() + offset * 86_400_000));
    const value = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return `${value.year}-${value.month}-${value.day}`;
  };

  let service;
  let slot;
  for (const candidate of services) {
    for (let day = 1; day <= 30 && !slot; day += 1) {
      const slots = await ok("/rest/v1/rpc/available_slots", {
        method: "POST",
        body: { p_service_id: candidate.id, p_date: dayInAccra(day) },
      });
      if (Array.isArray(slots) && slots.length > 0) {
        service = candidate;
        slot = slots[0];
      }
    }
    if (slot) break;
  }
  check(service && typeof slot?.starts_at === "string" && typeof slot?.ends_at === "string");
  pass(step, service.id);

  const rpc = (name, body, token) => ok(`/rest/v1/rpc/${name}`, { method: "POST", body, token });
  const row = (data) => (Array.isArray(data) ? data[0] : data);
  const requestBody = (suffix) => ({
    p_service_id: service.id,
    p_starts_at: slot.starts_at,
    p_customer_note: `live-contract-${suffix}-${Date.now()}`,
  });

  step = "request-first";
  const first = row(await rpc("request_booking", requestBody("first"), customer.access_token));
  check(first?.status === "pending" && first.customer_id === customer.user.id);
  pass(step, first.id);

  step = "request-second";
  const second = row(await rpc("request_booking", requestBody("second"), customer.access_token));
  check(second?.status === "pending" && second.customer_id === customer.user.id && second.id !== first.id);
  pass(step, second.id);

  step = "customer-confirm-denied";
  await denied(
    "/rest/v1/rpc/transition_booking",
    {
      method: "POST",
      token: customer.access_token,
      body: { p_booking_id: first.id, p_new_status: "confirmed", p_note: "authorization check" },
    },
    "42501",
  );
  pass(step, first.id);

  step = "owner-confirm";
  const confirmed = row(await rpc(
    "transition_booking",
    { p_booking_id: first.id, p_new_status: "confirmed", p_note: "live contract check" },
    owner.access_token,
  ));
  check(confirmed?.id === first.id && confirmed.status === "confirmed");
  pass(step, first.id);

  step = "overlap-rejected";
  await denied(
    "/rest/v1/rpc/transition_booking",
    {
      method: "POST",
      token: owner.access_token,
      body: { p_booking_id: second.id, p_new_status: "confirmed", p_note: "overlap check" },
    },
    "23P01",
  );
  pass(step, second.id);

  const bookingQuery = `/rest/v1/bookings?select=id,customer_id,status&id=in.(${first.id},${second.id})`;
  const validateBookings = (rows) => {
    check(Array.isArray(rows) && rows.length === 2);
    check(rows.every((booking) => booking.customer_id === customer.user.id));
    check(rows.some((booking) => booking.id === first.id && booking.status === "confirmed"));
    check(rows.some((booking) => booking.id === second.id && booking.status === "pending"));
  };

  step = "customer-booking-read";
  validateBookings(await ok(bookingQuery, { token: customer.access_token }));
  pass(step);

  step = "owner-booking-read";
  validateBookings(await ok(bookingQuery, { token: owner.access_token }));
  pass(step);

  const eventQuery = `/rest/v1/booking_events?select=booking_id,actor_id,event_type,from_status,to_status&booking_id=in.(${first.id},${second.id})`;
  const validateEvents = (events) => {
    check(Array.isArray(events) && events.length === 3);
    check(events.some((event) => event.booking_id === first.id && event.event_type === "booking_created" && event.actor_id === customer.user.id));
    check(events.some((event) => event.booking_id === first.id && event.from_status === "pending" && event.to_status === "confirmed" && event.actor_id === owner.user.id));
    check(events.some((event) => event.booking_id === second.id && event.event_type === "booking_created" && event.actor_id === customer.user.id));
  };

  step = "customer-event-read";
  validateEvents(await ok(eventQuery, { token: customer.access_token }));
  pass(step);

  step = "owner-event-read";
  validateEvents(await ok(eventQuery, { token: owner.access_token }));
  pass(step);

  step = "direct-insert-denied";
  await denied(
    "/rest/v1/bookings",
    {
      method: "POST",
      token: customer.access_token,
      headers: { Prefer: "return=representation" },
      body: {
        business_id: businessId,
        service_id: service.id,
        customer_id: customer.user.id,
        starts_at: slot.starts_at,
        ends_at: slot.ends_at,
        status: "pending",
      },
    },
    "42501",
  );
  pass(step);
  pass("live-supabase");
}

main().catch(() => {
  console.error(`FAIL ${step}`);
  process.exitCode = 1;
});
