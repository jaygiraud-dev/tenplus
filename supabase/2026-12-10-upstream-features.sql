-- Features brought over from the original OS on 2026-12-10. Tables and columns only, no data.
-- Already part of schema.sql; run this file on a database made before that date.
-- Safe to run again. Run it in the Supabase SQL editor.
--
-- 1. Gifts: free Shopify orders find their gift by a scrambled email (no readable email stored).
-- 2. Content › Library refreshes live as clips come in.
-- 3. Retail accounts get a street address.
-- 4. Sponsors: people we back with product who give something back.
-- 5. The model refresher: any change to a forecast input stamps settings.model_inputs_changed_at,
--    and the app re-runs the forecast and cost per unit by itself.
-- 6. The campaign calendar (Launch plan › Calendar) and its queued posts. Empty to start:
--    add your own year's moments on the screen.

-- 1 ── gifts ↔ Shopify orders
alter table public.shopify_orders add column if not exists email_hash text;
create index if not exists shopify_orders_email_hash_idx on public.shopify_orders (email_hash) where email_hash is not null;

-- 2 ── Library live
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'content_footage') then
    alter publication supabase_realtime add table public.content_footage;
  end if;
end $$;

-- 3 ── a street address per retail account
alter table public.crm_accounts add column if not exists address text;

-- 4 ── sponsors
create table if not exists public.sponsors (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  added_by       text,
  updated_by     text,
  name           text not null check (btrim(name) <> ''),
  what_they_do   text,
  how_we_know_them text,
  contact_name   text,
  email          text,
  phone          text,
  instagram      text,
  address1       text,
  address2       text,
  city           text,
  state          text,
  zip            text,
  country        text not null default 'US',
  stage          text not null default 'talking'
                 check (stage in ('talking', 'agreed', 'active', 'paused', 'ended')),
  stage_at       timestamptz not null default now(),
  stage_why      text,
  stage_history  jsonb not null default '[]'::jsonb,
  we_give        jsonb not null default '[]'::jsonb,
  they_give      jsonb not null default '[]'::jsonb,
  discount_code  text,
  discount_pct   numeric,
  events         jsonb not null default '[]'::jsonb,
  review_after   text,
  notes          text
);
create index if not exists sponsors_stage_idx on public.sponsors (stage);

create or replace function public.sponsors_touch()
returns trigger language plpgsql set search_path = public as $$
declare who text;
begin
  new.updated_at := now();
  new.name := btrim(new.name);
  new.email := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.discount_code := nullif(upper(btrim(coalesce(new.discount_code, ''))), '');
  new.country := coalesce(nullif(upper(btrim(coalesce(new.country, ''))), ''), 'US');
  who := case when public.creators_who() = 'the OS' then coalesce(new.updated_by, new.added_by, 'the OS') else public.creators_who() end;
  if tg_op = 'INSERT' then
    new.added_by := coalesce(new.added_by, who);
    new.stage_at := coalesce(new.stage_at, now());
    new.stage_history := jsonb_build_array(jsonb_build_object('from', null, 'to', new.stage, 'at', now(), 'by', who, 'why', nullif(btrim(coalesce(new.stage_why, '')), '')));
  elsif new.stage is distinct from old.stage then
    if new.stage_why is not distinct from old.stage_why then new.stage_why := null; end if;
    new.stage_at := now();
    new.stage_history := coalesce(old.stage_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'from', old.stage, 'to', new.stage, 'at', now(), 'by', who, 'why', nullif(btrim(coalesce(new.stage_why, '')), '')));
  else
    new.stage_history := old.stage_history;
  end if;
  return new;
end $$;
drop trigger if exists sponsors_touch on public.sponsors;
create trigger sponsors_touch before insert or update on public.sponsors
  for each row execute function public.sponsors_touch();

alter table public.gifts add column if not exists sponsor_id uuid references public.sponsors(id) on delete set null;
alter table public.gifts add column if not exists sponsor_event text;
create index if not exists gifts_sponsor_idx on public.gifts (sponsor_id) where sponsor_id is not null;

insert into public.seeding_campaigns (name, campaign_date, end_date, audience_type, status, seed_pack, budget_mode, notes)
select 'Sponsorships 2027', '2027-01-01', '2027-12-31', 'gift', 'confirmed', 'other', 'actual',
       'Product we send sponsors for their events. Costs come from Sales & Marketing › Creators & Press › Sponsors.'
where not exists (select 1 from public.seeding_campaigns where name = 'Sponsorships 2027');

alter table public.sponsors enable row level security;
drop policy if exists "auth all sponsors" on public.sponsors;
create policy "auth all sponsors" on public.sponsors for all to authenticated using (true) with check (true);

-- 5 ── the model refresher's stamp
create or replace function public.touch_model_inputs() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into settings (key, value, updated_at)
  values ('model_inputs_changed_at', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), now())
  on conflict (key) do update set value = excluded.value, updated_at = excluded.updated_at;
  return null;
end $$;

