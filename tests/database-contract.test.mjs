import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../supabase/migrations/20260815000000_initial_craftslot.sql",
  import.meta.url,
);
const seedUrl = new URL("../supabase/seed.sql", import.meta.url);
const migration = await readFile(migrationUrl, "utf8");
const seed = await readFile(seedUrl, "utf8");

function functionDefinition(name) {
  const definition = migration.match(
    new RegExp(`create or replace function public\\.${name}\\b[\\s\\S]*?\\$\\$;`, "i"),
  )?.[0];

  assert.ok(definition, `missing ${name} function`);
  return definition;
}

test("declares the complete CraftSlot data model with RLS", () => {
  for (const table of [
    "profiles",
    "businesses",
    "services",
    "weekly_hours",
    "time_off",
    "bookings",
    "booking_events",
  ]) {
    assert.match(migration, new RegExp(`create table public\\.${table}\\b`, "i"));
    assert.match(
      migration,
      new RegExp(`alter table public\\.${table} enable row level security`, "i"),
    );
  }

  assert.match(migration, /timezone text not null default 'Africa\/Accra'/i);
  assert.match(migration, /check \(timezone = 'Africa\/Accra'\)/i);
});

test("lets PostgreSQL reject overlapping confirmed bookings", () => {
  assert.match(migration, /create extension if not exists btree_gist/i);
  assert.match(migration, /constraint bookings_no_overlapping_confirmed/i);
  assert.match(
    migration,
    /exclude using gist \([\s\S]*business_id with =[\s\S]*tstzrange\(starts_at, ends_at, '\[\)'\) with &&[\s\S]*where \(status = 'confirmed'\)/i,
  );
});

test("locks privileged RPCs to a fixed empty search path", () => {
  for (const rpc of ["available_slots", "request_booking", "transition_booking"]) {
    const definition = functionDefinition(rpc);
    assert.match(definition, /security definer/i);
    assert.match(definition, /set search_path = ''/i);
    assert.match(
      migration,
      new RegExp(`revoke all on function public\\.${rpc}\\([\\s\\S]*?from PUBLIC`, "i"),
    );
  }

  assert.match(migration, /grant execute on function public\.available_slots[\s\S]*to anon, authenticated/i);
  assert.match(migration, /grant execute on function public\.request_booking[\s\S]*to authenticated/i);
  assert.match(migration, /grant execute on function public\.transition_booking[\s\S]*to authenticated/i);
});

test("computes slots from opening hours while excluding absence and confirmed bookings", () => {
  const definition = functionDefinition("available_slots");
  assert.match(definition, /from public\.weekly_hours/i);
  assert.match(definition, /from public\.time_off/i);
  assert.match(definition, /from public\.bookings/i);
  assert.match(definition, /booking\.status = 'confirmed'/i);
  assert.match(definition, /at time zone v_timezone/i);
});

test("forces booking creation and status changes through audited functions", () => {
  assert.match(migration, /create trigger bookings_record_event/i);
  assert.match(migration, /'booking_created'/i);
  assert.match(migration, /'status_changed'/i);
  assert.match(migration, /only the business owner can accept or decline/i);
  assert.match(migration, /only the customer can cancel a pending request/i);
  assert.match(migration, /p_new_status in \('completed', 'no_show'\)/i);
  assert.match(migration, /only the business owner can complete or mark a no-show/i);
  assert.doesNotMatch(
    migration,
    /grant\s+(?:insert|update|delete)[^;]*on\s+public\.bookings/i,
  );
});

test("seed data never fabricates or hard-codes an auth user", () => {
  assert.match(seed, /from auth\.users/i);
  assert.match(seed, /if v_owner_id is null/i);
  assert.doesNotMatch(seed, /insert into auth\.users/i);
  assert.match(seed, /'Africa\/Accra'/i);
});
