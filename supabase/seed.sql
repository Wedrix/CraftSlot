-- The auth schema owns users. Do not fabricate auth rows in a seed file.
-- If a user already exists, this creates a small Kwame's Cuts demo catalogue;
-- otherwise it exits cleanly and can be rerun after the first sign-up.
do $seed$
declare
  v_owner_id uuid;
  v_business_id uuid;
begin
  select users.id
  into v_owner_id
  from auth.users as users
  order by users.created_at, users.id
  limit 1;

  if v_owner_id is null then
    raise notice 'CraftSlot seed skipped: create an auth user, then rerun supabase/seed.sql';
  else
    insert into public.profiles (id, full_name)
    select
      users.id,
      pg_catalog.left(
        coalesce(
          nullif(pg_catalog.btrim(users.raw_user_meta_data ->> 'full_name'), ''),
          nullif(pg_catalog.split_part(coalesce(users.email, ''), '@', 1), ''),
          'Kwame Mensah'
        ),
        80
      )
    from auth.users as users
    where users.id = v_owner_id
    on conflict (id) do nothing;

    insert into public.businesses (
      owner_id,
      name,
      slug,
      description,
      phone,
      address,
      timezone,
      slot_interval_minutes,
      minimum_notice_hours,
      booking_horizon_days
    )
    values (
      v_owner_id,
      'Kwame''s Cuts',
      'kwames-cuts-' || pg_catalog.left(pg_catalog.replace(v_owner_id::text, '-', ''), 8),
      'Neighbourhood barber appointments without the waiting-room guesswork.',
      '+233 20 000 0000',
      'Accra, Ghana',
      'Africa/Accra',
      30,
      2,
      30
    )
    on conflict (owner_id) do update
    set
      name = excluded.name,
      description = excluded.description,
      phone = excluded.phone,
      address = excluded.address,
      timezone = excluded.timezone,
      is_active = true
    returning id into v_business_id;

    insert into public.services (
      business_id,
      name,
      description,
      duration_minutes,
      price_pesewas,
      sort_order
    )
    values
      (v_business_id, 'Signature cut', 'Signature haircut with finishing.', 45, 8500, 5),
      (v_business_id, 'Classic cut', 'Clean haircut with finishing.', 45, 6000, 10),
      (v_business_id, 'Beard trim', 'Shape-up and beard line.', 30, 3500, 20),
      (v_business_id, 'Cut and beard', 'Haircut and beard service.', 60, 8500, 30)
    on conflict (business_id, name) do update
    set
      description = excluded.description,
      duration_minutes = excluded.duration_minutes,
      price_pesewas = excluded.price_pesewas,
      sort_order = excluded.sort_order,
      is_active = true;

    insert into public.weekly_hours (
      business_id,
      day_of_week,
      opens_at,
      closes_at,
      is_open
    )
    select
      v_business_id,
      day_number::smallint,
      time '09:00',
      time '18:00',
      true
    from pg_catalog.generate_series(1, 6) as days(day_number)
    on conflict (business_id, day_of_week) do update
    set
      opens_at = excluded.opens_at,
      closes_at = excluded.closes_at,
      is_open = excluded.is_open;
  end if;
end;
$seed$;
