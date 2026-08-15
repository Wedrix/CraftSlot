begin;

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists btree_gist with schema extensions;

-- btree_gist is installed in extensions, so include it while defining the
-- exclusion constraint. Runtime functions below use an empty search_path.
set local search_path = public, extensions;

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  phone text,
  avatar_url text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint profiles_full_name_check
    check (pg_catalog.char_length(pg_catalog.btrim(full_name)) between 1 and 80),
  constraint profiles_phone_check
    check (phone is null or pg_catalog.char_length(pg_catalog.btrim(phone)) between 7 and 24)
);

create table public.businesses (
  id uuid primary key default extensions.gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id) on delete cascade,
  name text not null,
  slug text not null unique,
  description text,
  phone text,
  address text,
  timezone text not null default 'Africa/Accra',
  slot_interval_minutes integer not null default 30,
  minimum_notice_hours integer not null default 2,
  booking_horizon_days integer not null default 30,
  is_active boolean not null default true,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint businesses_name_check
    check (pg_catalog.char_length(pg_catalog.btrim(name)) between 2 and 100),
  constraint businesses_slug_check
    check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' and pg_catalog.char_length(slug) between 3 and 80),
  constraint businesses_description_check
    check (description is null or pg_catalog.char_length(description) <= 1000),
  constraint businesses_phone_check
    check (phone is null or pg_catalog.char_length(pg_catalog.btrim(phone)) between 7 and 24),
  constraint businesses_timezone_check check (timezone = 'Africa/Accra'),
  constraint businesses_slot_interval_check
    check (slot_interval_minutes between 5 and 120 and slot_interval_minutes % 5 = 0),
  constraint businesses_notice_check check (minimum_notice_hours between 0 and 168),
  constraint businesses_horizon_check check (booking_horizon_days between 1 and 180)
);

create table public.services (
  id uuid primary key default extensions.gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  name text not null,
  description text,
  duration_minutes integer not null,
  price_pesewas integer not null default 0,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint services_name_check
    check (pg_catalog.char_length(pg_catalog.btrim(name)) between 2 and 100),
  constraint services_description_check
    check (description is null or pg_catalog.char_length(description) <= 1000),
  constraint services_duration_check
    check (duration_minutes between 15 and 480 and duration_minutes % 5 = 0),
  constraint services_price_check check (price_pesewas between 0 and 100000000),
  constraint services_sort_order_check check (sort_order between 0 and 10000),
  constraint services_business_name_unique unique (business_id, name),
  constraint services_id_business_unique unique (id, business_id)
);

-- PostgreSQL day numbers are used: 0 = Sunday through 6 = Saturday.
-- A single interval per day is deliberate for the 48-hour project scope.
create table public.weekly_hours (
  business_id uuid not null references public.businesses (id) on delete cascade,
  day_of_week smallint not null,
  opens_at time without time zone,
  closes_at time without time zone,
  is_open boolean not null default true,
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (business_id, day_of_week),
  constraint weekly_hours_day_check check (day_of_week between 0 and 6),
  constraint weekly_hours_times_check check (
    (is_open and opens_at is not null and closes_at is not null and opens_at < closes_at)
    or
    (not is_open and opens_at is null and closes_at is null)
  )
);

create table public.time_off (
  id uuid primary key default extensions.gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  reason text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint time_off_period_check check (ends_at > starts_at),
  constraint time_off_reason_check
    check (reason is null or pg_catalog.char_length(reason) <= 300)
);

