-- Team & access: who can sign in, their role, and what each role can open.
--
-- * app_users  — the team. Only these emails can create an account or see any data.
-- * app_roles  — what a role means: which sections it can open, and whether it can manage the team.
--                super_admin always has everything; Dylan sets what admin and member mean
--                (hamburger menu › Team & access).
-- * create_team_account(email, password) — the sign-in screen's "Create account": works only for
--   an email on the team that has no account yet.
-- * Every TenPlus table and storage bucket gets a RESTRICTIVE policy: signed-in is not enough,
--   the person must be on the team. So an account made any other way sees nothing.
--
-- Already part of schema.sql; this file is the same block on its own, to add it to a database
-- made before it existed. Safe to run again. Dylan adds anyone else in the app.

create table if not exists public.app_roles (
  role text primary key,
  label text not null,
  rank integer not null default 0,
  sections jsonb not null default '[]'::jsonb,
  can_manage_team boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.app_users (
  email text primary key check (email = lower(btrim(email)) and email like '%@%'),
  name text not null default '',
  person text,
  role text not null default 'member' references public.app_roles(role) on update cascade,
  added_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.app_roles (role, label, rank, sections, can_manage_team) values
  ('super_admin', 'Super admin', 100, '["dashboard","gantt","finance","marketing","operations","mail","files"]', true),
  ('admin', 'Admin', 50, '["dashboard","gantt","finance","marketing","operations","mail","files"]', false),
  ('member', 'Member', 10, '["dashboard","gantt","marketing","mail","files"]', false)
on conflict (role) do nothing;

create or replace function public.my_email() returns text
  language sql stable as $$ select lower(coalesce(auth.jwt() ->> 'email', '')) $$;

create or replace function public.is_team_member() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.app_users where email = public.my_email()) $$;

create or replace function public.is_super_admin() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.app_users where email = public.my_email() and role = 'super_admin') $$;

create or replace function public.can_manage_team() returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.app_users u join public.app_roles r on r.role = u.role
                  where u.email = public.my_email() and r.can_manage_team) $$;

-- The super admin role always keeps everything, and the team always keeps one super admin.
create or replace function public.app_roles_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then
    if old.role in ('super_admin', 'admin', 'member') then raise exception 'The % role is built in and can''t be removed', old.label; end if;
    return old;
  end if;
  if new.role = 'super_admin' then
    new.sections := '["dashboard","gantt","finance","marketing","operations","mail","files"]'::jsonb;
    new.can_manage_team := true;
  end if;
  new.updated_at := now();
  new.updated_by := nullif(public.my_email(), '');
  return new;
end $$;
drop trigger if exists app_roles_guard on public.app_roles;
create trigger app_roles_guard before insert or update or delete on public.app_roles
  for each row execute function public.app_roles_guard();

create or replace function public.app_users_guard() returns trigger language plpgsql as $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.role = 'super_admin'
     and (tg_op = 'DELETE' or new.role <> 'super_admin')
     and not exists (select 1 from public.app_users where role = 'super_admin' and email <> old.email) then
    raise exception 'The team needs at least one super admin';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.email := lower(btrim(new.email));
  new.updated_at := now();
  if tg_op = 'INSERT' then new.added_by := coalesce(new.added_by, nullif(public.my_email(), '')); end if;
  return new;
end $$;
drop trigger if exists app_users_guard on public.app_users;
create trigger app_users_guard before insert or update or delete on public.app_users
  for each row execute function public.app_users_guard();

alter table public.app_roles enable row level security;
alter table public.app_users enable row level security;
drop policy if exists "team reads roles" on public.app_roles;
drop policy if exists "team managers write roles" on public.app_roles;
drop policy if exists "team reads team" on public.app_users;
drop policy if exists "team managers write team" on public.app_users;
create policy "team reads roles" on public.app_roles for select to authenticated using ((select public.is_team_member()));
create policy "team managers write roles" on public.app_roles for all to authenticated
  using ((select public.can_manage_team())) with check ((select public.can_manage_team()));
create policy "team reads team" on public.app_users for select to authenticated using ((select public.is_team_member()));
create policy "team managers write team" on public.app_users for all to authenticated
  using ((select public.can_manage_team())) with check ((select public.can_manage_team()));
grant select, insert, update, delete on public.app_roles, public.app_users to authenticated, service_role;

-- "Create account" on the sign-in screen. Only for an email on the team with no account yet.
create or replace function public.create_team_account(p_email text, p_password text) returns text
  language plpgsql security definer set search_path = public, auth, extensions as
$$
declare e text := lower(btrim(coalesce(p_email, ''))); uid uuid := gen_random_uuid();
begin
  if not exists (select 1 from public.app_users where email = e) then raise exception 'not_invited'; end if;
  if exists (select 1 from auth.users where lower(email) = e) then raise exception 'account_exists'; end if;
  if length(coalesce(p_password, '')) < 8 then raise exception 'password_short'; end if;
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change_token_new, email_change)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', e,
          extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}', '{}', now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, uid::text,
          jsonb_build_object('sub', uid::text, 'email', e, 'email_verified', true), 'email', now(), now(), now());
  return 'created';
end
$$;
revoke all on function public.create_team_account(text, text) from public;
grant execute on function public.create_team_account(text, text) to anon, authenticated;

-- Members only: every TenPlus table and bucket. RESTRICTIVE policies are ANDed with the
-- existing ones, so being signed in is no longer enough on its own.
do $members$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'p') and c.relname = lower(c.relname)
             and c.relname not in ('_prisma_migrations', 'app_users', 'app_roles')
  loop
    execute format('alter table public.%I enable row level security', r.relname);
    execute format('drop policy if exists "team members only" on public.%I', r.relname);
    execute format('create policy "team members only" on public.%I as restrictive for all to authenticated using ((select public.is_team_member())) with check ((select public.is_team_member()))', r.relname);
  end loop;
end $members$;

drop policy if exists "tenplus buckets: team members only" on storage.objects;
create policy "tenplus buckets: team members only" on storage.objects as restrictive for all to authenticated
  using (bucket_id not in ('brand-docs', 'content-assets', 'content-media', 'receipts', 'vendor-docs') or (select public.is_team_member()))
  with check (bucket_id not in ('brand-docs', 'content-assets', 'content-media', 'receipts', 'vendor-docs') or (select public.is_team_member()));

insert into public.app_users (email, name, person, role, added_by) values
  ('dylan@gherbal.com', 'Dylan', 'dylan', 'super_admin', 'setup'),
  ('hendra@gherbal.com', 'Hendra', 'hendra', 'admin', 'setup')
on conflict (email) do nothing;