do $$
declare t text;
begin
  foreach t in array array['vendor_prices','bom_items','skus','cogs_tiers','raw_inventory','vendor_lead_times',
                           'cash_readings','cash_anchors','channels','events','financing_events','people','pack_formats']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('drop trigger if exists %I on public.%I', t || '_model_inputs', t);
      execute format('create trigger %I after insert or update or delete on public.%I for each statement execute function public.touch_model_inputs()', t || '_model_inputs', t);
    end if;
  end loop;
end $$;

-- The vendor cards (tenplus row 3) hold some prices too.
drop trigger if exists tenplus_model_inputs on public.tenplus;
create trigger tenplus_model_inputs after update on public.tenplus
  for each row when (new.id = 3 and new.tasks is distinct from old.tasks)
  execute function public.touch_model_inputs();

drop trigger if exists finance_settings_model_inputs on public.finance_settings;
create trigger finance_settings_model_inputs after insert or update on public.finance_settings
  for each row when (new.key in ('prod_cogs_per_can','msrp_per_can','production_mix','production_target_date',
    'production_run_overrides','pack_lineup_active','pack_lineups','sales_mix','growth_engine_drivers','copacker_vendor_id'))
  execute function public.touch_model_inputs();

-- 6 ── the campaign calendar
create table if not exists public.campaign_moments (
  id            text primary key,
  year          integer not null,
  name          text not null,
  starts        date,
  ends          date,
  date_note     text,
  call          text not null check (call in ('big', 'light', 'skip', 'inside')),
  inside_of     text references public.campaign_moments(id) on delete set null,
  why           text,
  campaign      text,
  status        text not null default 'not_started'
                check (status in ('not_started', 'researching', 'waiting', 'approved', 'running', 'done', 'skipped')),
  status_at     timestamptz not null default now(),
  status_why    text,
  status_history jsonb not null default '[]'::jsonb,
  plan_text     text,
  plan_doc      text,
  planned_at    timestamptz,
  answer        text check (answer in ('yes', 'change', 'skip')),
  answer_note   text,
  answer_by     text,
  answer_at     timestamptz,
  result        text,
  result_at     timestamptz,
  plan_data     jsonb,
  applied_at    timestamptz,
  applied_by    text,
  gantt_task_id text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    text
);
create index if not exists campaign_moments_year_idx on public.campaign_moments (year, starts);

create or replace function public.campaign_moments_who()
returns text language sql stable as $$
  select coalesce(
    nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', ''),
    nullif(current_setting('tenplus.change_by', true), ''),
    'the OS')
$$;

create or replace function public.campaign_moments_touch()
returns trigger language plpgsql set search_path = public as $$
declare who text := public.campaign_moments_who();
begin
  new.updated_at := now();
  if who = 'the OS' then who := coalesce(new.updated_by, 'the OS'); end if;
  if tg_op = 'INSERT' then
    new.status_at := coalesce(new.status_at, now());
    new.status_history := jsonb_build_array(jsonb_build_object('from', null, 'to', new.status, 'at', now(), 'by', who, 'why', new.status_why));
  elsif new.status is distinct from old.status then
    new.status_at := now();
    new.status_history := coalesce(old.status_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'from', old.status, 'to', new.status, 'at', now(), 'by', who,
      'why', nullif(btrim(coalesce(new.status_why, '')), '')));
  else
    new.status_history := old.status_history;
  end if;
  return new;
end $$;
drop trigger if exists campaign_moments_touch on public.campaign_moments;
create trigger campaign_moments_touch before insert or update on public.campaign_moments
  for each row execute function public.campaign_moments_touch();

create table if not exists public.campaign_posts (
  id             uuid primary key default gen_random_uuid(),
  moment_id      text not null references public.campaign_moments(id) on delete cascade,
  week_of        date not null,
  account        text,
  title          text not null,
  direction      text,
  reference      text,
  reference_note text,
  pillar         text,
  format         text,
  status         text not null default 'queued' check (status in ('queued', 'released', 'dropped')),
  card_id        uuid,
  released_at    timestamptz,
  dropped_why    text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  unique (moment_id, week_of, title)
);
create index if not exists campaign_posts_week_idx on public.campaign_posts (status, week_of);

alter table public.campaign_moments enable row level security;
alter table public.campaign_posts enable row level security;
drop policy if exists "auth all campaign_moments" on public.campaign_moments;
create policy "auth all campaign_moments" on public.campaign_moments for all to authenticated using (true) with check (true);
drop policy if exists "auth all campaign_posts" on public.campaign_posts;
create policy "auth all campaign_posts" on public.campaign_posts for all to authenticated using (true) with check (true);

do $$
declare t text;
begin
  foreach t in array array['sponsors', 'campaign_moments', 'campaign_posts'] loop
    if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
       and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
    -- Members only, like every TenPlus table (supabase/team-access.sql).
    execute format('drop policy if exists "team members only" on public.%I', t);
    execute format('create policy "team members only" on public.%I as restrictive for all to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', t);
  end loop;
end $$;

notify pgrst, 'reload schema';