create table public.bookings (
  id uuid primary key default extensions.gen_random_uuid(),
  business_id uuid not null references public.businesses (id) on delete cascade,
  service_id uuid not null,
  customer_id uuid not null references public.profiles (id) on delete cascade,
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  status text not null default 'pending',
  customer_note text,
  status_note text,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint bookings_service_business_fk
    foreign key (service_id, business_id)
    references public.services (id, business_id) on delete cascade,
  constraint bookings_period_check check (ends_at > starts_at),
  constraint bookings_status_check
    check (status in ('pending', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show')),
  constraint bookings_customer_note_check
    check (customer_note is null or pg_catalog.char_length(customer_note) <= 500),
  constraint bookings_status_note_check
    check (status_note is null or pg_catalog.char_length(status_note) <= 500)
);

-- Pending requests may compete for a slot, but the database is the final
-- authority: at most one request can become confirmed for a business period.
alter table public.bookings
  add constraint bookings_no_overlapping_confirmed
  exclude using gist (
    business_id with =,
    pg_catalog.tstzrange(starts_at, ends_at, '[)') with &&
  )
  where (status = 'confirmed');

create table public.booking_events (
  id bigint generated always as identity primary key,
  booking_id uuid not null references public.bookings (id) on delete cascade,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  from_status text,
  to_status text not null,
  note text,
  created_at timestamptz not null default pg_catalog.now(),
  constraint booking_events_type_check
    check (event_type in ('booking_created', 'status_changed')),
  constraint booking_events_from_status_check
    check (from_status is null or from_status in ('pending', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show')),
  constraint booking_events_to_status_check
    check (to_status in ('pending', 'confirmed', 'declined', 'cancelled', 'completed', 'no_show')),
  constraint booking_events_note_check
    check (note is null or pg_catalog.char_length(note) <= 500)
);

create index services_business_active_idx
  on public.services (business_id, is_active, sort_order);
create index time_off_business_period_idx
  on public.time_off (business_id, starts_at, ends_at);
create index bookings_business_start_idx
  on public.bookings (business_id, starts_at);
create index bookings_customer_start_idx
  on public.bookings (customer_id, starts_at desc);
create index booking_events_booking_created_idx
  on public.booking_events (booking_id, created_at);

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := pg_catalog.now();
  return new;
end;
$$;

create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();

create trigger businesses_touch_updated_at
before update on public.businesses
for each row execute function public.touch_updated_at();

create trigger services_touch_updated_at
before update on public.services
for each row execute function public.touch_updated_at();

create trigger weekly_hours_touch_updated_at
before update on public.weekly_hours
for each row execute function public.touch_updated_at();

create trigger bookings_touch_updated_at
before update on public.bookings
for each row execute function public.touch_updated_at();

-- The auth trigger owns the profile insert so clients cannot manufacture
-- profiles for other auth users. The empty search_path prevents object shadowing.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (
    new.id,
    pg_catalog.left(
      coalesce(
        nullif(pg_catalog.btrim(new.raw_user_meta_data ->> 'full_name'), ''),
        nullif(pg_catalog.split_part(coalesce(new.email, ''), '@', 1), ''),
        'CraftSlot user'
      ),
      80
    )
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function public.handle_new_user();

-- Cover auth users that existed before this migration.
insert into public.profiles (id, full_name)
select
  users.id,
  pg_catalog.left(
    coalesce(
      nullif(pg_catalog.btrim(users.raw_user_meta_data ->> 'full_name'), ''),
      nullif(pg_catalog.split_part(coalesce(users.email, ''), '@', 1), ''),
      'CraftSlot user'
    ),
    80
  )
from auth.users as users
on conflict (id) do nothing;

-- Audit rows are trigger-owned and immutable to API clients. auth.uid() still
-- reflects the caller inside a security-definer function, preserving attribution.
create or replace function public.record_booking_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.booking_events (
      booking_id,
      actor_id,
      event_type,
      from_status,
      to_status,
      note
    )
    values (
      new.id,
      auth.uid(),
      'booking_created',
      null,
      new.status,
      new.customer_note
    );
  elsif old.status is distinct from new.status then
    insert into public.booking_events (
      booking_id,
      actor_id,
      event_type,
      from_status,
      to_status,
      note
    )
    values (
      new.id,
      auth.uid(),
      'status_changed',
      old.status,
      new.status,
      new.status_note
    );
  end if;

  return new;
end;
$$;

create trigger bookings_record_event
after insert or update of status on public.bookings
for each row execute function public.record_booking_event();

alter table public.profiles enable row level security;
alter table public.businesses enable row level security;
alter table public.services enable row level security;
alter table public.weekly_hours enable row level security;
alter table public.time_off enable row level security;
alter table public.bookings enable row level security;
alter table public.booking_events enable row level security;

create policy profiles_select_permitted
on public.profiles
for select
to authenticated
using (
  id = (select auth.uid())
  or exists (
    select 1
    from public.bookings as booking
    join public.businesses as business on business.id = booking.business_id
    where booking.customer_id = profiles.id
      and business.owner_id = (select auth.uid())
  )
);

create policy profiles_update_own
on public.profiles
for update
to authenticated
using (id = (select auth.uid()))
with check (id = (select auth.uid()));

create policy businesses_read_active
on public.businesses
for select
to anon, authenticated
using (is_active or owner_id = (select auth.uid()));

create policy businesses_manage_own
on public.businesses
for all
to authenticated
using (owner_id = (select auth.uid()))
with check (owner_id = (select auth.uid()));

create policy services_read_active
on public.services
for select
to anon, authenticated
using (
  exists (
    select 1
    from public.businesses as business
    where business.id = services.business_id
      and (business.is_active and services.is_active or business.owner_id = (select auth.uid()))
  )
);

create policy services_manage_own
on public.services
for all
to authenticated
using (
  exists (
    select 1 from public.businesses as business
    where business.id = services.business_id
      and business.owner_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.businesses as business
    where business.id = services.business_id
      and business.owner_id = (select auth.uid())
  )
);

create policy weekly_hours_read_active
on public.weekly_hours
for select
to anon, authenticated
using (
  exists (
    select 1 from public.businesses as business
    where business.id = weekly_hours.business_id
      and (business.is_active or business.owner_id = (select auth.uid()))
  )
);

create policy weekly_hours_manage_own
on public.weekly_hours
for all
to authenticated
using (
  exists (
    select 1 from public.businesses as business
    where business.id = weekly_hours.business_id
      and business.owner_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.businesses as business
    where business.id = weekly_hours.business_id
      and business.owner_id = (select auth.uid())
  )
);

create policy time_off_manage_own
on public.time_off
for all
to authenticated
using (
  exists (
    select 1 from public.businesses as business
    where business.id = time_off.business_id
      and business.owner_id = (select auth.uid())
  )
)
with check (
  exists (
    select 1 from public.businesses as business
    where business.id = time_off.business_id
      and business.owner_id = (select auth.uid())
  )
);

create policy bookings_read_participant
on public.bookings
for select
to authenticated
using (
  customer_id = (select auth.uid())
  or exists (
    select 1 from public.businesses as business
    where business.id = bookings.business_id
      and business.owner_id = (select auth.uid())
  )
);

create policy booking_events_read_participant
on public.booking_events
for select
to authenticated
using (
  exists (
    select 1
    from public.bookings as booking
    join public.businesses as business on business.id = booking.business_id
    where booking.id = booking_events.booking_id
      and (
        booking.customer_id = (select auth.uid())
        or business.owner_id = (select auth.uid())
      )
  )
);

-- Public availability exposes only computed timestamps for active businesses.
-- It bypasses RLS deliberately, validates its inputs, and cannot leak time-off reasons.
create or replace function public.available_slots(
  p_service_id uuid,
  p_date date
)
returns table (
  starts_at timestamptz,
  ends_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_business_id uuid;
  v_timezone text;
  v_duration integer;
  v_interval integer;
  v_notice integer;
  v_horizon integer;
  v_today date;
begin
  if p_service_id is null or p_date is null then
    raise exception 'Service and date are required' using errcode = '22023';
  end if;

  select
    service.business_id,
    business.timezone,
    service.duration_minutes,
    business.slot_interval_minutes,
    business.minimum_notice_hours,
    business.booking_horizon_days
  into
    v_business_id,
    v_timezone,
    v_duration,
    v_interval,
    v_notice,
    v_horizon
  from public.services as service
  join public.businesses as business on business.id = service.business_id
  where service.id = p_service_id
    and service.is_active
    and business.is_active;

  if not found then
    raise exception 'Active service not found' using errcode = 'P0002';
  end if;

  v_today := (pg_catalog.now() at time zone v_timezone)::date;

  if p_date < v_today or p_date > v_today + v_horizon then
    return;
  end if;

  return query
  select
    generated.local_start at time zone v_timezone as starts_at,
    (generated.local_start + pg_catalog.make_interval(mins => v_duration)) at time zone v_timezone as ends_at
  from public.weekly_hours as hours
  cross join lateral pg_catalog.generate_series(
    p_date + hours.opens_at,
    (p_date + hours.closes_at) - pg_catalog.make_interval(mins => v_duration),
    pg_catalog.make_interval(mins => v_interval)
  ) as generated(local_start)
  where hours.business_id = v_business_id
    and hours.day_of_week = extract(dow from p_date)::smallint
    and hours.is_open
    and generated.local_start at time zone v_timezone
      >= pg_catalog.now() + pg_catalog.make_interval(hours => v_notice)
    and not exists (
      select 1
      from public.time_off as absence
      where absence.business_id = v_business_id
        and pg_catalog.tstzrange(absence.starts_at, absence.ends_at, '[)')
          && pg_catalog.tstzrange(
            generated.local_start at time zone v_timezone,
            (generated.local_start + pg_catalog.make_interval(mins => v_duration)) at time zone v_timezone,
            '[)'
          )
    )
    and not exists (
      select 1
      from public.bookings as booking
      where booking.business_id = v_business_id
        and booking.status = 'confirmed'
        and pg_catalog.tstzrange(booking.starts_at, booking.ends_at, '[)')
          && pg_catalog.tstzrange(
            generated.local_start at time zone v_timezone,
            (generated.local_start + pg_catalog.make_interval(mins => v_duration)) at time zone v_timezone,
            '[)'
          )
    )
  order by 1;
end;
$$;

-- Booking writes go through this RPC so callers cannot choose a customer,
-- business, duration, status, or arbitrary time outside published availability.
create or replace function public.request_booking(
  p_service_id uuid,
  p_starts_at timestamptz,
  p_customer_note text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_business_id uuid;
  v_duration integer;
  v_booking public.bookings%rowtype;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_service_id is null or p_starts_at is null then
    raise exception 'Service and start time are required' using errcode = '22023';
  end if;

  if pg_catalog.char_length(coalesce(p_customer_note, '')) > 500 then
    raise exception 'Customer note is too long' using errcode = '22023';
  end if;

  select service.business_id, service.duration_minutes
  into v_business_id, v_duration
  from public.services as service
  join public.businesses as business on business.id = service.business_id
  where service.id = p_service_id
    and service.is_active
    and business.is_active;

  if not found then
    raise exception 'Active service not found' using errcode = 'P0002';
  end if;

  if not exists (
    select 1
    from public.available_slots(
      p_service_id,
      (p_starts_at at time zone 'Africa/Accra')::date
    ) as slot
    where slot.starts_at = p_starts_at
  ) then
    raise exception 'Requested time is not available' using errcode = '22023';
  end if;

  insert into public.bookings (
    business_id,
    service_id,
    customer_id,
    starts_at,
    ends_at,
    customer_note
  )
  values (
    v_business_id,
    p_service_id,
    v_user_id,
    p_starts_at,
    p_starts_at + pg_catalog.make_interval(mins => v_duration),
    nullif(pg_catalog.btrim(p_customer_note), '')
  )
  returning * into v_booking;

  return v_booking;
end;
$$;

-- This is the sole status mutation path. Role checks and the database
-- exclusion constraint jointly protect the workflow from forged transitions
-- and concurrent double-confirmation.
create or replace function public.transition_booking(
  p_booking_id uuid,
  p_new_status text,
  p_note text default null
)
returns public.bookings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_booking public.bookings%rowtype;
  v_owner_id uuid;
  v_is_owner boolean;
  v_is_customer boolean;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if p_booking_id is null or p_new_status is null then
    raise exception 'Booking and new status are required' using errcode = '22023';
  end if;

  if p_new_status not in ('confirmed', 'declined', 'cancelled', 'completed', 'no_show') then
    raise exception 'Unsupported booking status' using errcode = '22023';
  end if;

  if pg_catalog.char_length(coalesce(p_note, '')) > 500 then
    raise exception 'Status note is too long' using errcode = '22023';
  end if;

  select booking.*
  into v_booking
  from public.bookings as booking
  where booking.id = p_booking_id
  for update;

  if not found then
    raise exception 'Booking not found' using errcode = 'P0002';
  end if;

  select business.owner_id
  into v_owner_id
  from public.businesses as business
  where business.id = v_booking.business_id;

  v_is_owner := v_owner_id = v_user_id;
  v_is_customer := v_booking.customer_id = v_user_id;

  if not v_is_owner and not v_is_customer then
    raise exception 'Not permitted to change this booking' using errcode = '42501';
  end if;

  if v_booking.status = 'pending' and p_new_status in ('confirmed', 'declined') then
    if not v_is_owner then
      raise exception 'Only the business owner can accept or decline a request' using errcode = '42501';
    end if;
  elsif v_booking.status = 'pending' and p_new_status = 'cancelled' then
    if not v_is_customer then
      raise exception 'Only the customer can cancel a pending request' using errcode = '42501';
    end if;
  elsif v_booking.status = 'confirmed' and p_new_status in ('completed', 'no_show') then
    if not v_is_owner then
      raise exception 'Only the business owner can complete or mark a no-show' using errcode = '42501';
    end if;
  elsif v_booking.status = 'confirmed' and p_new_status = 'cancelled' then
    null; -- Either participant may cancel a confirmed booking.
  else
    raise exception 'Invalid transition from % to %', v_booking.status, p_new_status
      using errcode = '22023';
  end if;

  if p_new_status = 'confirmed' then
    if v_booking.starts_at <= pg_catalog.now() then
      raise exception 'Past bookings cannot be confirmed' using errcode = '22023';
    end if;

    if not exists (
      select 1
      from public.services as service
      join public.businesses as business on business.id = service.business_id
      where service.id = v_booking.service_id
        and service.business_id = v_booking.business_id
        and service.is_active
        and business.is_active
    ) then
      raise exception 'The service is no longer bookable' using errcode = '22023';
    end if;

    if exists (
      select 1
      from public.time_off as absence
      where absence.business_id = v_booking.business_id
        and pg_catalog.tstzrange(absence.starts_at, absence.ends_at, '[)')
          && pg_catalog.tstzrange(v_booking.starts_at, v_booking.ends_at, '[)')
    ) then
      raise exception 'The business is unavailable during this booking' using errcode = '22023';
    end if;
  end if;

  update public.bookings as booking
  set
    status = p_new_status,
    status_note = nullif(pg_catalog.btrim(p_note), '')
  where booking.id = p_booking_id
  returning booking.* into v_booking;

  return v_booking;
exception
  when exclusion_violation then
    raise exception 'Another booking is already confirmed for this time'
      using errcode = '23P01';
end;
$$;

-- Revoke default PUBLIC function access before granting the two intentional
-- API surfaces. Table writes for bookings/events remain RPC/trigger-only.
revoke all on function public.touch_updated_at() from PUBLIC;
revoke all on function public.handle_new_user() from PUBLIC;
revoke all on function public.record_booking_event() from PUBLIC;
revoke all on function public.available_slots(uuid, date) from PUBLIC, anon, authenticated;
revoke all on function public.request_booking(uuid, timestamptz, text) from PUBLIC, anon, authenticated;
revoke all on function public.transition_booking(uuid, text, text) from PUBLIC, anon, authenticated;

revoke all on table
  public.profiles,
  public.businesses,
  public.services,
  public.weekly_hours,
  public.time_off,
  public.bookings,
  public.booking_events
from PUBLIC, anon, authenticated;

grant usage on schema public to anon, authenticated;

grant select on public.businesses, public.services, public.weekly_hours
to anon, authenticated;

grant select on public.profiles, public.time_off, public.bookings, public.booking_events
to authenticated;

grant update (full_name, phone, avatar_url) on public.profiles
to authenticated;

grant insert, update on public.businesses, public.services
to authenticated;

grant insert, update, delete on public.weekly_hours, public.time_off
to authenticated;

grant execute on function public.available_slots(uuid, date)
to anon, authenticated;

grant execute on function public.request_booking(uuid, timestamptz, text)
to authenticated;

grant execute on function public.transition_booking(uuid, text, text)
to authenticated;

commit;
