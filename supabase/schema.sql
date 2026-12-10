
create extension if not exists pgcrypto with schema extensions;

-- PostgreSQL database dump


-- Dumped from database version 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)
-- Dumped by pg_dump version 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

-- Name: public; Type: SCHEMA; Schema: -; Owner: -

CREATE SCHEMA IF NOT EXISTS public;

-- Name: SCHEMA public; Type: COMMENT; Schema: -; Owner: -

-- Name: category_rule_hit(uuid); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.category_rule_hit(rule_id uuid) RETURNS void
    LANGUAGE sql SECURITY DEFINER
    AS $$
  update public.category_rules set hits = hits + 1, last_hit_at = now() where id = rule_id;
$$;

-- Name: category_rules_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.category_rules_touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin new.updated_at = now(); return new; end $$;

-- Name: company_resources_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.company_resources_touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$ begin new.updated_at := now(); return new; end $$;

-- Name: content_experiments_deleted(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.content_experiments_deleted() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', nullif(current_setting('tenplus.change_by', true), ''), 'the OS');
begin
  insert into public.content_plan_log (kind, ref, ref_name, changed_by, summary, why, before)
  values ('experiment', old.id::text, old.name, who, 'Deleted', nullif(current_setting('tenplus.change_reason', true), ''), to_jsonb(old));
  return old;
end $$;

-- Name: content_plan_log_frozen(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.content_plan_log_frozen() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  raise exception 'content_plan_log is append-only';
end $$;

-- Name: content_plan_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.content_plan_touch() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  is_section boolean := tg_table_name = 'content_plan_sections';
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email',
                       nullif(current_setting('tenplus.change_by', true), ''),
                       nullif(new.updated_by, ''), 'the OS');
  why text := coalesce(nullif(current_setting('tenplus.change_reason', true), ''), nullif(new.change_why, ''));
  newj jsonb := to_jsonb(new);
  oldj jsonb;
  changed text;
  nm text := case when is_section then newj->>'title' else newj->>'name' end;
  refid text := case when is_section then newj->>'key' else newj->>'id' end;
begin
  new.updated_at := now();
  new.updated_by := who;
  if tg_op = 'INSERT' then
    insert into public.content_plan_log (kind, ref, ref_name, changed_by, summary, why, after)
    values (case when is_section then 'section' else 'experiment' end, refid, nm, who, 'Added', why, newj);
    new.change_why := null;
    return new;
  end if;
  oldj := to_jsonb(old);
  select string_agg(k, ', ' order by k) into changed
    from jsonb_object_keys(newj) k
   where k not in ('updated_at', 'updated_by', 'change_why', 'flag_dismissed_for', 'created_at')
     and (oldj -> k) is distinct from (newj -> k);
  new.change_why := null;
  if changed is null then return new; end if;
  insert into public.content_plan_log (kind, ref, ref_name, changed_by, summary, why, before, after)
  values (case when is_section then 'section' else 'experiment' end, refid, nm, who, 'Changed ' || changed, why,
          (select jsonb_object_agg(k, oldj -> k) from unnest(string_to_array(changed, ', ')) k),
          (select jsonb_object_agg(k, newj -> k) from unnest(string_to_array(changed, ', ')) k));
  return new;
end $$;

-- Name: creators_lifecycle(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.creators_lifecycle() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare n integer; nm text := coalesce(nullif(new.name, ''), '@' || new.handle, 'Creator');
begin
  if (old.stage = 'dropped') = (new.stage = 'dropped') then return new; end if;
  if new.stage = 'dropped' then
    n := public.relationship_close_threads('creator', new.id::text,
           nm || ' dropped ' || to_char((now() at time zone 'America/Vancouver')::date, 'YYYY-MM-DD'));
    insert into public.relationship_log (kind, ref_id, name, action, reason, by_who, via, cascade)
    values ('creator', new.id::text, nm, 'retire', nullif(btrim(coalesce(new.stage_why, '')), ''), public.creators_who(), 'os', jsonb_build_object('threads_closed', n));
  else
    insert into public.relationship_log (kind, ref_id, name, action, by_who, via, cascade)
    values ('creator', new.id::text, nm, 'reactivate', public.creators_who(), 'os', jsonb_build_object('stage', new.stage));
  end if;
  return new;
end $$;

-- Name: creators_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.creators_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.stage_at := coalesce(new.stage_at, now());
    if jsonb_array_length(coalesce(new.stage_history, '[]'::jsonb)) = 0 then
      new.stage_history := jsonb_build_array(jsonb_build_object('from', null, 'to', new.stage, 'at', now(), 'by', case when public.creators_who() = 'the OS' then coalesce(new.updated_by, 'the OS') else public.creators_who() end, 'why', new.stage_why));
    end if;
  elsif new.stage is distinct from old.stage then
    new.stage_at := now();
    new.stage_history := coalesce(old.stage_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'from', old.stage, 'to', new.stage, 'at', now(),
      'by', case when public.creators_who() = 'the OS' then coalesce(new.updated_by, 'the OS') else public.creators_who() end,
      'why', nullif(btrim(coalesce(new.stage_why, '')), '')));
  else
    new.stage_history := old.stage_history;   -- the history is the trigger's alone
  end if;
  return new;
end $$;

-- Name: creators_who(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.creators_who() RETURNS text
    LANGUAGE sql STABLE
    AS $$
  select coalesce(
    nullif(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', ''),
    nullif(current_setting('tenplus.change_by', true), ''),
    'the OS')
$$;

-- Name: crm_accounts_lifecycle(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.crm_accounts_lifecycle() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  was_lost boolean := coalesce(old.stage, '') = 'passed';
  is_lost  boolean := coalesce(new.stage, '') = 'passed';
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', 'the OS');
  why text;
  n integer; q integer;
begin
  if was_lost = is_lost then return new; end if;
  if is_lost then
    why := coalesce(new.name, 'This account') || ' passed ' || to_char((now() at time zone 'America/Vancouver')::date, 'YYYY-MM-DD');
    n := public.relationship_close_threads('retailer', new.id::text, why);
    update public.outreach_sends set status = 'cancelled', error = 'Account passed before it went'
     where account_id = new.id and status = 'queued';
    get diagnostics q = row_count;
    insert into public.relationship_log (kind, ref_id, name, action, reason, by_who, via, cascade)
    values ('retailer', new.id::text, new.name, 'retire', null, who, 'os', jsonb_build_object('threads_closed', n, 'emails_cancelled', q));
  else
    insert into public.relationship_log (kind, ref_id, name, action, reason, by_who, via, cascade)
    values ('retailer', new.id::text, new.name, 'reactivate', null, who, 'os', jsonb_build_object('stage', new.stage));
  end if;
  return new;
end $$;

-- Name: crm_accounts_state_note(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.crm_accounts_state_note() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  note text;
begin
  if coalesce(new.state, '') = '' then return new; end if;
  if tg_op = 'UPDATE' and upper(coalesce(old.state, '')) = upper(new.state) then return new; end if;
  note := public.state_rules_note(new.state, new.account_type,
    case when tg_op = 'INSERT' or coalesce(old.state, '') = '' then 'at creation' else 'after the state changed from ' || upper(old.state) end);
  if note is null then return new; end if;
  insert into public.crm_activities (account_id, kind, summary) values (new.id, 'note', note);
  return new;
end $$;

-- Name: deck_snapshot_single_current(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.deck_snapshot_single_current() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  if new.is_current then
    update public.deck_snapshots set is_current = false
     where id <> new.id and is_current;
  end if;
  return new;
end $$;

-- Name: deck_view(text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.deck_view(p_token text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    AS $$
declare
  lnk public.deck_links%rowtype;
  snap public.deck_snapshots%rowtype;
begin
  select * into lnk from public.deck_links where token = p_token and not revoked;
  if not found then return null; end if;

  if lnk.snapshot_id is not null then
    select * into snap from public.deck_snapshots where id = lnk.snapshot_id;
  else
    select * into snap from public.deck_snapshots where is_current order by published_at desc limit 1;
  end if;
  if not found then return null; end if;

  update public.deck_links
     set view_count = view_count + 1,
         last_viewed_at = now(),
         first_viewed_at = coalesce(first_viewed_at, now())
   where id = lnk.id;

  return jsonb_build_object(
    'recipient', lnk.recipient,
    'published_at', snap.published_at,
    'label', snap.label,
    'data', snap.data
  );
end $$;

-- Name: events_lifecycle(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.events_lifecycle() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  was_lost boolean := coalesce(old.status, '') = 'cancelled';
  is_lost  boolean := coalesce(new.status, '') = 'cancelled';
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', 'the OS');
  n integer;
begin
  if was_lost = is_lost then return new; end if;
  if is_lost then
    n := public.relationship_close_threads('event', new.id::text,
           coalesce(new.name, 'This event') || ' cancelled ' || to_char((now() at time zone 'America/Vancouver')::date, 'YYYY-MM-DD'));
    insert into public.relationship_log (kind, ref_id, name, action, by_who, via, cascade)
    values ('event', new.id::text, new.name, 'retire', who, 'os', jsonb_build_object('threads_closed', n));
  else
    insert into public.relationship_log (kind, ref_id, name, action, by_who, via, cascade)
    values ('event', new.id::text, new.name, 'reactivate', who, 'os', jsonb_build_object('status', new.status));
  end if;
  return new;
end $$;

-- Name: exec_sql(text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.exec_sql(query text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  result  jsonb;
  trimmed text := lower(ltrim(query));
begin
  if trimmed like 'select%'
     or trimmed like 'with%'
     or trimmed like 'values%'
     or trimmed like 'table %' then
    execute format('select coalesce(jsonb_agg(row_to_json(t)), ''[]''::jsonb) from (%s) t', query)
      into result;
    return result;
  else
    execute query;
    return jsonb_build_object('ok', true);
  end if;
end;
$$;

-- Name: financing_events_lifecycle(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.financing_events_lifecycle() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  was_lost boolean := coalesce(old.stage, '') in ('passed', 'dropped');
  is_lost  boolean := coalesce(new.stage, '') in ('passed', 'dropped');
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', 'the OS');
  nm text := coalesce(new.counterparty, new.label, new.id::text);
  why text;
  n integer;
begin
  if new.parent_id is null or was_lost = is_lost then return new; end if;
  if is_lost then
    why := nm || ' ' || new.stage || ' ' || to_char((now() at time zone 'America/Vancouver')::date, 'YYYY-MM-DD')
           || coalesce(' — ' || nullif(btrim(coalesce(new.pass_reason, '')), ''), '');
    n := public.relationship_close_threads('investor', new.id::text, why);
    insert into public.relationship_log (kind, ref_id, name, action, reason, by_who, via, cascade)
    values ('investor', new.id::text, nm, 'retire', nullif(btrim(coalesce(new.pass_reason, '')), ''), who, 'os',
            jsonb_build_object('stage', new.stage, 'threads_closed', n));
  else
    insert into public.relationship_log (kind, ref_id, name, action, reason, by_who, via, cascade)
    values ('investor', new.id::text, nm, 'reactivate', null, who, 'os', jsonb_build_object('stage', new.stage));
  end if;
  return new;
end $$;

-- Name: gift_campaign_costs(uuid); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.gift_campaign_costs(cid uuid) RETURNS TABLE(n integer, product numeric, shipping numeric)
    LANGUAGE sql STABLE
    SET search_path TO 'public'
    AS $$
  select count(*)::integer, coalesce(sum(cost_product), 0), coalesce(sum(cost_shipping), 0)
  from public.gifts where campaign_id = cid and status <> 'idea'
$$;

-- Name: gift_email_hash(text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.gift_email_hash(e text) RETURNS text
    LANGUAGE sql IMMUTABLE
    AS $$
  select case when nullif(btrim(coalesce(e, '')), '') is null then null
              else left(encode(sha256(convert_to(lower(btrim(e)), 'UTF8')), 'hex'), 32) end
$$;

-- Name: gift_status_rank(text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.gift_status_rank(s text) RETURNS integer
    LANGUAGE sql IMMUTABLE
    AS $$
  select array_position(array['idea', 'need_address', 'ready_to_order', 'order_created', 'shipped', 'delivered'], s)
$$;

-- Name: gifts_before_delete(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.gifts_before_delete() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if public.gift_status_rank(old.status) >= public.gift_status_rank('order_created') or old.shopify_order_name is not null then
    raise exception 'This gift was ordered, so it can''t be deleted — move it back to Idea with a why';
  end if;
  insert into public.gift_log (gift_id, name, action, why, by_who, row)
  values (old.id, old.name, 'delete', nullif(current_setting('tenplus.change_reason', true), ''), public.creators_who(), to_jsonb(old));
  return old;
end $$;

-- Name: gifts_rollup(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.gifts_rollup() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if tg_op in ('UPDATE', 'DELETE') and old.campaign_id is not null then
    update public.seeding_campaigns set audience_type = audience_type where id = old.campaign_id and audience_type = 'gift';
  end if;
  if tg_op in ('INSERT', 'UPDATE') and new.campaign_id is not null
     and (tg_op = 'INSERT' or new.campaign_id is distinct from old.campaign_id or new.status is distinct from old.status
          or new.cost_product is distinct from old.cost_product or new.cost_shipping is distinct from old.cost_shipping) then
    update public.seeding_campaigns set audience_type = audience_type where id = new.campaign_id and audience_type = 'gift';
  end if;
  return null;
end $$;

-- Name: gifts_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.gifts_touch() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $_$
declare who text; cans integer; post numeric;
begin
  new.updated_at := now();
  new.name := btrim(new.name);
  new.email := nullif(lower(btrim(coalesce(new.email, ''))), '');
  new.email_hash := public.gift_email_hash(new.email);
  new.country := coalesce(nullif(upper(btrim(coalesce(new.country, ''))), ''), 'US');
  if new.country in ('USA', 'UNITED STATES', 'UNITED STATES OF AMERICA') then new.country := 'US'; end if;
  new.shopify_order_name := nullif(btrim(coalesce(new.shopify_order_name, '')), '');
  if new.shopify_order_name ~ '^[0-9]+$' then new.shopify_order_name := '#' || new.shopify_order_name; end if;

  if tg_op = 'INSERT' or new.pack is distinct from old.pack then
    cans := case new.pack when '4-pack' then 4 when '8-pack' then 8 else 0 end;
    if new.cost_product is null or (tg_op = 'UPDATE' and new.cost_product is not distinct from old.cost_product) then
      new.cost_product := cans * 2;
    end if;
    if new.cost_shipping is null or (tg_op = 'UPDATE' and new.cost_shipping is not distinct from old.cost_shipping) then
      select outbound_ship_cost into post from public.pack_formats where id = new.pack;
      new.cost_shipping := coalesce(post, 0);
    end if;
  end if;

  if public.gift_status_rank(new.status) >= public.gift_status_rank('ready_to_order')
     and (nullif(btrim(coalesce(new.address1, '')), '') is null or nullif(btrim(coalesce(new.city, '')), '') is null
          or nullif(btrim(coalesce(new.state, '')), '') is null or nullif(btrim(coalesce(new.zip, '')), '') is null) then
    raise exception 'A gift needs a full address (street, city, state, ZIP) before Ready to order';
  end if;
  if public.gift_status_rank(new.status) >= public.gift_status_rank('shipped') and new.ship_date is null then
    raise exception 'A gift can''t be Shipped without a ship date';
  end if;
  if new.status = 'delivered' and new.delivered_at is null then
    raise exception 'A gift can''t be Delivered without a delivery date';
  end if;

  who := case when public.creators_who() = 'the OS' then coalesce(new.updated_by, new.added_by, 'the OS') else public.creators_who() end;
  if tg_op = 'INSERT' then
    new.added_by := coalesce(new.added_by, who);
    new.status_at := coalesce(new.status_at, now());
    new.status_history := jsonb_build_array(jsonb_build_object('from', null, 'to', new.status, 'at', now(), 'by', who, 'why', nullif(btrim(coalesce(new.status_why, '')), '')));
  elsif new.status is distinct from old.status then
    if new.status_why is not distinct from old.status_why then new.status_why := null; end if;
    if new.status = 'idea' and public.gift_status_rank(old.status) >= public.gift_status_rank('order_created')
       and nullif(btrim(coalesce(new.status_why, '')), '') is null then
      raise exception 'Say why when you move an ordered gift back to Idea';
    end if;
    new.status_at := now();
    new.status_history := coalesce(old.status_history, '[]'::jsonb) || jsonb_build_array(jsonb_build_object(
      'from', old.status, 'to', new.status, 'at', now(), 'by', who,
      'why', nullif(btrim(coalesce(new.status_why, '')), '')));
  else
    new.status_history := old.status_history;
  end if;
  return new;
end $_$;

-- Name: ledger_adjustment_balanced(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.ledger_adjustment_balanced() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare dr numeric := 0; cr numeric := 0; l jsonb;
begin
  if jsonb_typeof(new.lines) <> 'array' or jsonb_array_length(new.lines) < 2 then
    raise exception 'an adjustment needs at least two lines';
  end if;
  for l in select * from jsonb_array_elements(new.lines) loop
    if coalesce(l->>'acct', '') = '' then raise exception 'every line names an account'; end if;
    dr := dr + coalesce((l->>'dr')::numeric, 0);
    cr := cr + coalesce((l->>'cr')::numeric, 0);
  end loop;
  if round(dr, 2) <> round(cr, 2) or dr = 0 then
    raise exception 'adjustment does not balance: debits % vs credits %', dr, cr;
  end if;
  return new;
end $$;

-- Name: outreach_guard_send(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.outreach_guard_send() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare c record;
begin
  select * into c from public.raise_caller();
  if c.role is distinct from 'authenticated' then return new; end if;
  if tg_op = 'INSERT' then
    raise exception 'outreach: emails are queued by the Send button (outreach-send), not written directly' using errcode = '42501';
  end if;
  if new.status is distinct from old.status and not (old.status = 'queued' and new.status = 'cancelled') then
    raise exception 'outreach: from the app an email can only be cancelled while it is queued' using errcode = '42501';
  end if;
  if (new.template_id, new.subject_key, new.subject, new.body_html, new.body_text, new.account_id, new.to_email,
      new.scheduled_at, new.sent_at, new.gmail_message_id, new.gmail_thread_id, new.queued_by,
      new.vendor_id, new.series_step, new.mailbox, new.gmail_draft_id)
     is distinct from
     (old.template_id, old.subject_key, old.subject, old.body_html, old.body_text, old.account_id, old.to_email,
      old.scheduled_at, old.sent_at, old.gmail_message_id, old.gmail_thread_id, old.queued_by,
      old.vendor_id, old.series_step, old.mailbox, old.gmail_draft_id) then
    raise exception 'outreach: a queued or sent email is not edited in place' using errcode = '42501';
  end if;
  return new;
end $$;

-- Name: po_line_vendor_guard(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.po_line_vendor_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  parent_vendor text;
begin
  select vendor_id into parent_vendor
    from public.purchase_orders
   where id = new.po_id;

  if parent_vendor is null then
    return new;                       -- parent has no vendor set; nothing to enforce
  end if;

  if new.vendor_id is null then
    new.vendor_id := parent_vendor;   -- inherit, so existing callers keep working
  elsif new.vendor_id <> parent_vendor then
    raise exception
      'PO line vendor "%" does not match purchase order vendor "%" — a purchase order is issued to exactly one vendor',
      new.vendor_id, parent_vendor
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

-- Name: po_vendor_change_guard(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.po_vendor_change_guard() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare
  clashing integer;
begin
  if new.vendor_id is not distinct from old.vendor_id then
    return new;
  end if;

  select count(*) into clashing
    from public.po_line_items
   where po_id = new.id
     and vendor_id is not null
     and vendor_id <> new.vendor_id;

  if clashing > 0 then
    raise exception
      'cannot change purchase order % to vendor "%" — % line(s) belong to "%"',
      new.po_number, new.vendor_id, clashing, old.vendor_id
      using errcode = 'check_violation';
  end if;

  return new;
end;
$$;

-- Name: production_date_unconfirm(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.production_date_unconfirm() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
begin
  if tg_op = 'INSERT' or new.txt is distinct from old.txt then
    insert into public.finance_settings (key, txt, updated_at)
    values ('production_date_confirmed', 'no', now())
    on conflict (key) do update set txt = 'no', updated_at = now()
    where public.finance_settings.txt is distinct from 'no';
  end if;
  return new;
end $$;

-- Name: prune_client_errors(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.prune_client_errors() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  delete from public.client_errors where created_at < now() - interval '7 days';
  return new;
end;
$$;

-- Name: raise_audit_append_only(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_audit_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  raise exception 'raise_audit is append-only' using errcode = '42501';
end $$;

-- Name: raise_audit_human(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_audit_human() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare c record;
begin
  select * into c from public.raise_caller();
  if tg_table_name = 'raise_prospects' then
    if tg_op = 'UPDATE' and new.eligibility_status is not distinct from old.eligibility_status then return new; end if;
    if tg_op = 'INSERT' and new.eligibility_status = 'unverified' then return new; end if;
    insert into public.raise_audit (job, actor, prospect_id, action, input, output)
    values ('app', coalesce(nullif(c.email, ''), c.role), new.id, 'eligibility',
            case when tg_op = 'UPDATE' then jsonb_build_object('status', old.eligibility_status) end,
            jsonb_build_object('status', new.eligibility_status, 'name', new.name, 'firm', new.firm));
  else
    insert into public.raise_audit (job, actor, action, input, output)
    values ('app', coalesce(nullif(c.email, ''), c.role), 'config', to_jsonb(old.config), to_jsonb(new.config));
  end if;
  return new;
end $$;

-- Name: raise_caller(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_caller() RETURNS TABLE(role text, email text)
    LANGUAGE sql STABLE
    AS $$
  select coalesce(nullif(current_setting('request.jwt.claim.role', true), ''),
                  nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', ''),
         lower(coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'email', ''))
$$;

-- Name: raise_guard_config(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_guard_config() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare c record;
begin
  select * into c from public.raise_caller();
  if c.role is distinct from 'authenticated' or not public.raise_is_approver(c.email) then
    raise exception 'raise: settings are changed by Hendra in the app (caller: %)', coalesce(nullif(c.email, ''), nullif(c.role, ''), 'none')
      using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  new.updated_by := c.email;
  return new;
end $$;

-- Name: raise_guard_eligibility(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_guard_eligibility() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare c record;
begin
  if tg_op = 'UPDATE' and new.eligibility_status is not distinct from old.eligibility_status then
    new.eligibility_set_by := old.eligibility_set_by;      -- the stamp follows the call, never set on its own
    new.eligibility_set_at := old.eligibility_set_at;
    new.updated_at := now();
    return new;
  end if;
  if tg_op = 'INSERT' and new.eligibility_status = 'unverified' then
    new.eligibility_set_by := null; new.eligibility_set_at := null;
    return new;
  end if;

  select * into c from public.raise_caller();
  if c.role is distinct from 'authenticated' then
    raise exception 'raise: eligibility is confirmed by Hendra in the app, never by a job (caller role: %)', coalesce(nullif(c.role, ''), 'none')
      using errcode = '42501';
  end if;
  if not public.raise_is_approver(c.email) then
    raise exception 'raise: % may not confirm investor eligibility', c.email using errcode = '42501';
  end if;
  new.eligibility_set_by := c.email;
  new.eligibility_set_at := now();
  new.updated_at := now();
  return new;
end $$;

-- Name: raise_guard_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_guard_touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare p public.raise_prospects; cfg jsonb; cap int; win int; used int;
begin
  if new.status not in ('drafting', 'drafted') then return new; end if;
  if tg_op = 'UPDATE' and old.status in ('drafting', 'drafted') then return new; end if;   -- already passed
  if new.kind = 'reply_in' then return new; end if;

  select * into p from public.raise_prospects where id = new.prospect_id;
  if p.eligibility_status is distinct from 'verified' then
    raise exception 'raise: % is not confirmed eligible — no draft', coalesce(p.name, new.prospect_id::text) using errcode = '42501';
  end if;
  if p.do_not_contact or (p.do_not_contact_until is not null and p.do_not_contact_until > current_date) then
    raise exception 'raise: % is do-not-contact', p.name using errcode = '42501';
  end if;

  if new.kind in ('intro_request', 'first_touch', 'follow_up', 'check_in', 'rapport') then
    if exists (select 1 from public.raise_touches x
                where x.prospect_id = new.prospect_id and x.id <> new.id and x.status = 'received' and x.warm_path_id is null) then
      raise exception 'raise: % wrote back — no more cold email; Hendra has the thread', p.name using errcode = '42501';
    end if;
    if exists (select 1 from public.raise_touches x
                where x.prospect_id = new.prospect_id and x.id <> new.id and x.status = 'discarded' and x.released_at is null
                  and x.kind in ('intro_request', 'first_touch', 'follow_up', 'check_in', 'rapport')) then
      raise exception 'raise: Hendra deleted the last draft to % — nothing more until Hendra chooses Redraft', p.name using errcode = '42501';
    end if;
  end if;

  if new.kind in ('intro_request', 'first_touch') or (new.kind = 'rapport' and new.series_step = 1) then
    select config into cfg from public.raise_config where id = 1;
    cap := nullif(cfg->'outreach'->>'weekly_first_touch_cap', '')::int;   -- null = no cap
    if cap is not null then
      win := coalesce((cfg->'outreach'->>'cap_window_days')::int, 7);
      perform pg_advisory_xact_lock(hashtext('raise_first_touch_cap'));   -- two drafters can't both take the last slot
      select count(*) into used from public.raise_touches
       where (kind in ('intro_request', 'first_touch') or (kind = 'rapport' and series_step = 1))
         and status in ('drafting', 'drafted', 'sent', 'replied', 'discarded')
         and created_at > now() - make_interval(days => win)
         and id <> new.id;
      if used >= cap then
        raise exception 'raise: weekly cap reached (% of % first touches in % days)', used, cap, win using errcode = '42501';
      end if;
    end if;
  end if;
  return new;
end $$;

-- Name: raise_is_approver(text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_is_approver(who text) RETURNS boolean
    LANGUAGE sql STABLE
    AS $$
  select coalesce(
    (select case when jsonb_array_length(coalesce(config->'eligibility'->'approvers', '[]'::jsonb)) = 0 then true
                 else exists (select 1 from jsonb_array_elements_text(config->'eligibility'->'approvers') a where lower(a) = lower(who)) end
       from public.raise_config where id = 1),
    false)
$$;

-- Name: raise_pass_blocks_contact(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_pass_blocks_contact() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare why text := coalesce(nullif(btrim(coalesce(new.pass_reason, '')), ''), 'passed');
begin
  if new.parent_id is null or new.stage is distinct from 'passed' then return new; end if;
  if old.stage is distinct from 'passed' then
    update public.raise_prospects
       set do_not_contact_until = greatest(coalesce(do_not_contact_until, current_date), (current_date + interval '1 year')::date),
           dnc_reason = why
     where event_id = new.id;
  elsif new.pass_reason is distinct from old.pass_reason then
    update public.raise_prospects set dnc_reason = why where event_id = new.id;
  end if;
  return new;
end $$;

-- Name: raise_sync_investor_name(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_sync_investor_name() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare f text := nullif(btrim(coalesce(new.firm, '')), '');
begin
  if new.event_id is null then return new; end if;
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and new.firm is not distinct from old.firm
     and new.event_id is not distinct from old.event_id then return new; end if;
  update public.financing_events
     set counterparty = new.name, label = coalesce(f, label), updated_at = now()
   where id = new.event_id
     and (counterparty is distinct from new.name or (f is not null and label is distinct from f));
  return new;
end $$;

-- Name: raise_touch_contact(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.raise_touch_contact() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
declare d date; ev uuid;
begin
  if new.status = 'received' then d := (coalesce(new.sent_at, new.created_at) at time zone 'America/Vancouver')::date;
  elsif new.status in ('sent', 'replied') and new.sent_at is not null then d := (new.sent_at at time zone 'America/Vancouver')::date;
  else return new; end if;
  if tg_op = 'UPDATE' and new.status is not distinct from old.status and new.sent_at is not distinct from old.sent_at then return new; end if;
  select event_id into ev from public.raise_prospects where id = new.prospect_id;
  if ev is null then return new; end if;
  update public.financing_events set last_contact = d, updated_at = now()
   where id = ev and (last_contact is null or last_contact < d);
  return new;
end $$;

-- Name: receive_shipment(uuid, date); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.receive_shipment(p_id uuid, p_on date DEFAULT CURRENT_DATE) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare
  s        public.shipments%rowtype;
  it       record;
  v_total  numeric;
  v_qty    numeric;
  v_alloc  numeric;
  v_landed numeric;
  v_rows   int := 0;
  v_value  numeric := 0;
begin
  select * into s from public.shipments where id = p_id for update;
  if not found then raise exception 'Shipment % not found', p_id; end if;
  if s.status = 'received' then raise exception 'Shipment is already received'; end if;
  if s.status = 'cancelled' then raise exception 'Shipment is cancelled'; end if;
  if s.po_id is not null and coalesce((select sum(qty) from public.inventory_ledger where source_type = 'po' and source_id = s.po_id), 0) > 0 then
    raise exception 'Its PO was already received in Purchasing — that stock is in';
  end if;

  select coalesce(sum(qty * unit_cost), 0), coalesce(sum(qty), 0) into v_total, v_qty
    from public.shipment_items where shipment_id = p_id;
  if v_qty = 0 then raise exception 'Shipment has no items to receive'; end if;

  for it in select * from public.shipment_items where shipment_id = p_id order by sort_order, code loop
    v_alloc  := coalesce(s.freight_cost, 0) * case when v_total > 0 then (it.qty * it.unit_cost) / v_total else it.qty / v_qty end;
    v_landed := round((it.qty * it.unit_cost + v_alloc)::numeric, 2);
    insert into public.inventory_ledger (occurred_on, code, vendor_id, description, qty, unit, unit_cost, total_cost, kind, source_type, source_id, note)
    values (coalesce(p_on, current_date), it.code, s.vendor_id, it.description, it.qty, it.unit,
            round(v_landed / it.qty, 6), v_landed, 'receipt', 'shipment', p_id,
            case when v_alloc > 0 then 'incl. freight ' || to_char(round(v_alloc, 2), 'FM999999990.00') else null end);
    update public.raw_inventory set on_hand = coalesce(on_hand, 0) + it.qty, updated_at = now() where code = it.code;
    if not found then
      insert into public.raw_inventory (code, vendor_id, ingredient, unit, on_hand, updated_at)
      values (it.code, s.vendor_id, it.description, it.unit, it.qty, now());
    end if;
    v_rows := v_rows + 1; v_value := v_value + v_landed;
  end loop;

  update public.shipments
     set status = 'received', received_at = now(), delivered_on = coalesce(delivered_on, coalesce(p_on, current_date)), receive_note = null, updated_at = now()
   where id = p_id;
  return jsonb_build_object('items', v_rows, 'value', v_value);
end $$;

-- Name: relationship_close_threads(text, text, text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.relationship_close_threads(p_kind text, p_id text, p_why text) RETURNS integer
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare n integer;
begin
  update public.mail_threads m
     set status = case when m.status = 'open' then 'done' else m.status end,
         whose_turn = case when m.status = 'open' then 'none' else m.whose_turn end,
         closed_reason = case when m.status = 'open' then p_why else m.closed_reason end,
         tasks = (select coalesce(jsonb_agg(case when coalesce(t->>'done_at', '') = '' and coalesce(t->>'dismissed_at', '') = ''
                                                  then t || jsonb_build_object('dismissed_at', now(), 'done_by', p_why, 'done_via', 'relationship')
                                                  else t end), '[]'::jsonb)
                    from jsonb_array_elements(coalesce(m.tasks, '[]'::jsonb)) t),
         updated_at = now()
   where m.relationship_kind = p_kind and m.relationship_id = p_id
     and (m.status = 'open' or exists (select 1 from jsonb_array_elements(coalesce(m.tasks, '[]'::jsonb)) t
                                        where coalesce(t->>'done_at', '') = '' and coalesce(t->>'dismissed_at', '') = ''));
  get diagnostics n = row_count;
  return n;
end $$;

-- Name: resource_open(text, text, text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.resource_open(p_token text, p_device text DEFAULT NULL::text, p_place text DEFAULT NULL::text) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  lnk public.resource_links%rowtype;
  res public.company_resources%rowtype;
  vid uuid;
begin
  select * into lnk from public.resource_links where token = p_token;
  if not found then return null; end if;
  if lnk.revoked_at is not null then return jsonb_build_object('revoked', true); end if;
  select * into res from public.company_resources where id = lnk.resource_id;
  if not found or res.convert_status <> 'done' then return null; end if;
  insert into public.resource_views (link_id, device, place)
    values (lnk.id, left(p_device, 80), left(p_place, 80))
    returning id into vid;
  return jsonb_build_object('view_id', vid, 'title', res.title, 'html', res.html);
end $$;

-- Name: resource_ping(text, uuid, integer); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.resource_ping(p_token text, p_view uuid, p_seconds integer) RETURNS boolean
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare n int;
begin
  update public.resource_views v
     set confirmed_at = coalesce(v.confirmed_at, now()),
         last_seen_at = now(),
         visible_seconds = least(
           v.visible_seconds + least(greatest(coalesce(p_seconds, 0), 0), 120),
           greatest(ceil(extract(epoch from now() - v.opened_at))::int, 0))
    from public.resource_links l
   where v.id = p_view and l.id = v.link_id and l.token = p_token and l.revoked_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- Name: roster_lifecycle(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.roster_lifecycle() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  o jsonb; nw jsonb; who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email', 'the OS');
  r record; n integer; day text := to_char((now() at time zone 'America/Vancouver')::date, 'YYYY-MM-DD');
begin
  if new.id <> 4 then return new; end if;
  begin o := old.tasks::jsonb; nw := new.tasks::jsonb; exception when others then return new; end;
  for r in
    select k.kind, k.lost, x->>'id' as id,
           coalesce(nullif(x->>'name', ''), nullif(x->>'contact', ''), x->>'outlet') ||
             case when k.kind = 'press' and coalesce(x->>'outlet', '') <> '' and coalesce(x->>'contact', '') <> '' then ' (' || (x->>'outlet') || ')' else '' end as name,
           coalesce(x->>'status', '') = k.lost as is_lost,
           coalesce((select y->>'status' from jsonb_array_elements(coalesce(o->k.arr, '[]'::jsonb)) y where y->>'id' = x->>'id' limit 1), '') = k.lost as was_lost,
           exists (select 1 from jsonb_array_elements(coalesce(o->k.arr, '[]'::jsonb)) y where y->>'id' = x->>'id') as existed
      from (values ('creator', 'influencers', 'Dropped'), ('press', 'prLog', 'Declined')) as k(kind, arr, lost),
           jsonb_array_elements(coalesce(nw->k.arr, '[]'::jsonb)) x
  loop
    if r.id is null or r.is_lost = r.was_lost or (not r.existed and not r.is_lost) then continue; end if;
    if r.is_lost then
      n := public.relationship_close_threads(r.kind, r.id, coalesce(r.name, 'They') || ' ' || lower(r.lost) || ' ' || day);
      insert into public.relationship_log (kind, ref_id, name, action, by_who, via, cascade)
      values (r.kind, r.id, r.name, 'retire', who, 'os', jsonb_build_object('threads_closed', n));
    else
      insert into public.relationship_log (kind, ref_id, name, action, by_who, via, cascade)
      values (r.kind, r.id, r.name, 'reactivate', who, 'os', '{}'::jsonb);
    end if;
  end loop;
  return new;
end $$;

-- Name: seeding_gift_rollup(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.seeding_gift_rollup() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare r record;
begin
  if coalesce(new.audience_type, '') <> 'gift' then return new; end if;
  select * into r from public.gift_campaign_costs(new.id);
  new.cost_product := r.product;
  new.cost_shipping := r.shipping;
  new.seed_creators := r.n;
  return new;
end $$;

-- Name: sourcing_answer_moves_status(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.sourcing_answer_moves_status() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  update public.sourcing_questions
     set status = 'answered', updated_at = now()
   where id = new.question_id and status in ('open','asked');
  return new;
end $$;

-- Name: state_rules_log(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.state_rules_log() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  who text := coalesce(nullif(current_setting('request.jwt.claims', true), '')::json->>'email',
                       nullif(current_setting('tenplus.changed_by', true), ''), 'the OS');
  why text := nullif(current_setting('tenplus.change_reason', true), '');
  changed text;
begin
  if tg_op = 'INSERT' then
    insert into public.state_rule_log (state, changed_by, summary, after)
    values (new.state, who, coalesce(why, 'Added'), to_jsonb(new));
    return new;
  end if;
  select string_agg(k, ', ' order by k) into changed
    from jsonb_object_keys(to_jsonb(new)) k
   where k <> 'updated_at' and (to_jsonb(old) -> k) is distinct from (to_jsonb(new) -> k);
  if changed is null then return new; end if;
  insert into public.state_rule_log (state, changed_by, summary, before, after)
  values (new.state, who, coalesce(why || ' — ', '') || 'changed ' || changed, to_jsonb(old), to_jsonb(new));
  return new;
end $$;

-- Name: state_rules_note(text, text, text); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.state_rules_note(st text, acct_type text, why text DEFAULT 'at creation'::text) RETURNS text
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  r public.state_rules;
  onprem boolean := coalesce(acct_type, '') not in ('retail', 'na_bottle_shop');
  retail boolean := coalesce(acct_type, '') not in ('lifestyle_club', 'bar', 'hotel_bar');
  ind text;
  word text := case coalesce(acct_type, '')
    when 'kava_bar' then 'kava bar' when 'lifestyle_club' then 'premium club' when 'bar' then 'bar / restaurant'
    when 'hotel_bar' then 'hotel bar' when 'na_bottle_shop' then 'NA bottle shop' when 'retail' then 'retail' else 'account' end;
begin
  select * into r from public.state_rules where state = upper(st) and state <> 'US';
  if not found then return null; end if;
  if r.kratom_status = 'banned' then
    ind := 'banned — never ship, sample or pitch INSPIRE here.';
  else
    ind := r.kratom_status
      || coalesce(', ' || r.kratom_age_min || '+', '')
      || case when onprem then '; on-premise ' || r.kratom_onprem else '' end
      || case when retail then '; retail shelf ' || r.kratom_retail else '' end
      || '; shipping to customers ' || r.kratom_d2c || '.'
      || case when r.beverage_format_ban then ' No kratom in a conventional beverage.' else '' end
      || case when r.extract_ban then ' Pure leaf only — no extracts.' else '' end
      || coalesce(' ' || r.limits, '')
      || coalesce(' Seller: ' || r.seller_duties, '');
  end if;
  return 'State rules ' || why || ' (' || r.state || ' · ' || word || ', verified ' || to_char(r.verified_at, 'YYYY-MM-DD') || ')'
    || E'\nINSPIRE: ' || ind
    || case when cardinality(r.local_bans) > 0 then E'\nLocal bans: ' || array_to_string(r.local_bans, ', ') || '.' else '' end
    || coalesce(E'\nWatch: ' || r.watch, '')
    || E'\nHYDRATION: ' || coalesce(r.kava_note, 'no state kava restriction on file.');
end $$;

-- Name: state_rules_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.state_rules_touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at := now();
  return new;
end $$;

-- Name: task_work_touch(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.task_work_touch() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin new.updated_at := now(); return new; end $$;

-- Name: tenplus_gantt_guard(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.tenplus_gantt_guard() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public', 'pg_temp'
    AS $$
declare
  claims jsonb; hdrs jsonb;
  v_writer text; v_role text; v_client text;
  od jsonb; nd jsonb; o_arr jsonb; n_arr jsonb; n_doc boolean; o_doc boolean;
  old_by jsonb := '{}'::jsonb;
  t jsonb; tid text;
  tomb text[] := '{}'; tomb_old text[] := '{}'; tomb_new text[] := '{}';
  n_ids text[] := '{}'; o_ids text[] := '{}';
  out_arr jsonb := '[]'::jsonb;
  dropped text[] := '{}'; restored text[] := '{}'; reverted text[] := '{}';
  final jsonb; action text; others_same boolean;
begin
  if new.id is distinct from 2 then return new; end if;

  begin
    claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then claims := null; end;
  begin
    hdrs := nullif(current_setting('request.headers', true), '')::jsonb;
  exception when others then hdrs := null; end;
  v_role   := claims->>'role';
  v_writer := coalesce(claims->>'email', claims->>'role', session_user::text);
  v_client := left(coalesce(hdrs->>'x-client-info', '') || ' | ' || coalesce(hdrs->>'user-agent', ''), 300);

  begin
    begin
      od := old.tasks::jsonb; nd := new.tasks::jsonb;
    exception when others then
      begin
        insert into tenplus_history (row_id, writer, role, client, action) values (2, v_writer, v_role, v_client, 'unparsed');
      exception when others then null; end;
      return new;
    end;

    o_doc := jsonb_typeof(od) = 'object'; n_doc := jsonb_typeof(nd) = 'object';
    o_arr := case when o_doc then od->'tasks' else od end;
    n_arr := case when n_doc then nd->'tasks' else nd end;
    if jsonb_typeof(o_arr) is distinct from 'array' or jsonb_typeof(n_arr) is distinct from 'array' then
      begin
        insert into tenplus_history (row_id, writer, role, client, action) values (2, v_writer, v_role, v_client, 'unparsed');
      exception when others then null; end;
      return new;
    end if;

    others_same := (to_jsonb(old) - 'tasks' - 'updated_at') = (to_jsonb(new) - 'tasks' - 'updated_at');

    if od = nd and others_same then
      begin
        insert into tenplus_history (row_id, writer, role, client, action, task_count)
        values (2, v_writer, v_role, v_client, 'no-op', jsonb_array_length(n_arr));
      exception when others then null; end;
      return null;
    end if;

    for t in select value from jsonb_array_elements(o_arr) loop
      tid := t->>'id';
      if tid is not null then o_ids := o_ids || tid; old_by := old_by || jsonb_build_object(tid, t); end if;
    end loop;
    for t in select value from jsonb_array_elements(n_arr) loop
      tid := t->>'id';
      if tid is not null then n_ids := n_ids || tid; end if;
    end loop;

    if o_doc and jsonb_typeof(od->'deleted_task_ids') = 'array' then
      select coalesce(array_agg(x), '{}') into tomb_old from jsonb_array_elements_text(od->'deleted_task_ids') x;
    end if;
    if n_doc and jsonb_typeof(nd->'deleted_task_ids') = 'array' then
      select coalesce(array_agg(x), '{}') into tomb_new from jsonb_array_elements_text(nd->'deleted_task_ids') x;
    end if;
    select coalesce(array_agg(x order by first_pos), '{}') into tomb
    from (select x, min(pos) as first_pos from unnest(tomb_old || tomb_new) with ordinality as u(x, pos)
          where not (x = any(n_ids)) group by x) s;
    if coalesce(array_length(tomb, 1), 0) > 1000 then tomb := tomb[array_length(tomb, 1) - 999 : array_length(tomb, 1)]; end if;

    for t in select value from jsonb_array_elements(n_arr) loop
      tid := t->>'id';
      if tid is not null and old_by ? tid and public.tenplus_u(t) < public.tenplus_u(old_by->tid) then
        out_arr := out_arr || jsonb_build_array(old_by->tid);
        reverted := reverted || tid;
      else
        out_arr := out_arr || jsonb_build_array(t);
      end if;
    end loop;

    for t in select value from jsonb_array_elements(o_arr) loop
      tid := t->>'id';
      if tid is null or tid = any(n_ids) then continue; end if;
      if tid = any(tomb) then dropped := dropped || tid;
      else out_arr := out_arr || jsonb_build_array(t); restored := restored || tid;
      end if;
    end loop;

    if n_doc then
      final := jsonb_set(nd, '{tasks}', out_arr);
      if coalesce(array_length(tomb, 1), 0) > 0 or nd ? 'deleted_task_ids' then
        final := jsonb_set(final, '{deleted_task_ids}', to_jsonb(tomb));
      end if;
    else
      final := out_arr;
    end if;

    action := case when cardinality(restored) + cardinality(reverted) > 0 then 'guarded' else 'save' end;
    begin
      insert into tenplus_history (row_id, writer, role, client, action, task_count, dropped_ids, restored_ids, reverted_ids, tasks_before)
      values (2, v_writer, v_role, v_client, action, jsonb_array_length(out_arr),
              dropped, restored, reverted,
              case when cardinality(dropped) + cardinality(restored) + cardinality(reverted) > 0 then old.tasks end);
      if random() < 0.01 then delete from tenplus_history where at < now() - interval '14 days'; end if;
    exception when others then null; end;

    if final = od and others_same then return null; end if;

    if final is distinct from nd then new.tasks := final::text; end if;
    return new;
  exception when others then
    return new;
  end;
end
$$;

-- Name: tenplus_touch_updated_at(); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.tenplus_touch_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
begin
  new.updated_at = now();
  return new;
end
$$;

-- Name: tenplus_u(jsonb); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.tenplus_u(t jsonb) RETURNS numeric
    LANGUAGE sql IMMUTABLE
    AS $_$
  select case when jsonb_typeof(t) = 'object' and (t->>'u') ~ '^-?[0-9]+(\.[0-9]+)?$' then (t->>'u')::numeric else 0 end
$_$;

-- Name: unreceive_shipment(uuid); Type: FUNCTION; Schema: public; Owner: -

CREATE FUNCTION public.unreceive_shipment(p_id uuid) RETURNS jsonb
    LANGUAGE plpgsql
    AS $$
declare
  s     public.shipments%rowtype;
  r     record;
  v_rows int := 0;
begin
  select * into s from public.shipments where id = p_id for update;
  if not found then raise exception 'Shipment % not found', p_id; end if;
  if s.status <> 'received' then raise exception 'Shipment is not received'; end if;
  for r in
    select code, max(vendor_id) vendor_id, max(description) description, max(unit) unit,
           sum(qty) qty, sum(total_cost) total_cost
      from public.inventory_ledger where source_type = 'shipment' and source_id = p_id
     group by code having sum(qty) <> 0
  loop
    insert into public.inventory_ledger (code, vendor_id, description, qty, unit, unit_cost, total_cost, kind, source_type, source_id, note)
    values (r.code, r.vendor_id, r.description, -r.qty, r.unit, round(r.total_cost / r.qty, 6), -r.total_cost, 'reversal', 'shipment', p_id, 'receipt undone');
    update public.raw_inventory set on_hand = greatest(0, coalesce(on_hand, 0) - r.qty), updated_at = now() where code = r.code;
    v_rows := v_rows + 1;
  end loop;
  update public.shipments
     set status = 'delivered', received_at = null, received_via = null, receive_note = null, auto_receive = false, updated_at = now()
   where id = p_id;
  return jsonb_build_object('items', v_rows);
end $$;

SET default_tablespace = '';

SET default_table_access_method = heap;

-- Name: account_line_interest; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.account_line_interest (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    line text NOT NULL,
    level text,
    cases numeric,
    note text,
    via text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT account_line_interest_cases_check CHECK (((cases IS NULL) OR (cases >= (0)::numeric))),
    CONSTRAINT account_line_interest_level_check CHECK ((level = ANY (ARRAY['interested'::text, 'would_preorder'::text, 'not_interested'::text]))),
    CONSTRAINT account_line_interest_line_check CHECK ((line = ANY (ARRAY['inspire'::text, 'upbeat'::text, 'hydration'::text, 'blue_lotus'::text])))
);

-- Name: bank_credits; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.bank_credits (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    date date NOT NULL,
    description text,
    amount numeric(14,2) NOT NULL,
    source_account_id text,
    import_batch_id uuid,
    kind text DEFAULT 'other'::text NOT NULL,
    note text,
    financing_event_id uuid,
    CONSTRAINT bank_credits_amount_check CHECK ((amount > (0)::numeric)),
    CONSTRAINT bank_credits_kind_check CHECK ((kind = ANY (ARRAY['financing'::text, 'refund'::text, 'returned_payment'::text, 'revenue'::text, 'transfer'::text, 'other'::text])))
);

-- Name: bom_items; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.bom_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sku_id text NOT NULL,
    cost_code text,
    ingredient text NOT NULL,
    supplier text,
    grams_per_100g numeric DEFAULT 0 NOT NULL,
    cost_per_100g numeric DEFAULT 0 NOT NULL,
    step integer DEFAULT 1 NOT NULL,
    note text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    vendor_id text,
    vendor_product_code text,
    purchase_unit text,
    unit_grams numeric,
    moq_qty numeric,
    order_step numeric
);

-- Name: skus; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.skus (
    id text NOT NULL,
    name text NOT NULL,
    flavor text,
    can_ml numeric DEFAULT 355 NOT NULL,
    label_basis_g numeric DEFAULT 100 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    ph numeric,
    brix numeric,
    density_g_ml numeric,
    formula_note text,
    stage text DEFAULT 'production'::text NOT NULL,
    CONSTRAINT skus_stage_check CHECK ((stage = ANY (ARRAY['production'::text, 'rnd'::text])))
);

-- Name: bom_unit_cost; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.bom_unit_cost AS
 SELECT b.id,
    b.sku_id,
    s.name AS sku_name,
    s.can_ml,
    round((s.can_ml / s.label_basis_g), 4) AS multiplier,
    b.cost_code,
    b.ingredient,
    b.supplier,
    b.grams_per_100g,
    b.cost_per_100g,
    round((b.grams_per_100g * (s.can_ml / s.label_basis_g)), 4) AS grams_per_can,
    round((b.cost_per_100g * (s.can_ml / s.label_basis_g)), 4) AS cost_per_can,
    b.step,
    b.note,
    b.sort_order,
    b.vendor_id,
    b.vendor_product_code,
    b.purchase_unit,
    b.unit_grams,
    b.moq_qty
   FROM (public.bom_items b
     JOIN public.skus s ON ((s.id = b.sku_id)));

-- Name: brand_documents; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.brand_documents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    file_path text NOT NULL,
    file_url text NOT NULL,
    content_type text,
    size_bytes bigint,
    uploaded_by text,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: brand_links; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.brand_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    url text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: budget_actuals; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.budget_actuals (
    model_month integer NOT NULL,
    fkey text NOT NULL,
    value numeric,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: budget_manual; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.budget_manual (
    model_month integer NOT NULL,
    fkey text NOT NULL,
    value numeric,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: call_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.call_log (
    id bigint NOT NULL,
    account text DEFAULT 'hendra'::text NOT NULL,
    meeting_id text NOT NULL,
    title text,
    meeting_at timestamp with time zone NOT NULL,
    with_who text,
    summary text,
    proposals jsonb DEFAULT '[]'::jsonb NOT NULL,
    skipped text,
    link text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: call_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.call_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: call_log_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.call_log_id_seq OWNED BY public.call_log.id;

-- Name: card_attachments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.card_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    card_id uuid NOT NULL,
    drive_file_id text NOT NULL,
    filename text NOT NULL,
    mime_type text,
    web_view_link text,
    attached_by text,
    created_at timestamp with time zone DEFAULT now(),
    thumbnail_link text
);

-- Name: card_registry; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.card_registry (
    id text NOT NULL,
    last4 text NOT NULL,
    label text NOT NULL,
    owner text DEFAULT 'company'::text NOT NULL,
    home_currency text DEFAULT 'USD'::text NOT NULL,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    in_cash_now boolean DEFAULT false NOT NULL,
    former_last4 text[] DEFAULT '{}'::text[] NOT NULL,
    vendors text[] DEFAULT '{}'::text[] NOT NULL
);

-- Name: cash_anchors; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.cash_anchors (
    model_month integer NOT NULL,
    balance numeric,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: cash_plan; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.cash_plan (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ym text NOT NULL,
    label text NOT NULL,
    kind text DEFAULT 'out'::text NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: cash_position; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.cash_position (
    id integer DEFAULT 1 NOT NULL,
    amount numeric DEFAULT 0 NOT NULL,
    as_of date,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cash_position_singleton CHECK ((id = 1))
);

-- Name: cash_readings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.cash_readings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    model_month integer NOT NULL,
    as_of date,
    amount numeric DEFAULT 0 NOT NULL,
    funding_kind text,
    funding_amount numeric,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: COLUMN cash_readings.amount; Type: COMMENT; Schema: public; Owner: -

-- Name: COLUMN cash_readings.funding_kind; Type: COMMENT; Schema: public; Owner: -

COMMENT ON COLUMN public.cash_readings.funding_kind IS 'contribution = paid-in equity (sums into finance_settings.contributed_capital); loan = a note (sums into finance_settings.notes_payable, a LIABILITY, not equity).';

-- Name: category_rules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.category_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    keyword text NOT NULL,
    category text NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    note text,
    hits integer DEFAULT 0 NOT NULL,
    last_hit_at timestamp with time zone,
    CONSTRAINT category_rules_source_check CHECK ((source = ANY (ARRAY['seed'::text, 'learned'::text, 'manual'::text])))
);

-- Name: change_requests; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.change_requests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    title text NOT NULL,
    body text,
    area text,
    priority text DEFAULT 'medium'::text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    requested_by text
);

-- Name: channel_orders; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.channel_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    partner_id uuid,
    pack text DEFAULT '6-pack'::text NOT NULL,
    units numeric DEFAULT 0 NOT NULL,
    start_ym text,
    cadence text DEFAULT 'once'::text NOT NULL,
    interval_months integer DEFAULT 1 NOT NULL,
    occurrences integer DEFAULT 1 NOT NULL,
    budget_mode text DEFAULT 'forecast'::text NOT NULL,
    freight_override numeric,
    notes text,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: channel_tests; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.channel_tests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    channel text NOT NULL,
    hypothesis text,
    budget text,
    measure text,
    more_if text,
    change_if text,
    status text DEFAULT 'testing'::text NOT NULL,
    notes text,
    sort_order integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT channel_tests_status_check CHECK ((status = ANY (ARRAY['testing'::text, 'doing_more'::text, 'changing'::text, 'paused'::text])))
);

-- Name: channels; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.channels (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    name text NOT NULL,
    type text DEFAULT 'retail'::text NOT NULL,
    margin_pct numeric,
    commission_pct numeric DEFAULT 0,
    pack text DEFAULT '6-pack'::text,
    notes text,
    status text DEFAULT 'active'::text,
    sort_order integer DEFAULT 0,
    retail_margin_pct numeric DEFAULT 0,
    key text,
    freight_absorbed boolean DEFAULT false,
    wholesale_per_can numeric,
    wholesale_per_serving numeric,
    pour_price numeric
);

-- Name: client_errors; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.client_errors (
    id bigint NOT NULL,
    fingerprint text NOT NULL,
    message text NOT NULL,
    stack text,
    url text,
    user_handle text,
    build text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: client_errors_id_seq; Type: SEQUENCE; Schema: public; Owner: -

ALTER TABLE public.client_errors ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.client_errors_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- Name: cogs_tiers; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.cogs_tiers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_size integer NOT NULL,
    tolling numeric DEFAULT 0 NOT NULL,
    cleaning numeric DEFAULT 0 NOT NULL,
    ingredient_discount numeric DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: company_profile; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.company_profile (
    key text NOT NULL,
    value text DEFAULT ''::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);

-- Name: company_resources; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.company_resources (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    title text NOT NULL,
    summary text,
    source text DEFAULT 'upload'::text NOT NULL,
    source_url text,
    file_name text,
    html text DEFAULT ''::text NOT NULL,
    size_bytes integer GENERATED ALWAYS AS (octet_length(html)) STORED,
    pending_b64 text,
    convert_status text DEFAULT 'done'::text NOT NULL,
    convert_error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT company_resources_convert_status_check CHECK ((convert_status = ANY (ARRAY['pending'::text, 'converting'::text, 'done'::text, 'error'::text]))),
    CONSTRAINT company_resources_source_check CHECK ((source = ANY (ARRAY['upload'::text, 'drive'::text, 'claude_doc'::text, 'artifact'::text])))
);

-- Name: competitor_facts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.competitor_facts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    competitor_id uuid,
    kind text NOT NULL,
    period text NOT NULL,
    observed_at timestamp with time zone DEFAULT now() NOT NULL,
    value jsonb DEFAULT '{}'::jsonb NOT NULL,
    source_url text,
    flag text,
    flag_text text,
    dismissed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT competitor_facts_kind_check CHECK ((kind = ANY (ARRAY['price'::text, 'product'::text, 'news'::text, 'ad'::text, 'social'::text, 'reg'::text])))
);

-- Name: competitor_reports; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.competitor_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    month text NOT NULL,
    body text NOT NULL,
    written_by text DEFAULT 'competitor-watch routine'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: competitors; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.competitors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    grp text NOT NULL,
    website text,
    products_url text,
    news_query text,
    handles jsonb DEFAULT '{}'::jsonb NOT NULL,
    amazon_url text,
    notes text,
    sort integer DEFAULT 100 NOT NULL,
    active boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT competitors_grp_check CHECK ((grp = ANY (ARRAY['direct'::text, 'functional'::text, 'glance'::text])))
);

-- Name: content_attachments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid NOT NULL,
    filename text NOT NULL,
    content_type text,
    size_bytes bigint,
    file_path text NOT NULL,
    file_url text NOT NULL,
    uploaded_by text,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: content_cards; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_cards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    title text DEFAULT 'Untitled'::text NOT NULL,
    profile text,
    format text,
    status text DEFAULT 'not_started'::text,
    content_pillar text,
    capture_type text,
    inspiration text,
    publish_date date,
    brief text,
    sort_order integer DEFAULT 0,
    hashtags text,
    caption text,
    post_link text,
    profile_handle text,
    owner text,
    checklist jsonb DEFAULT '[]'::jsonb NOT NULL,
    cover_base_prompt text,
    cover_layout text,
    campaign text,
    accounts text[] DEFAULT '{}'::text[],
    destinations jsonb DEFAULT '[]'::jsonb,
    format_id text,
    shelf text,
    window_end date,
    reference jsonb,
    plan jsonb,
    hypothesis jsonb,
    review jsonb,
    schedule jsonb DEFAULT '{}'::jsonb,
    pinned text,
    audio jsonb,
    cover jsonb,
    verdict jsonb,
    archived boolean DEFAULT false NOT NULL,
    cut_reason text,
    studio_id text,
    studio_extra jsonb,
    workspace jsonb,
    CONSTRAINT content_cards_owner_check CHECK ((owner = ANY (ARRAY['hendra'::text, 'dylan'::text, 'both'::text]))),
    CONSTRAINT content_cards_shelf_check CHECK ((shelf = ANY (ARRAY['timely'::text, 'evergreen'::text, 'trend'::text])))
);

-- Name: content_chat; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_chat (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    card_id uuid NOT NULL,
    role text NOT NULL,
    author text,
    text text NOT NULL,
    suggestions jsonb,
    error boolean DEFAULT false NOT NULL,
    used jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_chat_role_check CHECK ((role = ANY (ARRAY['user'::text, 'claude'::text])))
);

-- Name: content_comments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_comments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid NOT NULL,
    author text,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: content_experiments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_experiments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    hypothesis text DEFAULT ''::text NOT NULL,
    format text DEFAULT ''::text NOT NULL,
    start_on date,
    end_on date,
    metric text DEFAULT 'shares_per_1k'::text NOT NULL,
    target numeric,
    result_value numeric,
    result_note text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'testing'::text NOT NULL,
    flag_dismissed_for date,
    change_why text,
    updated_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_experiments_metric_check CHECK ((metric = ANY (ARRAY['shares_per_1k'::text, 'follows_per_1k'::text, 'hold_3s'::text, 'views_median'::text, 'comments_per_1k'::text, 'saves_per_1k'::text]))),
    CONSTRAINT content_experiments_status_check CHECK ((status = ANY (ARRAY['testing'::text, 'keep'::text, 'change'::text, 'drop'::text])))
);

-- Name: content_field_options; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_field_options (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    field_key text NOT NULL,
    value text NOT NULL,
    label text NOT NULL,
    color text DEFAULT '#888888'::text,
    sort_order integer DEFAULT 0,
    archived boolean DEFAULT false,
    target_pct integer DEFAULT 0
);

-- Name: content_footage; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_footage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    clip_id text NOT NULL,
    file text,
    path text,
    shot_at timestamp with time zone,
    shot_day date,
    duration_s numeric,
    orientation text,
    tags text[],
    usable boolean,
    used boolean,
    detail jsonb,
    source text DEFAULT 'studio'::text,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: content_jobs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_jobs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    card_id uuid NOT NULL,
    kind text NOT NULL,
    runs text DEFAULT 'worker'::text NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    version_id uuid,
    requested_by text,
    note text,
    result jsonb,
    worker text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    CONSTRAINT content_jobs_kind_check CHECK ((kind = ANY (ARRAY['shot_plan'::text, 'gemini_check'::text, 'edit'::text, 'schedule'::text, 'post_check'::text, 'score'::text]))),
    CONSTRAINT content_jobs_runs_check CHECK ((runs = ANY (ARRAY['os'::text, 'worker'::text]))),
    CONSTRAINT content_jobs_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'running'::text, 'done'::text, 'failed'::text, 'cancelled'::text])))
);

-- Name: content_pieces; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_pieces (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    short_id text,
    title text NOT NULL,
    hook text,
    type text NOT NULL,
    audience text DEFAULT 'both'::text,
    paid boolean DEFAULT false,
    week integer,
    status text DEFAULT 'backlog'::text,
    owner text,
    caption text,
    asset_url text,
    scheduled_date date,
    posted_date date,
    notes text,
    "position" integer,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    funnel_stage text,
    platform text[],
    review_requested_from text,
    review_requested_by text,
    review_requested_at timestamp with time zone
);

-- Name: content_plan_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_plan_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    kind text NOT NULL,
    ref text NOT NULL,
    ref_name text,
    changed_by text NOT NULL,
    summary text NOT NULL,
    why text,
    before jsonb,
    after jsonb,
    CONSTRAINT content_plan_log_kind_check CHECK ((kind = ANY (ARRAY['section'::text, 'experiment'::text])))
);

-- Name: content_plan_sections; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_plan_sections (
    key text NOT NULL,
    title text NOT NULL,
    body text DEFAULT ''::text NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    targets jsonb,
    change_why text,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: content_reactions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_reactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    piece_id uuid NOT NULL,
    author text NOT NULL,
    reaction text NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT content_reactions_reaction_check CHECK ((reaction = ANY (ARRAY['up'::text, 'down'::text])))
);

-- Name: content_references; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_references (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    url text NOT NULL,
    creator text,
    note text,
    source text,
    views integer,
    multiple numeric,
    why_it_works text,
    status text DEFAULT 'new'::text,
    card_id uuid,
    mechanic text,
    metrics jsonb,
    bucket text,
    studio_id text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT content_references_status_check CHECK ((status = ANY (ARRAY['new'::text, 'used'::text, 'dismissed'::text])))
);

-- Name: content_results; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_results (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    post_url text NOT NULL,
    platform text NOT NULL,
    posted_on date,
    views integer,
    reach integer,
    likes integer,
    comments integer,
    saves integer,
    shares integer,
    view_rate_3s numeric,
    avg_watch_s numeric,
    skip_rate numeric,
    full_watch_rate numeric,
    for_you_share numeric,
    impression_sources jsonb,
    pulled_at timestamp with time zone DEFAULT now() NOT NULL,
    pulled_on date GENERATED ALWAYS AS (((pulled_at AT TIME ZONE 'utc'::text))::date) STORED,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT content_results_platform_check CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text])))
);

-- Name: content_rules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    rule text NOT NULL,
    kind text,
    quote text,
    evidence text[],
    note text,
    source text,
    active boolean DEFAULT false,
    studio_id text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT content_rules_kind_check CHECK ((kind = ANY (ARRAY['avoid'::text, 'prefer'::text, 'craft'::text])))
);

-- Name: content_versions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.content_versions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    card_id uuid,
    label text,
    storage_path text,
    url text,
    nas_path text,
    purged_at timestamp with time zone,
    poster text,
    built_at timestamp with time zone,
    gemini jsonb,
    preflight jsonb,
    created_at timestamp with time zone DEFAULT now(),
    poster_path text
);

-- Name: copilot_jobs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.copilot_jobs (
    id uuid NOT NULL,
    user_id uuid NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    result jsonb,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT copilot_jobs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'done'::text, 'error'::text])))
);

-- Name: creators; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.creators (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text,
    handle text,
    platform text DEFAULT 'instagram'::text NOT NULL,
    other_handles jsonb DEFAULT '[]'::jsonb NOT NULL,
    email text,
    phone text,
    address text,
    city text,
    followers integer,
    views_low integer,
    views_high integer,
    views_note text,
    creator_group text,
    kind text DEFAULT 'creator'::text NOT NULL,
    batch text,
    rank integer,
    verdict text,
    why_picked text,
    check_note text,
    reach_by text,
    source text DEFAULT 'invited'::text NOT NULL,
    picked_at timestamp with time zone,
    picked_by text,
    stage text DEFAULT 'shortlist'::text NOT NULL,
    stage_at timestamp with time zone DEFAULT now() NOT NULL,
    stage_why text,
    stage_history jsonb DEFAULT '[]'::jsonb NOT NULL,
    discount_code text,
    collabs_link text,
    sales_usd numeric DEFAULT 0 NOT NULL,
    orders integer DEFAULT 0 NOT NULL,
    posts jsonb DEFAULT '[]'::jsonb NOT NULL,
    notes text,
    crm_account_id uuid,
    legacy_roster_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    CONSTRAINT creators_creator_group_check CHECK ((creator_group = ANY (ARRAY['hosting'::text, 'boat_days'::text, 'fitness'::text, 'couples'::text, 'sober_curious'::text]))),
    CONSTRAINT creators_kind_check CHECK ((kind = ANY (ARRAY['creator'::text, 'community_host'::text]))),
    CONSTRAINT creators_reach_by_check CHECK ((reach_by = ANY (ARRAY['email'::text, 'dm'::text, 'both'::text]))),
    CONSTRAINT creators_source_check CHECK ((source = ANY (ARRAY['invited'::text, 'applied'::text]))),
    CONSTRAINT creators_stage_check CHECK ((stage = ANY (ARRAY['applied'::text, 'shortlist'::text, 'contacted'::text, 'said_yes'::text, 'kit_sent'::text, 'posted'::text, 'selling'::text, 'regular'::text, 'dropped'::text])))
);

-- Name: crm_accounts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.crm_accounts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    account_type text DEFAULT 'kava_bar'::text NOT NULL,
    stage text DEFAULT 'lead'::text NOT NULL,
    priority text DEFAULT 'med'::text NOT NULL,
    owner text DEFAULT ''::text,
    contact_name text DEFAULT ''::text,
    city text DEFAULT ''::text,
    state text DEFAULT ''::text,
    area text DEFAULT ''::text,
    website text DEFAULT ''::text,
    instagram text DEFAULT ''::text,
    phone text DEFAULT ''::text,
    email text DEFAULT ''::text,
    next_action text DEFAULT ''::text,
    next_action_at date,
    last_contact_at date,
    est_value numeric DEFAULT 0,
    tags text[] DEFAULT '{}'::text[],
    notes text DEFAULT ''::text,
    sort_order integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    channel_type text,
    order_pack text DEFAULT '6-pack'::text,
    order_units integer DEFAULT 0,
    order_cadence text DEFAULT 'monthly'::text,
    order_interval_months integer DEFAULT 1,
    order_occurrences integer DEFAULT 1,
    order_start_ym text,
    order_budget_mode text DEFAULT 'off'::text,
    order_freight_override numeric,
    buyability smallint,
    door_count integer,
    door_count_asof date,
    ownership_model text,
    parent_company text,
    private_label boolean DEFAULT false,
    private_label_notes text,
    brand_safety_flag boolean DEFAULT false,
    brand_safety_notes text,
    brand_safety_asof text,
    email_opt_out_at timestamp with time zone,
    email_opt_out_reason text,
    keg_interest boolean DEFAULT false NOT NULL,
    consignment_terms text,
    email_lookup jsonb
);

-- Name: crm_activities; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.crm_activities (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account_id uuid NOT NULL,
    kind text DEFAULT 'note'::text NOT NULL,
    occurred_at date DEFAULT ((now() AT TIME ZONE 'utc'::text))::date NOT NULL,
    summary text DEFAULT ''::text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: deck_links; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.deck_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    token text NOT NULL,
    recipient text NOT NULL,
    snapshot_id uuid,
    revoked boolean DEFAULT false NOT NULL,
    view_count integer DEFAULT 0 NOT NULL,
    first_viewed_at timestamp with time zone,
    last_viewed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    event_id uuid
);

-- Name: deck_metrics; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.deck_metrics (
    section text NOT NULL,
    data jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: deck_slide_order; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.deck_slide_order (
    id text DEFAULT 'live'::text NOT NULL,
    slide_ids text[] NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: deck_snapshots; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.deck_snapshots (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    label text,
    data jsonb NOT NULL,
    published_by text,
    published_at timestamp with time zone DEFAULT now() NOT NULL,
    is_current boolean DEFAULT true NOT NULL
);

-- Name: events; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    event_date date NOT NULL,
    location text,
    audience_type text,
    cans_distributed integer DEFAULT 0,
    qr_scans integer DEFAULT 0,
    email_optins integer DEFAULT 0,
    sms_optins integer DEFAULT 0,
    discount_code text,
    code_redemptions integer DEFAULT 0,
    new_ig_follows integer DEFAULT 0,
    dtc_orders_7d integer DEFAULT 0,
    dtc_orders_30d integer DEFAULT 0,
    branded_search_lift text,
    notes text,
    cost_travel numeric DEFAULT 0,
    cost_product numeric DEFAULT 0,
    cost_other numeric DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    link text,
    status text DEFAULT 'planned'::text,
    cost_shipping numeric DEFAULT 0,
    budget_forecast boolean DEFAULT false,
    budget_mode text DEFAULT 'off'::text,
    end_date date,
    application_deadline date,
    ship_mode text DEFAULT 'venue'::text,
    seed_creators integer,
    seed_pack text,
    cost_materials numeric DEFAULT 0 NOT NULL,
    contact_email text,
    src text,
    plan_key text
);

-- Name: finance_settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.finance_settings (
    key text NOT NULL,
    num numeric,
    txt text,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: financing_events; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.financing_events (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text DEFAULT 'contribution'::text NOT NULL,
    label text,
    counterparty text,
    status text DEFAULT 'idea'::text NOT NULL,
    expected_date date,
    expected_amount numeric,
    probability_pct integer DEFAULT 100 NOT NULL,
    closed_date date,
    actual_amount numeric,
    terms jsonb DEFAULT '{}'::jsonb NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    stage text,
    stage_changed_at date,
    source text,
    last_contact date,
    next_step text,
    next_step_date date,
    pass_reason text,
    parent_id uuid,
    tier smallint,
    CONSTRAINT financing_events_tier_check CHECK (((tier IS NULL) OR ((tier >= 1) AND (tier <= 9))))
);

-- Name: COLUMN financing_events.tier; Type: COMMENT; Schema: public; Owner: -

-- Name: formulation_specs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.formulation_specs (
    line text NOT NULL,
    spec jsonb DEFAULT '{}'::jsonb NOT NULL,
    decisions jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);

-- Name: gift_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.gift_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    gift_id uuid,
    name text,
    action text NOT NULL,
    why text,
    by_who text,
    "row" jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT gift_log_action_check CHECK ((action = 'delete'::text))
);

-- Name: gifts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.gifts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    added_by text,
    updated_by text,
    recipient_type text DEFAULT 'friend_family'::text NOT NULL,
    name text NOT NULL,
    how_we_know_them text,
    creator_id uuid,
    press_id text,
    crm_account_id uuid,
    event_id uuid,
    email text,
    email_hash text,
    phone text,
    address1 text,
    address2 text,
    city text,
    state text,
    zip text,
    country text DEFAULT 'US'::text NOT NULL,
    campaign_id uuid,
    pack text DEFAULT '4-pack'::text NOT NULL,
    gift_note text,
    review_ask_ok boolean DEFAULT true NOT NULL,
    status text DEFAULT 'idea'::text NOT NULL,
    status_at timestamp with time zone DEFAULT now() NOT NULL,
    status_why text,
    status_history jsonb DEFAULT '[]'::jsonb NOT NULL,
    shopify_order_id bigint,
    shopify_order_name text,
    matched_via text,
    ship_date date,
    delivered_at timestamp with time zone,
    klaviyo_added_at timestamp with time zone,
    review_asked_at timestamp with time zone,
    review_received_at timestamp with time zone,
    review_url text,
    cost_product numeric,
    cost_shipping numeric,
    notes text,
    CONSTRAINT gifts_matched_via_check CHECK ((matched_via = ANY (ARRAY['email'::text, 'order_number'::text, 'manual'::text]))),
    CONSTRAINT gifts_name_check CHECK ((btrim(name) <> ''::text)),
    CONSTRAINT gifts_pack_check CHECK ((pack = ANY (ARRAY['4-pack'::text, '8-pack'::text, 'other'::text]))),
    CONSTRAINT gifts_recipient_type_check CHECK ((recipient_type = ANY (ARRAY['creator'::text, 'friend_family'::text, 'press'::text, 'partner'::text, 'retailer'::text, 'event'::text]))),
    CONSTRAINT gifts_status_check CHECK ((status = ANY (ARRAY['idea'::text, 'need_address'::text, 'ready_to_order'::text, 'order_created'::text, 'shipped'::text, 'delivered'::text])))
);

-- Name: growth_forecast; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.growth_forecast (
    model_month integer NOT NULL,
    d2c_orders numeric,
    d2c_cans numeric,
    d2c_revenue numeric,
    wholesale_cans numeric,
    wholesale_revenue numeric,
    production_cash numeric,
    updated_at timestamp with time zone DEFAULT now(),
    ad_spend numeric,
    mktg_spend numeric,
    cac numeric,
    can_inventory integer,
    demand_cans integer,
    cost_per_can numeric,
    shrinkage numeric DEFAULT 0 NOT NULL,
    contingency numeric DEFAULT 0 NOT NULL,
    fixed_opex numeric DEFAULT 0 NOT NULL
);

-- Name: import_batches; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.import_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    card_id text,
    label text,
    months integer[] DEFAULT '{}'::integer[] NOT NULL,
    line_count integer DEFAULT 0 NOT NULL,
    skipped integer DEFAULT 0 NOT NULL,
    summary jsonb,
    snapshot jsonb NOT NULL,
    undone_at timestamp with time zone
);

-- Name: inventory_ledger; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.inventory_ledger (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    occurred_on date DEFAULT CURRENT_DATE NOT NULL,
    code text NOT NULL,
    vendor_id text,
    description text,
    qty numeric NOT NULL,
    unit text,
    unit_cost numeric DEFAULT 0 NOT NULL,
    total_cost numeric DEFAULT 0 NOT NULL,
    kind text NOT NULL,
    source_type text NOT NULL,
    source_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT inventory_ledger_kind_check CHECK ((kind = ANY (ARRAY['receipt'::text, 'reversal'::text, 'adjustment'::text, 'consumption'::text]))),
    CONSTRAINT inventory_ledger_source_type_check CHECK ((source_type = ANY (ARRAY['shipment'::text, 'po'::text, 'manual'::text])))
);

-- Name: keg_formats; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.keg_formats (
    id text NOT NULL,
    label text NOT NULL,
    line text DEFAULT 'HYDRATION'::text NOT NULL,
    keg_type text DEFAULT 'disposable'::text NOT NULL,
    volume_l numeric DEFAULT 20 NOT NULL,
    serving_oz numeric DEFAULT 12 NOT NULL,
    loss_pct numeric DEFAULT 0 NOT NULL,
    trips integer DEFAULT 1 NOT NULL,
    vendor_id text,
    keg_code text,
    fill_code text,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT keg_formats_keg_type_check CHECK ((keg_type = ANY (ARRAY['disposable'::text, 'returnable'::text]))),
    CONSTRAINT keg_formats_loss_pct_check CHECK (((loss_pct >= (0)::numeric) AND (loss_pct < (100)::numeric))),
    CONSTRAINT keg_formats_serving_oz_check CHECK ((serving_oz > (0)::numeric)),
    CONSTRAINT keg_formats_trips_check CHECK ((trips >= 1)),
    CONSTRAINT keg_formats_volume_l_check CHECK ((volume_l > (0)::numeric))
);

-- Name: klaviyo_daily; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.klaviyo_daily (
    day date NOT NULL,
    list_id text,
    list_size integer,
    new_subscribers integer,
    form_views integer,
    form_submits integer,
    synced_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: ledger_adjustments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.ledger_adjustments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    created_by text,
    date date NOT NULL,
    memo text NOT NULL,
    reason text NOT NULL,
    ref text,
    lines jsonb NOT NULL,
    reversed_at timestamp with time zone
);

-- Name: mail_threads; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.mail_threads (
    account text NOT NULL,
    thread_id text NOT NULL,
    subject text,
    counterpart_name text,
    counterpart_email text,
    counterpart_domain text,
    vendor_id text,
    vendor_name text,
    participants text[] DEFAULT '{}'::text[] NOT NULL,
    last_message_id text,
    last_message_at timestamp with time zone,
    last_from_us boolean,
    message_count integer,
    whose_turn text DEFAULT 'none'::text NOT NULL,
    last_said text,
    open_asks jsonb DEFAULT '[]'::jsonb NOT NULL,
    promised jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    needs_summary boolean DEFAULT true NOT NULL,
    summarized_at timestamp with time zone,
    error text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    pipeline text,
    tasks jsonb DEFAULT '[]'::jsonb NOT NULL,
    summary_v integer DEFAULT 0 NOT NULL,
    closed_reason text,
    relationship_kind text,
    relationship_id text,
    CONSTRAINT mail_threads_status_check CHECK ((status = ANY (ARRAY['open'::text, 'done'::text, 'noise'::text]))),
    CONSTRAINT mail_threads_whose_turn_check CHECK ((whose_turn = ANY (ARRAY['us'::text, 'them'::text, 'none'::text])))
);

-- Name: map_places; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.map_places (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    layer text NOT NULL,
    name text NOT NULL,
    city text DEFAULT ''::text NOT NULL,
    state text,
    address text,
    lat double precision NOT NULL,
    lng double precision NOT NULL,
    url text,
    notes text,
    status text DEFAULT 'target'::text NOT NULL,
    source text DEFAULT 'manual'::text NOT NULL,
    event_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: merchant_rules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.merchant_rules (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pattern text NOT NULL,
    vendor text,
    category text,
    bucket text,
    hits integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: notifications; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.notifications (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    target_user text NOT NULL,
    source_user text,
    type text NOT NULL,
    title text,
    body text,
    link text,
    payload jsonb,
    read_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: outreach_jobs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.outreach_jobs (
    id text NOT NULL,
    kind text NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    result jsonb,
    error text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    CONSTRAINT outreach_jobs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'done'::text, 'failed'::text])))
);

-- Name: outreach_sends; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.outreach_sends (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    template_id uuid,
    subject_key text,
    subject text NOT NULL,
    body_html text NOT NULL,
    body_text text NOT NULL,
    account_id uuid,
    to_email text NOT NULL,
    group_label text,
    status text DEFAULT 'queued'::text NOT NULL,
    scheduled_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    gmail_message_id text,
    gmail_thread_id text,
    error text,
    queued_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    reply_checked_at timestamp with time zone,
    reply_at timestamp with time zone,
    reply_snippet text,
    reply_message_id text,
    outcome_suggested text,
    outcome text,
    outcome_by text,
    outcome_at timestamp with time zone,
    vendor_id text,
    series_step integer,
    mailbox text DEFAULT 'dylan'::text NOT NULL,
    gmail_draft_id text,
    CONSTRAINT outreach_sends_mailbox_check CHECK ((mailbox = ANY (ARRAY['hendra'::text, 'dylan'::text]))),
    CONSTRAINT outreach_sends_outcome_check CHECK ((outcome = ANY (ARRAY['positive'::text, 'not_now'::text, 'negative'::text, 'auto_reply'::text, 'bounced'::text, 'ignored'::text]))),
    CONSTRAINT outreach_sends_outcome_suggested_check CHECK ((outcome_suggested = ANY (ARRAY['positive'::text, 'not_now'::text, 'negative'::text, 'auto_reply'::text, 'bounced'::text]))),
    CONSTRAINT outreach_sends_series_step_check CHECK (((series_step >= 1) AND (series_step <= 12))),
    CONSTRAINT outreach_sends_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sending'::text, 'sent'::text, 'failed'::text, 'cancelled'::text])))
);

-- Name: outreach_templates; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.outreach_templates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    audience text NOT NULL,
    name text DEFAULT ''::text NOT NULL,
    subjects jsonb DEFAULT '[]'::jsonb NOT NULL,
    body_html text DEFAULT ''::text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    angle text,
    based_on uuid,
    written_by text,
    job_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    series_step integer,
    line text,
    CONSTRAINT outreach_templates_audience_check CHECK ((audience = ANY (ARRAY['raise'::text, 'retail'::text, 'vendor'::text, 'press'::text, 'creator'::text]))),
    CONSTRAINT outreach_templates_line_chk CHECK (((line IS NULL) OR (line = ANY (ARRAY['hydration'::text, 'inspire'::text])))),
    CONSTRAINT outreach_templates_series_step_check CHECK (((series_step >= 1) AND (series_step <= 12))),
    CONSTRAINT outreach_templates_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'active'::text, 'retired'::text])))
);

-- Name: pack_formats; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.pack_formats (
    id text NOT NULL,
    cans integer NOT NULL,
    price_per_can numeric NOT NULL,
    msrp numeric NOT NULL,
    fc_discount_pct numeric DEFAULT 0 NOT NULL,
    outbound_ship_cost numeric DEFAULT 0 NOT NULL,
    ship_absorbed boolean DEFAULT false NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    active boolean DEFAULT true NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    shipping_charged numeric
);

-- Name: people; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.people (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    role text,
    type text DEFAULT 'employee'::text NOT NULL,
    monthly_cost numeric DEFAULT 0 NOT NULL,
    start_date date,
    end_date date,
    active boolean DEFAULT true NOT NULL,
    note text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    payroll_key text DEFAULT 'gaPayroll'::text NOT NULL
);

-- Name: plan_flag_dismissals; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.plan_flag_dismissals (
    key text NOT NULL,
    dismissed_at timestamp with time zone DEFAULT now() NOT NULL,
    dismissed_by text
);

-- Name: planned_runs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.planned_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    production_date date,
    mix jsonb,
    total_cash numeric DEFAULT 0,
    payments jsonb,
    status text DEFAULT 'active'::text
);

-- Name: po_line_items; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.po_line_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    po_id uuid,
    code text,
    description text,
    qty numeric,
    unit text,
    unit_price numeric,
    line_total numeric,
    sort_order integer DEFAULT 0,
    vendor_id text,
    note text,
    inv_code text
);

-- Name: po_number_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.po_number_seq
    START WITH 1001
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: press_pitches; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.press_pitches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pr_id text NOT NULL,
    to_email text NOT NULL,
    contact text,
    outlet text,
    group_label text,
    mailbox text DEFAULT 'dylan'::text NOT NULL,
    template_id uuid,
    subject_key text,
    subject text,
    body_html text,
    body_text text,
    gmail_draft_id text,
    gmail_thread_id text,
    gmail_message_id text,
    status text DEFAULT 'drafted'::text NOT NULL,
    drafted_by text,
    drafted_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    reply_at timestamp with time zone,
    reply_message_id text,
    reply_snippet text,
    checked_at timestamp with time zone,
    outcome_suggested text,
    outcome text,
    outcome_by text,
    outcome_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    audience text DEFAULT 'press'::text NOT NULL,
    CONSTRAINT press_pitches_audience_check CHECK ((audience = ANY (ARRAY['press'::text, 'creator'::text]))),
    CONSTRAINT press_pitches_mailbox_check CHECK ((mailbox = ANY (ARRAY['dylan'::text, 'hendra'::text]))),
    CONSTRAINT press_pitches_outcome_check CHECK ((outcome = ANY (ARRAY['positive'::text, 'not_now'::text, 'negative'::text, 'auto_reply'::text, 'bounced'::text, 'ignored'::text]))),
    CONSTRAINT press_pitches_outcome_suggested_check CHECK ((outcome_suggested = ANY (ARRAY['positive'::text, 'not_now'::text, 'negative'::text, 'auto_reply'::text, 'bounced'::text]))),
    CONSTRAINT press_pitches_status_check CHECK ((status = ANY (ARRAY['drafted'::text, 'sent'::text, 'replied'::text, 'discarded'::text])))
);

-- Name: production_runs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.production_runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    sku_id text,
    cans integer DEFAULT 25000 NOT NULL,
    production_date date,
    co_packer text DEFAULT ''::text,
    status text DEFAULT 'draft'::text,
    notes text
);

-- Name: promo_items; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.promo_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    category text DEFAULT 'swag'::text NOT NULL,
    variant text,
    vendor text,
    vendor_url text,
    unit_cost numeric(10,2) DEFAULT 0,
    reorder_point integer DEFAULT 0,
    low_ack_qty integer,
    notes text,
    sort integer DEFAULT 0,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: promo_orders; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.promo_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id uuid NOT NULL,
    qty integer DEFAULT 0 NOT NULL,
    unit_cost numeric(10,2) DEFAULT 0,
    status text DEFAULT 'planned'::text NOT NULL,
    ordered_at date,
    expected_at date,
    received_at date,
    po_ref text,
    vendor text,
    notes text,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: promo_usage; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.promo_usage (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    item_id uuid NOT NULL,
    qty integer DEFAULT 0 NOT NULL,
    used_at date DEFAULT CURRENT_DATE NOT NULL,
    event_id uuid,
    purpose text,
    notes text,
    created_at timestamp with time zone DEFAULT now()
);

-- Name: purchase_orders; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.purchase_orders (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    po_number text DEFAULT ((('PO-'::text || to_char(now(), 'YYYY'::text)) || '-'::text) || lpad((nextval('public.po_number_seq'::regclass))::text, 4, '0'::text)) NOT NULL,
    vendor_id text,
    vendor_name text,
    run_id uuid,
    status text DEFAULT 'draft'::text,
    subtotal numeric DEFAULT 0,
    currency text DEFAULT 'USD'::text,
    order_date date DEFAULT CURRENT_DATE,
    delivery_by date,
    contact_email text,
    notes text,
    drive_file_id text,
    drive_link text,
    drive_folder_id text,
    payment_due date,
    payments jsonb
);

-- Name: push_sent; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.push_sent (
    account text NOT NULL,
    key text NOT NULL,
    sent_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    account text NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_ok_at timestamp with time zone,
    last_error text,
    CONSTRAINT push_subscriptions_account_check CHECK ((account = ANY (ARRAY['hendra'::text, 'dylan'::text])))
);

-- Name: push_vapid; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.push_vapid (
    id integer DEFAULT 1 NOT NULL,
    public_key text NOT NULL,
    private_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT push_vapid_id_check CHECK ((id = 1))
);

-- Name: raise_audit; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_audit (
    id bigint NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    job text,
    actor text,
    prospect_id uuid,
    action text NOT NULL,
    input jsonb,
    output jsonb
);

-- Name: raise_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.raise_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: raise_audit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.raise_audit_id_seq OWNED BY public.raise_audit.id;

-- Name: raise_config; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_config (
    id integer DEFAULT 1 NOT NULL,
    config jsonb DEFAULT '{}'::jsonb NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text,
    CONSTRAINT raise_config_id_check CHECK ((id = 1))
);

-- Name: raise_connections; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_connections (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    full_name text NOT NULL,
    first_name text,
    last_name text,
    email text,
    company text,
    "position" text,
    url text,
    connected_on date,
    name_key text,
    firm_key text,
    source text DEFAULT 'linkedin'::text NOT NULL,
    imported_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: raise_flags; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_flags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    prospect_id uuid,
    touch_id uuid,
    code text NOT NULL,
    message text NOT NULL,
    detail jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    dismissed_at timestamp with time zone,
    dismissed_by text
);

-- Name: raise_prospects; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_prospects (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    event_id uuid,
    name text NOT NULL,
    firm text,
    archetype text DEFAULT 'other'::text NOT NULL,
    email text,
    linkedin_url text,
    jurisdiction text,
    check_size_min_usd integer,
    check_size_max_usd integer,
    thesis_notes text,
    fit_score integer,
    fit_breakdown jsonb DEFAULT '{}'::jsonb NOT NULL,
    score_overrides jsonb DEFAULT '{}'::jsonb NOT NULL,
    why_tenplus text,
    evidence jsonb DEFAULT '{}'::jsonb NOT NULL,
    source_urls text[] DEFAULT '{}'::text[] NOT NULL,
    dedupe_key text,
    eligibility_status text DEFAULT 'unverified'::text NOT NULL,
    eligibility_set_by text,
    eligibility_set_at timestamp with time zone,
    step text DEFAULT 'sourced'::text NOT NULL,
    next_action_at timestamp with time zone,
    do_not_contact boolean DEFAULT false NOT NULL,
    do_not_contact_until date,
    dnc_reason text,
    sourced_by text DEFAULT 'manual'::text NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    direct_connection boolean DEFAULT false NOT NULL,
    phone text,
    tags text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT raise_prospects_archetype_check CHECK ((archetype = ANY (ARRAY['cpg_fund'::text, 'strategic'::text, 'operator_angel'::text, 'angel'::text, 'family_office'::text, 'other'::text]))),
    CONSTRAINT raise_prospects_eligibility_status_check CHECK ((eligibility_status = ANY (ARRAY['unverified'::text, 'verified'::text, 'ineligible'::text]))),
    CONSTRAINT raise_prospects_fit_score_check CHECK (((fit_score >= 0) AND (fit_score <= 100))),
    CONSTRAINT raise_prospects_sourced_by_check CHECK ((sourced_by = ANY (ARRAY['agent'::text, 'manual'::text]))),
    CONSTRAINT raise_prospects_step_check CHECK ((step = ANY (ARRAY['sourced'::text, 'scored'::text, 'queued'::text, 'rapport'::text, 'intro_requested'::text, 'first_touch'::text, 'follow_up'::text, 'check_in'::text, 'nurture'::text, 'replied'::text])))
);

-- Name: raise_touches; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_touches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    prospect_id uuid NOT NULL,
    warm_path_id uuid,
    kind text NOT NULL,
    to_email text,
    subject text,
    body text,
    gmail_draft_id text,
    gmail_thread_id text,
    status text DEFAULT 'drafting'::text NOT NULL,
    check_result jsonb,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    sent_at timestamp with time zone,
    gmail_message_id text,
    deck_link_id uuid,
    released_at timestamp with time zone,
    released_by text,
    template_id uuid,
    subject_key text,
    body_html text,
    reply_snippet text,
    outcome_suggested text,
    outcome text,
    outcome_by text,
    outcome_at timestamp with time zone,
    series_step integer,
    send_at timestamp with time zone,
    auto_note text,
    CONSTRAINT raise_touches_kind_check CHECK ((kind = ANY (ARRAY['intro_request'::text, 'first_touch'::text, 'follow_up'::text, 'check_in'::text, 'rapport'::text, 'update'::text, 'diligence_answer'::text, 'meeting_reply'::text, 'reply_in'::text]))),
    CONSTRAINT raise_touches_series_step_check CHECK (((series_step >= 1) AND (series_step <= 12))),
    CONSTRAINT raise_touches_status_check CHECK ((status = ANY (ARRAY['drafting'::text, 'drafted'::text, 'rejected_by_check'::text, 'sent'::text, 'replied'::text, 'discarded'::text, 'received'::text])))
);

-- Name: raise_warm_paths; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raise_warm_paths (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    prospect_id uuid NOT NULL,
    connector_name text NOT NULL,
    connector_email text,
    relationship text,
    strength integer NOT NULL,
    status text DEFAULT 'candidate'::text NOT NULL,
    source text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT raise_warm_paths_status_check CHECK ((status = ANY (ARRAY['candidate'::text, 'asked'::text, 'intro_made'::text, 'declined'::text]))),
    CONSTRAINT raise_warm_paths_strength_check CHECK (((strength >= 1) AND (strength <= 5)))
);

-- Name: rate_cards; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.rate_cards (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    provider text DEFAULT ''::text NOT NULL,
    code text NOT NULL,
    category text,
    item text NOT NULL,
    unit text,
    amount numeric DEFAULT 0 NOT NULL,
    effective_from date DEFAULT '2026-07-01'::date,
    active boolean DEFAULT true NOT NULL,
    note text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: raw_inventory; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.raw_inventory (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    vendor_id text,
    ingredient text,
    unit text,
    on_hand numeric DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: receipts; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.receipts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    date date NOT NULL,
    vendor text,
    amount numeric(10,2) NOT NULL,
    currency text DEFAULT 'USD'::text,
    category text,
    image_path text,
    image_url text,
    confidence text,
    notes text,
    month integer,
    status text DEFAULT 'unmatched'::text,
    matched_transaction_id uuid,
    type text DEFAULT 'receipt'::text,
    vendor_id uuid,
    bucket text,
    due_date date,
    invoice_number text,
    gmail_message_id text,
    gmail_thread_id text,
    scanned_from text,
    extracted_by text DEFAULT 'claude'::text,
    paid_date date,
    paid_from text,
    payment_ref text,
    payment_terms text,
    amount_usd numeric(10,2),
    exchange_rate numeric(10,6),
    card_last4 text,
    email_date timestamp with time zone,
    category_source text,
    uploaded_by text
);

-- Name: relationship_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.relationship_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    ref_id text NOT NULL,
    name text,
    action text NOT NULL,
    reason text,
    by_who text,
    via text DEFAULT 'chat'::text NOT NULL,
    cascade jsonb DEFAULT '{}'::jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT relationship_log_action_check CHECK ((action = ANY (ARRAY['retire'::text, 'reactivate'::text]))),
    CONSTRAINT relationship_log_kind_check CHECK ((kind = ANY (ARRAY['vendor'::text, 'investor'::text, 'retailer'::text, 'creator'::text, 'press'::text, 'event'::text]))),
    CONSTRAINT relationship_log_via_check CHECK ((via = ANY (ARRAY['chat'::text, 'os'::text, 'email'::text])))
);

-- Name: relationship_notes; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.relationship_notes (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    kind text NOT NULL,
    ref_id text NOT NULL,
    name text,
    note text NOT NULL,
    said_by text,
    source text DEFAULT 'chat'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    cleared_at timestamp with time zone,
    cleared_by text,
    CONSTRAINT relationship_notes_kind_check CHECK ((kind = ANY (ARRAY['vendor'::text, 'investor'::text, 'retailer'::text, 'creator'::text, 'press'::text, 'event'::text]))),
    CONSTRAINT relationship_notes_source_check CHECK ((source = ANY (ARRAY['chat'::text, 'os'::text, 'email'::text])))
);

-- Name: resource_links; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.resource_links (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    token text NOT NULL,
    resource_id uuid NOT NULL,
    batch_id uuid NOT NULL,
    recipient_email text NOT NULL,
    recipient_name text,
    created_by text,
    sent_at timestamp with time zone,
    revoked_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT resource_links_token_check CHECK ((length(token) >= 20))
);

-- Name: resource_views; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.resource_views (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    link_id uuid NOT NULL,
    opened_at timestamp with time zone DEFAULT now() NOT NULL,
    confirmed_at timestamp with time zone,
    last_seen_at timestamp with time zone,
    visible_seconds integer DEFAULT 0 NOT NULL,
    device text,
    place text
);

-- Name: retail_partners; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.retail_partners (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    name text NOT NULL,
    channel_id uuid,
    stores integer DEFAULT 1,
    status text DEFAULT 'prospect'::text,
    broker text,
    contact_name text,
    contact_email text,
    next_step text,
    next_step_date date,
    notes text,
    sort_order integer DEFAULT 0
);

-- Name: revenue_forecast; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.revenue_forecast (
    scenario text NOT NULL,
    sixpacks numeric DEFAULT 0,
    twelvepacks numeric DEFAULT 0,
    growth_pct numeric DEFAULT 0,
    sort_order integer DEFAULT 0,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: scanned_emails; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.scanned_emails (
    gmail_message_id text NOT NULL,
    scanned_at timestamp with time zone DEFAULT now()
);

-- Name: seeding_campaigns; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.seeding_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text,
    campaign_date date NOT NULL,
    end_date date,
    audience_type text DEFAULT 'other'::text,
    status text DEFAULT 'consideration'::text,
    seed_creators integer DEFAULT 0,
    seed_pack text DEFAULT '6-pack'::text,
    influencer_ids jsonb DEFAULT '[]'::jsonb,
    link text,
    discount_code text,
    qr_scans integer DEFAULT 0,
    email_optins integer DEFAULT 0,
    sms_optins integer DEFAULT 0,
    code_redemptions integer DEFAULT 0,
    new_ig_follows integer DEFAULT 0,
    dtc_orders_7d integer DEFAULT 0,
    dtc_orders_30d integer DEFAULT 0,
    branded_search_lift text,
    cost_product numeric DEFAULT 0,
    cost_shipping numeric DEFAULT 0,
    cost_other numeric DEFAULT 0,
    budget_mode text DEFAULT 'off'::text,
    budget_forecast boolean,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    src text,
    plan_key text,
    plan_prev jsonb
);

-- Name: self_heal_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.self_heal_log (
    id bigint NOT NULL,
    run_id text NOT NULL,
    fix_id text NOT NULL,
    table_name text NOT NULL,
    row_key jsonb NOT NULL,
    before jsonb NOT NULL,
    after jsonb NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    undone_at timestamp with time zone
);

-- Name: self_heal_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -

ALTER TABLE public.self_heal_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.self_heal_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

-- Name: session_handoffs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.session_handoffs (
    id bigint NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    for_date date NOT NULL,
    body text NOT NULL,
    loops jsonb DEFAULT '[]'::jsonb NOT NULL,
    account text DEFAULT 'hendra'::text NOT NULL
);

-- Name: session_handoffs_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.session_handoffs_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: session_handoffs_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.session_handoffs_id_seq OWNED BY public.session_handoffs.id;

-- Name: settings; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.settings (
    key text NOT NULL,
    value text,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: shipment_items; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.shipment_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shipment_id uuid NOT NULL,
    code text NOT NULL,
    description text,
    qty numeric NOT NULL,
    unit text,
    unit_cost numeric DEFAULT 0 NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    CONSTRAINT shipment_items_qty_check CHECK ((qty > (0)::numeric))
);

-- Name: shipments; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.shipments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor_id text NOT NULL,
    po_id uuid,
    carrier text,
    tracking_number text,
    tracking_url text,
    status text DEFAULT 'shipped'::text NOT NULL,
    ship_date date,
    eta date,
    delivered_on date,
    received_at timestamp with time zone,
    ship_to text,
    freight_cost numeric DEFAULT 0 NOT NULL,
    source text,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    carrier_status text,
    carrier_status_code text,
    carrier_status_at timestamp with time zone,
    last_scan text,
    eta_source text,
    tracked_at timestamp with time zone,
    tracking_error text,
    tracking_detail jsonb,
    received_via text,
    receive_note text,
    auto_receive boolean DEFAULT true NOT NULL,
    CONSTRAINT shipments_status_check CHECK ((status = ANY (ARRAY['ordered'::text, 'shipped'::text, 'in_transit'::text, 'out_for_delivery'::text, 'delivered'::text, 'received'::text, 'exception'::text, 'cancelled'::text])))
);

-- Name: shopify_orders; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.shopify_orders (
    id bigint NOT NULL,
    name text,
    created_at timestamp with time zone NOT NULL,
    processed_at timestamp with time zone,
    updated_at timestamp with time zone,
    cancelled_at timestamp with time zone,
    test boolean DEFAULT false NOT NULL,
    financial_status text,
    fulfillment_status text,
    source_name text,
    customer_key text,
    currency text,
    total_price numeric(12,2) DEFAULT 0 NOT NULL,
    subtotal_price numeric(12,2) DEFAULT 0 NOT NULL,
    total_discounts numeric(12,2) DEFAULT 0 NOT NULL,
    total_tax numeric(12,2) DEFAULT 0 NOT NULL,
    total_shipping numeric(12,2) DEFAULT 0 NOT NULL,
    total_refunded numeric(12,2) DEFAULT 0 NOT NULL,
    line_items jsonb DEFAULT '[]'::jsonb NOT NULL,
    cans integer DEFAULT 0 NOT NULL,
    packs integer[] DEFAULT '{}'::integer[] NOT NULL,
    discount_codes text[] DEFAULT '{}'::text[] NOT NULL,
    landing_site text,
    referring_site text,
    utm jsonb DEFAULT '{}'::jsonb NOT NULL,
    survey text,
    subscription boolean DEFAULT false NOT NULL,
    channel text,
    attributed_via text,
    attributed_ref text,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    shipped_at timestamp with time zone,
    in_transit_at timestamp with time zone,
    delivered_at timestamp with time zone,
    delivery_eta timestamp with time zone,
    delivery_status text,
    tracking_company text,
    tracking_number text,
    tracking_url text,
    fees numeric(12,2),
    net numeric(12,2),
    payout_status text,
    payout_id text,
    payout_date timestamp with time zone
);

-- Name: shopify_order_facts; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.shopify_order_facts WITH (security_invoker='true') AS
 SELECT id,
    name,
    created_at,
    processed_at,
    updated_at,
    cancelled_at,
    test,
    financial_status,
    fulfillment_status,
    source_name,
    customer_key,
    currency,
    total_price,
    subtotal_price,
    total_discounts,
    total_tax,
    total_shipping,
    total_refunded,
    line_items,
    cans,
    packs,
    discount_codes,
    landing_site,
    referring_site,
    utm,
    survey,
    subscription,
    channel,
    attributed_via,
    attributed_ref,
    synced_at,
    shipped_at,
    in_transit_at,
    delivered_at,
    delivery_eta,
    delivery_status,
    tracking_company,
    tracking_number,
    tracking_url,
    fees,
    net,
    payout_status,
    payout_id,
    payout_date,
    ((financial_status = ANY (ARRAY['paid'::text, 'partially_paid'::text, 'partially_refunded'::text])) AND (cancelled_at IS NULL) AND (NOT test)) AS charged,
        CASE
            WHEN ((customer_key IS NOT NULL) AND (financial_status = ANY (ARRAY['paid'::text, 'partially_paid'::text, 'partially_refunded'::text])) AND (cancelled_at IS NULL) AND (NOT test) AND (subtotal_price > (0)::numeric)) THEN row_number() OVER (PARTITION BY customer_key, ((financial_status = ANY (ARRAY['paid'::text, 'partially_paid'::text, 'partially_refunded'::text])) AND (cancelled_at IS NULL) AND (NOT test) AND (subtotal_price > (0)::numeric)) ORDER BY created_at, id)
            ELSE NULL::bigint
        END AS customer_order_no,
    ((customer_key IS NOT NULL) AND (financial_status = ANY (ARRAY['paid'::text, 'partially_paid'::text, 'partially_refunded'::text])) AND (cancelled_at IS NULL) AND (NOT test) AND (subtotal_price > (0)::numeric) AND (row_number() OVER (PARTITION BY customer_key, ((financial_status = ANY (ARRAY['paid'::text, 'partially_paid'::text, 'partially_refunded'::text])) AND (cancelled_at IS NULL) AND (NOT test) AND (subtotal_price > (0)::numeric)) ORDER BY created_at, id) = 1)) AS is_first_order,
    (subtotal_price <= (0)::numeric) AS free_sample
   FROM public.shopify_orders o;

-- Name: sku_bom_cost; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.sku_bom_cost AS
 SELECT sku_id,
    sku_name,
    count(*) AS ingredient_count,
    round(sum(grams_per_can), 4) AS grams_per_can,
    round(sum(cost_per_can), 4) AS bom_cost_per_can
   FROM public.bom_unit_cost u
  GROUP BY sku_id, sku_name;

-- Name: sku_cogs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.sku_cogs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    sku_id text NOT NULL,
    run_size integer DEFAULT 5000 NOT NULL,
    component text NOT NULL,
    category text,
    cost_per_can numeric DEFAULT 0 NOT NULL,
    note text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: social_daily; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.social_daily (
    day date NOT NULL,
    brand_id bigint NOT NULL,
    platform text NOT NULL,
    views integer,
    reach integer,
    interactions integer,
    shares integer,
    saves integer,
    followers integer,
    followers_gained integer,
    followers_lost integer,
    posts integer,
    source text DEFAULT 'metricool_weekly'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT social_daily_platform_check CHECK ((platform = ANY (ARRAY['instagram'::text, 'tiktok'::text, 'youtube'::text])))
);

-- Name: sourcing_answers; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.sourcing_answers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    question_id uuid NOT NULL,
    who text,
    vendor_id text,
    said text NOT NULL,
    price numeric,
    unit text,
    moq text,
    lead_days integer,
    via text DEFAULT 'show'::text NOT NULL,
    captured_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sourcing_answers_via_check CHECK ((via = ANY (ARRAY['show'::text, 'email'::text, 'call'::text, 'sample'::text, 'chat'::text, 'other'::text])))
);

-- Name: sourcing_questions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.sourcing_questions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    num integer NOT NULL,
    event_id uuid,
    question text NOT NULL,
    context text,
    topic text,
    sku_id text,
    cost_code text,
    ask_whom jsonb DEFAULT '[]'::jsonb NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    decision text,
    decided_at timestamp with time zone,
    owner text,
    sort_order integer DEFAULT 0 NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT sourcing_questions_status_check CHECK ((status = ANY (ARRAY['open'::text, 'asked'::text, 'answered'::text, 'decided'::text, 'parked'::text])))
);

-- Name: sourcing_questions_num_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.sourcing_questions_num_seq
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: sourcing_questions_num_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.sourcing_questions_num_seq OWNED BY public.sourcing_questions.num;

-- Name: state_rule_log; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.state_rule_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    state text NOT NULL,
    changed_by text,
    summary text NOT NULL,
    before jsonb,
    after jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: state_rules; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.state_rules (
    state text NOT NULL,
    kratom_status text NOT NULL,
    kratom_age_min integer,
    kratom_onprem text DEFAULT 'caution'::text NOT NULL,
    kratom_retail text DEFAULT 'caution'::text NOT NULL,
    kratom_d2c text DEFAULT 'caution'::text NOT NULL,
    beverage_format_ban boolean DEFAULT false NOT NULL,
    extract_ban boolean DEFAULT false NOT NULL,
    limits text,
    seller_duties text,
    local_bans text[] DEFAULT '{}'::text[] NOT NULL,
    watch text,
    kava_note text,
    sources jsonb DEFAULT '[]'::jsonb NOT NULL,
    verified_at date NOT NULL,
    next_review date NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT state_rules_kratom_d2c_check CHECK ((kratom_d2c = ANY (ARRAY['ok'::text, 'caution'::text, 'blocked'::text]))),
    CONSTRAINT state_rules_kratom_onprem_check CHECK ((kratom_onprem = ANY (ARRAY['ok'::text, 'caution'::text, 'blocked'::text]))),
    CONSTRAINT state_rules_kratom_retail_check CHECK ((kratom_retail = ANY (ARRAY['ok'::text, 'caution'::text, 'blocked'::text]))),
    CONSTRAINT state_rules_kratom_status_check CHECK ((kratom_status = ANY (ARRAY['banned'::text, 'closed'::text, 'regulated'::text, 'unregulated'::text, 'watch'::text])))
);

-- Name: store_sessions_daily; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.store_sessions_daily (
    day date NOT NULL,
    landing_path text DEFAULT ''::text NOT NULL,
    sessions integer DEFAULT 0 NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL,
    cart_sessions integer,
    checkout_sessions integer,
    completed_sessions integer
);

-- Name: store_traffic_daily; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.store_traffic_daily (
    day date NOT NULL,
    source text DEFAULT ''::text NOT NULL,
    referrer text DEFAULT ''::text NOT NULL,
    sessions integer DEFAULT 0 NOT NULL,
    synced_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: supply_order_marks; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.supply_order_marks (
    vendor_id text NOT NULL,
    kind text NOT NULL,
    note text,
    marked_by text,
    marked_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT supply_order_marks_kind_check CHECK ((kind = ANY (ARRAY['ordered'::text, 'not_needed'::text])))
);

-- Name: task_work; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.task_work (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    task_id text NOT NULL,
    sub_text text,
    note text DEFAULT ''::text NOT NULL,
    files jsonb DEFAULT '[]'::jsonb NOT NULL,
    links jsonb DEFAULT '[]'::jsonb NOT NULL,
    added_by text NOT NULL,
    notify text[] DEFAULT '{}'::text[] NOT NULL,
    reviewer text,
    approver text,
    status text,
    review_note text,
    reviewed_by text,
    reviewed_at timestamp with time zone,
    approved_by text,
    approved_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    replaces uuid,
    CONSTRAINT task_work_has_content CHECK (((btrim(note) <> ''::text) OR (jsonb_array_length(files) > 0) OR (jsonb_array_length(links) > 0))),
    CONSTRAINT task_work_status_check CHECK (((status IS NULL) OR (status = ANY (ARRAY['review'::text, 'approval'::text, 'approved'::text, 'changes'::text, 'replaced'::text]))))
);

-- Name: tenplus; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.tenplus (
    id integer NOT NULL,
    tasks text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: tenplus_history; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.tenplus_history (
    id bigint NOT NULL,
    row_id integer,
    at timestamp with time zone DEFAULT now() NOT NULL,
    writer text,
    role text,
    client text,
    action text,
    task_count integer,
    dropped_ids text[],
    restored_ids text[],
    reverted_ids text[],
    tasks_before text
);

-- Name: tenplus_history_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.tenplus_history_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: tenplus_history_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.tenplus_history_id_seq OWNED BY public.tenplus_history.id;

-- Name: tracking_finds; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.tracking_finds (
    number text NOT NULL,
    carrier text DEFAULT 'FedEx'::text NOT NULL,
    state text NOT NULL,
    account text,
    message_id text,
    thread_id text,
    subject text,
    sender text,
    sent_at timestamp with time zone,
    vendor_id text,
    po_ref text,
    shipment_id uuid,
    note text,
    detail jsonb,
    found_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tracking_finds_state_check CHECK ((state = ANY (ARRAY['matched'::text, 'unmatched'::text, 'ignored'::text, 'not_found'::text, 'dismissed'::text])))
);

-- Name: trade_costs; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.trade_costs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    partner_id uuid,
    channel_id uuid,
    kind text DEFAULT 'slotting'::text NOT NULL,
    description text,
    amount numeric DEFAULT 0 NOT NULL,
    currency text DEFAULT 'USD'::text,
    amount_usd numeric,
    sku text,
    due_date date,
    status text DEFAULT 'planned'::text,
    bucket text DEFAULT 'GTM'::text,
    month integer
);

-- Name: trading_days; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.trading_days (
    day date NOT NULL,
    trader text NOT NULL,
    account text DEFAULT 'paper'::text,
    plus_rr numeric DEFAULT 0,
    minus_rr numeric DEFAULT 0,
    notes text,
    screenshot_url text,
    screenshot_path text,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: trading_sessions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.trading_sessions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    day date NOT NULL,
    trader text NOT NULL,
    started_at timestamp with time zone,
    ended_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    plus_rr numeric DEFAULT 0,
    minus_rr numeric DEFAULT 0,
    notes text,
    screenshot_url text,
    screenshot_path text,
    updated_at timestamp with time zone DEFAULT now()
);

-- Name: transactions; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    date date NOT NULL,
    description text,
    vendor text,
    amount numeric(10,2) NOT NULL,
    category text,
    bucket text,
    month integer,
    receipt_id uuid,
    source text DEFAULT 'csv'::text,
    status text DEFAULT 'pending'::text,
    vendor_id uuid,
    csv_matched boolean DEFAULT false,
    csv_match_date date,
    amount_usd numeric(10,2),
    currency text DEFAULT 'USD'::text,
    exchange_rate numeric(10,6),
    notes text,
    source_account_id text,
    booked_currency text,
    original_currency text,
    original_amount numeric,
    effective_fx_rate numeric,
    external_id text,
    suggested_receipt_id uuid,
    match_confidence text,
    match_note text,
    matched_at timestamp with time zone,
    auto_booked boolean DEFAULT false NOT NULL,
    rejected_receipt_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    import_batch_id uuid,
    cleared_by_reading date
);

-- Name: unit_economics; Type: VIEW; Schema: public; Owner: -

CREATE VIEW public.unit_economics AS
 WITH adders AS (
         SELECT sku_cogs.sku_id,
            sku_cogs.run_size,
            round(sum(sku_cogs.cost_per_can), 5) AS adders_per_can
           FROM public.sku_cogs
          GROUP BY sku_cogs.sku_id, sku_cogs.run_size
        ), cogs AS (
         SELECT a.sku_id,
            a.run_size,
            round((b.bom_cost_per_can + a.adders_per_can), 5) AS mfg_cogs_per_can
           FROM (adders a
             JOIN public.sku_bom_cost b ON ((b.sku_id = a.sku_id)))
        ), k AS (
         SELECT ( SELECT rate_cards.amount
                   FROM public.rate_cards
                  WHERE ((rate_cards.code = 'dtc_pick_pack'::text) AND rate_cards.active)
                 LIMIT 1) AS pick_pack_per_order,
            (( SELECT rate_cards.amount
                   FROM public.rate_cards
                  WHERE ((rate_cards.code = 'inbound_freight_ltl'::text) AND rate_cards.active)
                 LIMIT 1) / NULLIF(( SELECT rate_cards.amount
                   FROM public.rate_cards
                  WHERE ((rate_cards.code = 'cans_per_pallet'::text) AND rate_cards.active)
                 LIMIT 1), (0)::numeric)) AS inbound_freight_per_can
        )
 SELECT s.id AS sku_id,
    s.name AS sku_name,
    p.id AS pack,
    p.cans,
    c.run_size,
    p.is_primary,
    round(c.mfg_cogs_per_can, 4) AS mfg_cogs_per_can,
    round((c.mfg_cogs_per_can * (p.cans)::numeric), 4) AS pack_mfg_cogs,
    round((k.inbound_freight_per_can * (p.cans)::numeric), 4) AS pack_inbound_freight,
    round(k.pick_pack_per_order, 4) AS pack_fulfillment,
    round(
        CASE
            WHEN p.ship_absorbed THEN p.outbound_ship_cost
            ELSE (0)::numeric
        END, 4) AS pack_outbound_ship,
    round(((((c.mfg_cogs_per_can * (p.cans)::numeric) + (k.inbound_freight_per_can * (p.cans)::numeric)) + k.pick_pack_per_order) +
        CASE
            WHEN p.ship_absorbed THEN p.outbound_ship_cost
            ELSE (0)::numeric
        END), 4) AS pack_total_cogs,
    p.msrp AS price_full,
    round((p.msrp * ((1)::numeric - p.fc_discount_pct)), 4) AS price_fc,
    round((p.msrp - ((((c.mfg_cogs_per_can * (p.cans)::numeric) + (k.inbound_freight_per_can * (p.cans)::numeric)) + k.pick_pack_per_order) +
        CASE
            WHEN p.ship_absorbed THEN p.outbound_ship_cost
            ELSE (0)::numeric
        END)), 4) AS contribution_full,
    round(((p.msrp * ((1)::numeric - p.fc_discount_pct)) - ((((c.mfg_cogs_per_can * (p.cans)::numeric) + (k.inbound_freight_per_can * (p.cans)::numeric)) + k.pick_pack_per_order) +
        CASE
            WHEN p.ship_absorbed THEN p.outbound_ship_cost
            ELSE (0)::numeric
        END)), 4) AS contribution_fc,
    round((((p.msrp - ((((c.mfg_cogs_per_can * (p.cans)::numeric) + (k.inbound_freight_per_can * (p.cans)::numeric)) + k.pick_pack_per_order) +
        CASE
            WHEN p.ship_absorbed THEN p.outbound_ship_cost
            ELSE (0)::numeric
        END)) / NULLIF(p.msrp, (0)::numeric)) * (100)::numeric), 1) AS margin_pct_full,
    round(((((p.msrp * ((1)::numeric - p.fc_discount_pct)) - ((((c.mfg_cogs_per_can * (p.cans)::numeric) + (k.inbound_freight_per_can * (p.cans)::numeric)) + k.pick_pack_per_order) +
        CASE
            WHEN p.ship_absorbed THEN p.outbound_ship_cost
            ELSE (0)::numeric
        END)) / NULLIF((p.msrp * ((1)::numeric - p.fc_discount_pct)), (0)::numeric)) * (100)::numeric), 1) AS margin_pct_fc
   FROM (((public.skus s
     JOIN cogs c ON ((c.sku_id = s.id)))
     CROSS JOIN public.pack_formats p)
     CROSS JOIN k)
  WHERE p.active
  ORDER BY s.id, p.sort_order;

-- Name: vendor_coa; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.vendor_coa (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor_id text NOT NULL,
    vendor_name text,
    product text,
    item_code text,
    lot text,
    mfd date,
    source text,
    botanical_name text,
    species_noble boolean,
    noble_assessment text,
    chemotype text,
    total_kavalactones numeric,
    kavalactones jsonb,
    flavokavain_a numeric,
    flavokavain_b numeric,
    heavy_metals jsonb,
    microbiological jsonb,
    doc_name text,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: vendor_communications; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.vendor_communications (
    id bigint NOT NULL,
    vendor_id uuid,
    vendor_name text,
    gmail_message_id text NOT NULL,
    gmail_thread_id text,
    subject text,
    from_address text,
    from_domain text,
    to_addresses text,
    snippet text,
    body_text text,
    sent_at timestamp with time zone,
    direction text DEFAULT 'inbound'::text,
    scanned_from text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT vendor_communications_direction_check CHECK ((direction = ANY (ARRAY['inbound'::text, 'outbound'::text])))
);

-- Name: vendor_communications_id_seq; Type: SEQUENCE; Schema: public; Owner: -

CREATE SEQUENCE public.vendor_communications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

-- Name: vendor_communications_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -

ALTER SEQUENCE public.vendor_communications_id_seq OWNED BY public.vendor_communications.id;

-- Name: vendor_flags; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.vendor_flags (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor_id text NOT NULL,
    message text NOT NULL,
    source text,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

-- Name: vendor_lead_times; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.vendor_lead_times (
    vendor_id text NOT NULL,
    vendor_name text,
    lead_days integer DEFAULT 21 NOT NULL,
    updated_at timestamp with time zone DEFAULT now(),
    payment_net_days integer DEFAULT 0,
    freight_est numeric DEFAULT 0
);

-- Name: vendor_prices; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.vendor_prices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    vendor_id text NOT NULL,
    product_code text NOT NULL,
    label text,
    unit text DEFAULT 'lb'::text NOT NULL,
    min_qty numeric DEFAULT 0 NOT NULL,
    price_per_unit numeric NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    cans_per_unit numeric
);

-- Name: COLUMN vendor_prices.cans_per_unit; Type: COMMENT; Schema: public; Owner: -

COMMENT ON COLUMN public.vendor_prices.cans_per_unit IS 'Packaging the co-packer of record supplies and bills with the run (PakLine handles, case trays, pallet + wrap): how many cans one unit serves. Set only on such rows; costed into COGS/can by runCost.js copackerPackaging.';

-- Name: vendors; Type: TABLE; Schema: public; Owner: -

CREATE TABLE public.vendors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    name text NOT NULL,
    email_domain text,
    category text,
    bucket text,
    contact_name text,
    contact_email text,
    notes text,
    status text DEFAULT 'active'::text,
    payment_terms text,
    drive_folder_id text
);

-- Name: COLUMN vendors.drive_folder_id; Type: COMMENT; Schema: public; Owner: -

-- Name: call_log id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.call_log ALTER COLUMN id SET DEFAULT nextval('public.call_log_id_seq'::regclass);

-- Name: raise_audit id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_audit ALTER COLUMN id SET DEFAULT nextval('public.raise_audit_id_seq'::regclass);

-- Name: session_handoffs id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.session_handoffs ALTER COLUMN id SET DEFAULT nextval('public.session_handoffs_id_seq'::regclass);

-- Name: sourcing_questions num; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.sourcing_questions ALTER COLUMN num SET DEFAULT nextval('public.sourcing_questions_num_seq'::regclass);

-- Name: tenplus_history id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.tenplus_history ALTER COLUMN id SET DEFAULT nextval('public.tenplus_history_id_seq'::regclass);

-- Name: vendor_communications id; Type: DEFAULT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_communications ALTER COLUMN id SET DEFAULT nextval('public.vendor_communications_id_seq'::regclass);

-- Name: account_line_interest account_line_interest_account_id_line_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.account_line_interest
    ADD CONSTRAINT account_line_interest_account_id_line_key UNIQUE (account_id, line);

-- Name: account_line_interest account_line_interest_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.account_line_interest
    ADD CONSTRAINT account_line_interest_pkey PRIMARY KEY (id);

-- Name: bank_credits bank_credits_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.bank_credits
    ADD CONSTRAINT bank_credits_pkey PRIMARY KEY (id);

-- Name: bom_items bom_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.bom_items
    ADD CONSTRAINT bom_items_pkey PRIMARY KEY (id);

-- Name: brand_documents brand_documents_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.brand_documents
    ADD CONSTRAINT brand_documents_pkey PRIMARY KEY (id);

-- Name: brand_links brand_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.brand_links
    ADD CONSTRAINT brand_links_pkey PRIMARY KEY (id);

-- Name: budget_actuals budget_actuals_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.budget_actuals
    ADD CONSTRAINT budget_actuals_pkey PRIMARY KEY (model_month, fkey);

-- Name: budget_manual budget_manual_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.budget_manual
    ADD CONSTRAINT budget_manual_pkey PRIMARY KEY (model_month, fkey);

-- Name: call_log call_log_account_meeting_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.call_log
    ADD CONSTRAINT call_log_account_meeting_id_key UNIQUE (account, meeting_id);

-- Name: call_log call_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.call_log
    ADD CONSTRAINT call_log_pkey PRIMARY KEY (id);

-- Name: card_attachments card_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.card_attachments
    ADD CONSTRAINT card_attachments_pkey PRIMARY KEY (id);

-- Name: card_registry card_registry_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.card_registry
    ADD CONSTRAINT card_registry_pkey PRIMARY KEY (id);

-- Name: cash_anchors cash_anchors_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cash_anchors
    ADD CONSTRAINT cash_anchors_pkey PRIMARY KEY (model_month);

-- Name: cash_plan cash_plan_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cash_plan
    ADD CONSTRAINT cash_plan_pkey PRIMARY KEY (id);

-- Name: cash_plan cash_plan_ym_label_kind_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cash_plan
    ADD CONSTRAINT cash_plan_ym_label_kind_key UNIQUE (ym, label, kind);

-- Name: cash_position cash_position_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cash_position
    ADD CONSTRAINT cash_position_pkey PRIMARY KEY (id);

-- Name: cash_readings cash_readings_model_month_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cash_readings
    ADD CONSTRAINT cash_readings_model_month_key UNIQUE (model_month);

-- Name: cash_readings cash_readings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cash_readings
    ADD CONSTRAINT cash_readings_pkey PRIMARY KEY (id);

-- Name: category_rules category_rules_keyword_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.category_rules
    ADD CONSTRAINT category_rules_keyword_key UNIQUE (keyword);

-- Name: category_rules category_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.category_rules
    ADD CONSTRAINT category_rules_pkey PRIMARY KEY (id);

-- Name: change_requests change_requests_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.change_requests
    ADD CONSTRAINT change_requests_pkey PRIMARY KEY (id);

-- Name: channel_orders channel_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.channel_orders
    ADD CONSTRAINT channel_orders_pkey PRIMARY KEY (id);

-- Name: channel_tests channel_tests_channel_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.channel_tests
    ADD CONSTRAINT channel_tests_channel_key UNIQUE (channel);

-- Name: channel_tests channel_tests_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.channel_tests
    ADD CONSTRAINT channel_tests_pkey PRIMARY KEY (id);

-- Name: channels channels_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.channels
    ADD CONSTRAINT channels_pkey PRIMARY KEY (id);

-- Name: client_errors client_errors_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.client_errors
    ADD CONSTRAINT client_errors_pkey PRIMARY KEY (id);

-- Name: cogs_tiers cogs_tiers_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cogs_tiers
    ADD CONSTRAINT cogs_tiers_pkey PRIMARY KEY (id);

-- Name: cogs_tiers cogs_tiers_run_size_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.cogs_tiers
    ADD CONSTRAINT cogs_tiers_run_size_key UNIQUE (run_size);

-- Name: company_profile company_profile_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.company_profile
    ADD CONSTRAINT company_profile_pkey PRIMARY KEY (key);

-- Name: company_resources company_resources_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.company_resources
    ADD CONSTRAINT company_resources_pkey PRIMARY KEY (id);

-- Name: competitor_facts competitor_facts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.competitor_facts
    ADD CONSTRAINT competitor_facts_pkey PRIMARY KEY (id);

-- Name: competitor_reports competitor_reports_month_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.competitor_reports
    ADD CONSTRAINT competitor_reports_month_key UNIQUE (month);

-- Name: competitor_reports competitor_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.competitor_reports
    ADD CONSTRAINT competitor_reports_pkey PRIMARY KEY (id);

-- Name: competitors competitors_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.competitors
    ADD CONSTRAINT competitors_pkey PRIMARY KEY (id);

-- Name: competitors competitors_slug_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.competitors
    ADD CONSTRAINT competitors_slug_key UNIQUE (slug);

-- Name: content_attachments content_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_attachments
    ADD CONSTRAINT content_attachments_pkey PRIMARY KEY (id);

-- Name: content_cards content_cards_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_cards
    ADD CONSTRAINT content_cards_pkey PRIMARY KEY (id);

-- Name: content_chat content_chat_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_chat
    ADD CONSTRAINT content_chat_pkey PRIMARY KEY (id);

-- Name: content_comments content_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_comments
    ADD CONSTRAINT content_comments_pkey PRIMARY KEY (id);

-- Name: content_experiments content_experiments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_experiments
    ADD CONSTRAINT content_experiments_pkey PRIMARY KEY (id);

-- Name: content_field_options content_field_options_field_key_value_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_field_options
    ADD CONSTRAINT content_field_options_field_key_value_key UNIQUE (field_key, value);

-- Name: content_field_options content_field_options_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_field_options
    ADD CONSTRAINT content_field_options_pkey PRIMARY KEY (id);

-- Name: content_footage content_footage_clip_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_footage
    ADD CONSTRAINT content_footage_clip_id_key UNIQUE (clip_id);

-- Name: content_footage content_footage_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_footage
    ADD CONSTRAINT content_footage_pkey PRIMARY KEY (id);

-- Name: content_jobs content_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_jobs
    ADD CONSTRAINT content_jobs_pkey PRIMARY KEY (id);

-- Name: content_pieces content_pieces_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_pieces
    ADD CONSTRAINT content_pieces_pkey PRIMARY KEY (id);

-- Name: content_pieces content_pieces_short_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_pieces
    ADD CONSTRAINT content_pieces_short_id_key UNIQUE (short_id);

-- Name: content_plan_log content_plan_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_plan_log
    ADD CONSTRAINT content_plan_log_pkey PRIMARY KEY (id);

-- Name: content_plan_sections content_plan_sections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_plan_sections
    ADD CONSTRAINT content_plan_sections_pkey PRIMARY KEY (key);

-- Name: content_reactions content_reactions_piece_id_author_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_reactions
    ADD CONSTRAINT content_reactions_piece_id_author_key UNIQUE (piece_id, author);

-- Name: content_reactions content_reactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_reactions
    ADD CONSTRAINT content_reactions_pkey PRIMARY KEY (id);

-- Name: content_references content_references_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_references
    ADD CONSTRAINT content_references_pkey PRIMARY KEY (id);

-- Name: content_references content_references_studio_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_references
    ADD CONSTRAINT content_references_studio_id_key UNIQUE (studio_id);

-- Name: content_results content_results_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_results
    ADD CONSTRAINT content_results_pkey PRIMARY KEY (id);

-- Name: content_results content_results_post_day; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_results
    ADD CONSTRAINT content_results_post_day UNIQUE (post_url, pulled_on);

-- Name: content_rules content_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_rules
    ADD CONSTRAINT content_rules_pkey PRIMARY KEY (id);

-- Name: content_rules content_rules_studio_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_rules
    ADD CONSTRAINT content_rules_studio_id_key UNIQUE (studio_id);

-- Name: content_versions content_versions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_versions
    ADD CONSTRAINT content_versions_pkey PRIMARY KEY (id);

-- Name: copilot_jobs copilot_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.copilot_jobs
    ADD CONSTRAINT copilot_jobs_pkey PRIMARY KEY (id);

-- Name: creators creators_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.creators
    ADD CONSTRAINT creators_pkey PRIMARY KEY (id);

-- Name: crm_accounts crm_accounts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.crm_accounts
    ADD CONSTRAINT crm_accounts_pkey PRIMARY KEY (id);

-- Name: crm_activities crm_activities_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.crm_activities
    ADD CONSTRAINT crm_activities_pkey PRIMARY KEY (id);

-- Name: deck_links deck_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_links
    ADD CONSTRAINT deck_links_pkey PRIMARY KEY (id);

-- Name: deck_links deck_links_token_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_links
    ADD CONSTRAINT deck_links_token_key UNIQUE (token);

-- Name: deck_metrics deck_metrics_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_metrics
    ADD CONSTRAINT deck_metrics_pkey PRIMARY KEY (section);

-- Name: deck_slide_order deck_slide_order_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_slide_order
    ADD CONSTRAINT deck_slide_order_pkey PRIMARY KEY (id);

-- Name: deck_snapshots deck_snapshots_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_snapshots
    ADD CONSTRAINT deck_snapshots_pkey PRIMARY KEY (id);

-- Name: events events_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.events
    ADD CONSTRAINT events_pkey PRIMARY KEY (id);

-- Name: finance_settings finance_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.finance_settings
    ADD CONSTRAINT finance_settings_pkey PRIMARY KEY (key);

-- Name: financing_events financing_events_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.financing_events
    ADD CONSTRAINT financing_events_pkey PRIMARY KEY (id);

-- Name: formulation_specs formulation_specs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.formulation_specs
    ADD CONSTRAINT formulation_specs_pkey PRIMARY KEY (line);

-- Name: gift_log gift_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.gift_log
    ADD CONSTRAINT gift_log_pkey PRIMARY KEY (id);

-- Name: gifts gifts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.gifts
    ADD CONSTRAINT gifts_pkey PRIMARY KEY (id);

-- Name: growth_forecast growth_forecast_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.growth_forecast
    ADD CONSTRAINT growth_forecast_pkey PRIMARY KEY (model_month);

-- Name: import_batches import_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.import_batches
    ADD CONSTRAINT import_batches_pkey PRIMARY KEY (id);

-- Name: inventory_ledger inventory_ledger_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.inventory_ledger
    ADD CONSTRAINT inventory_ledger_pkey PRIMARY KEY (id);

-- Name: keg_formats keg_formats_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.keg_formats
    ADD CONSTRAINT keg_formats_pkey PRIMARY KEY (id);

-- Name: klaviyo_daily klaviyo_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.klaviyo_daily
    ADD CONSTRAINT klaviyo_daily_pkey PRIMARY KEY (day);

-- Name: ledger_adjustments ledger_adjustments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.ledger_adjustments
    ADD CONSTRAINT ledger_adjustments_pkey PRIMARY KEY (id);

-- Name: mail_threads mail_threads_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.mail_threads
    ADD CONSTRAINT mail_threads_pkey PRIMARY KEY (account, thread_id);

-- Name: map_places map_places_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.map_places
    ADD CONSTRAINT map_places_pkey PRIMARY KEY (id);

-- Name: merchant_rules merchant_rules_pattern_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.merchant_rules
    ADD CONSTRAINT merchant_rules_pattern_key UNIQUE (pattern);

-- Name: merchant_rules merchant_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.merchant_rules
    ADD CONSTRAINT merchant_rules_pkey PRIMARY KEY (id);

-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);

-- Name: outreach_jobs outreach_jobs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.outreach_jobs
    ADD CONSTRAINT outreach_jobs_pkey PRIMARY KEY (id);

-- Name: outreach_sends outreach_sends_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.outreach_sends
    ADD CONSTRAINT outreach_sends_pkey PRIMARY KEY (id);

-- Name: outreach_templates outreach_templates_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.outreach_templates
    ADD CONSTRAINT outreach_templates_pkey PRIMARY KEY (id);

-- Name: pack_formats pack_formats_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.pack_formats
    ADD CONSTRAINT pack_formats_pkey PRIMARY KEY (id);

-- Name: people people_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (id);

-- Name: plan_flag_dismissals plan_flag_dismissals_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.plan_flag_dismissals
    ADD CONSTRAINT plan_flag_dismissals_pkey PRIMARY KEY (key);

-- Name: planned_runs planned_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.planned_runs
    ADD CONSTRAINT planned_runs_pkey PRIMARY KEY (id);

-- Name: po_line_items po_line_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.po_line_items
    ADD CONSTRAINT po_line_items_pkey PRIMARY KEY (id);

-- Name: press_pitches press_pitches_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.press_pitches
    ADD CONSTRAINT press_pitches_pkey PRIMARY KEY (id);

-- Name: production_runs production_runs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.production_runs
    ADD CONSTRAINT production_runs_pkey PRIMARY KEY (id);

-- Name: promo_items promo_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.promo_items
    ADD CONSTRAINT promo_items_pkey PRIMARY KEY (id);

-- Name: promo_orders promo_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.promo_orders
    ADD CONSTRAINT promo_orders_pkey PRIMARY KEY (id);

-- Name: promo_usage promo_usage_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.promo_usage
    ADD CONSTRAINT promo_usage_pkey PRIMARY KEY (id);

-- Name: purchase_orders purchase_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_pkey PRIMARY KEY (id);

-- Name: purchase_orders purchase_orders_po_number_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_po_number_key UNIQUE (po_number);

-- Name: push_sent push_sent_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.push_sent
    ADD CONSTRAINT push_sent_pkey PRIMARY KEY (account, key);

-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);

-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);

-- Name: push_vapid push_vapid_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.push_vapid
    ADD CONSTRAINT push_vapid_pkey PRIMARY KEY (id);

-- Name: raise_audit raise_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_audit
    ADD CONSTRAINT raise_audit_pkey PRIMARY KEY (id);

-- Name: raise_config raise_config_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_config
    ADD CONSTRAINT raise_config_pkey PRIMARY KEY (id);

-- Name: raise_connections raise_connections_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_connections
    ADD CONSTRAINT raise_connections_pkey PRIMARY KEY (id);

-- Name: raise_flags raise_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_flags
    ADD CONSTRAINT raise_flags_pkey PRIMARY KEY (id);

-- Name: raise_prospects raise_prospects_event_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_prospects
    ADD CONSTRAINT raise_prospects_event_id_key UNIQUE (event_id);

-- Name: raise_prospects raise_prospects_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_prospects
    ADD CONSTRAINT raise_prospects_pkey PRIMARY KEY (id);

-- Name: raise_touches raise_touches_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_touches
    ADD CONSTRAINT raise_touches_pkey PRIMARY KEY (id);

-- Name: raise_warm_paths raise_warm_paths_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_warm_paths
    ADD CONSTRAINT raise_warm_paths_pkey PRIMARY KEY (id);

-- Name: rate_cards rate_cards_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.rate_cards
    ADD CONSTRAINT rate_cards_pkey PRIMARY KEY (id);

-- Name: raw_inventory raw_inventory_code_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raw_inventory
    ADD CONSTRAINT raw_inventory_code_key UNIQUE (code);

-- Name: raw_inventory raw_inventory_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raw_inventory
    ADD CONSTRAINT raw_inventory_pkey PRIMARY KEY (id);

-- Name: receipts receipts_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.receipts
    ADD CONSTRAINT receipts_pkey PRIMARY KEY (id);

-- Name: relationship_log relationship_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.relationship_log
    ADD CONSTRAINT relationship_log_pkey PRIMARY KEY (id);

-- Name: relationship_notes relationship_notes_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.relationship_notes
    ADD CONSTRAINT relationship_notes_pkey PRIMARY KEY (id);

-- Name: resource_links resource_links_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_pkey PRIMARY KEY (id);

-- Name: resource_links resource_links_token_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_token_key UNIQUE (token);

-- Name: resource_views resource_views_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.resource_views
    ADD CONSTRAINT resource_views_pkey PRIMARY KEY (id);

-- Name: retail_partners retail_partners_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.retail_partners
    ADD CONSTRAINT retail_partners_pkey PRIMARY KEY (id);

-- Name: revenue_forecast revenue_forecast_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.revenue_forecast
    ADD CONSTRAINT revenue_forecast_pkey PRIMARY KEY (scenario);

-- Name: scanned_emails scanned_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.scanned_emails
    ADD CONSTRAINT scanned_emails_pkey PRIMARY KEY (gmail_message_id);

-- Name: seeding_campaigns seeding_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.seeding_campaigns
    ADD CONSTRAINT seeding_campaigns_pkey PRIMARY KEY (id);

-- Name: self_heal_log self_heal_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.self_heal_log
    ADD CONSTRAINT self_heal_log_pkey PRIMARY KEY (id);

-- Name: session_handoffs session_handoffs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.session_handoffs
    ADD CONSTRAINT session_handoffs_pkey PRIMARY KEY (id);

-- Name: settings settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.settings
    ADD CONSTRAINT settings_pkey PRIMARY KEY (key);

-- Name: shipment_items shipment_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.shipment_items
    ADD CONSTRAINT shipment_items_pkey PRIMARY KEY (id);

-- Name: shipments shipments_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_pkey PRIMARY KEY (id);

-- Name: shopify_orders shopify_orders_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.shopify_orders
    ADD CONSTRAINT shopify_orders_pkey PRIMARY KEY (id);

-- Name: sku_cogs sku_cogs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sku_cogs
    ADD CONSTRAINT sku_cogs_pkey PRIMARY KEY (id);

-- Name: skus skus_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.skus
    ADD CONSTRAINT skus_pkey PRIMARY KEY (id);

-- Name: social_daily social_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.social_daily
    ADD CONSTRAINT social_daily_pkey PRIMARY KEY (day, brand_id, platform);

-- Name: sourcing_answers sourcing_answers_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sourcing_answers
    ADD CONSTRAINT sourcing_answers_pkey PRIMARY KEY (id);

-- Name: sourcing_questions sourcing_questions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sourcing_questions
    ADD CONSTRAINT sourcing_questions_pkey PRIMARY KEY (id);

-- Name: state_rule_log state_rule_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.state_rule_log
    ADD CONSTRAINT state_rule_log_pkey PRIMARY KEY (id);

-- Name: state_rules state_rules_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.state_rules
    ADD CONSTRAINT state_rules_pkey PRIMARY KEY (state);

-- Name: store_sessions_daily store_sessions_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.store_sessions_daily
    ADD CONSTRAINT store_sessions_daily_pkey PRIMARY KEY (day, landing_path);

-- Name: store_traffic_daily store_traffic_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.store_traffic_daily
    ADD CONSTRAINT store_traffic_daily_pkey PRIMARY KEY (day, source, referrer);

-- Name: supply_order_marks supply_order_marks_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.supply_order_marks
    ADD CONSTRAINT supply_order_marks_pkey PRIMARY KEY (vendor_id);

-- Name: task_work task_work_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.task_work
    ADD CONSTRAINT task_work_pkey PRIMARY KEY (id);

-- Name: tenplus_history tenplus_history_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tenplus_history
    ADD CONSTRAINT tenplus_history_pkey PRIMARY KEY (id);

-- Name: tenplus tenplus_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tenplus
    ADD CONSTRAINT tenplus_pkey PRIMARY KEY (id);

-- Name: tracking_finds tracking_finds_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tracking_finds
    ADD CONSTRAINT tracking_finds_pkey PRIMARY KEY (number);

-- Name: trade_costs trade_costs_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.trade_costs
    ADD CONSTRAINT trade_costs_pkey PRIMARY KEY (id);

-- Name: trading_days trading_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.trading_days
    ADD CONSTRAINT trading_days_pkey PRIMARY KEY (day, trader);

-- Name: trading_sessions trading_sessions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.trading_sessions
    ADD CONSTRAINT trading_sessions_pkey PRIMARY KEY (id);

-- Name: transactions transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_pkey PRIMARY KEY (id);

-- Name: vendor_coa vendor_coa_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_coa
    ADD CONSTRAINT vendor_coa_pkey PRIMARY KEY (id);

-- Name: vendor_communications vendor_communications_gmail_message_id_key; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_communications
    ADD CONSTRAINT vendor_communications_gmail_message_id_key UNIQUE (gmail_message_id);

-- Name: vendor_communications vendor_communications_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_communications
    ADD CONSTRAINT vendor_communications_pkey PRIMARY KEY (id);

-- Name: vendor_flags vendor_flags_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_flags
    ADD CONSTRAINT vendor_flags_pkey PRIMARY KEY (id);

-- Name: vendor_lead_times vendor_lead_times_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_lead_times
    ADD CONSTRAINT vendor_lead_times_pkey PRIMARY KEY (vendor_id);

-- Name: vendor_prices vendor_prices_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_prices
    ADD CONSTRAINT vendor_prices_pkey PRIMARY KEY (id);

-- Name: vendors vendors_pkey; Type: CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendors
    ADD CONSTRAINT vendors_pkey PRIMARY KEY (id);

-- Name: account_line_interest_line_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX account_line_interest_line_idx ON public.account_line_interest USING btree (line);

-- Name: bank_credits_batch_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX bank_credits_batch_idx ON public.bank_credits USING btree (import_batch_id);

-- Name: bank_credits_date_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX bank_credits_date_idx ON public.bank_credits USING btree (date);

-- Name: bom_items_sku_costcode_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX bom_items_sku_costcode_uniq ON public.bom_items USING btree (sku_id, cost_code);

-- Name: brand_documents_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX brand_documents_created_idx ON public.brand_documents USING btree (created_at DESC);

-- Name: brand_links_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX brand_links_created_idx ON public.brand_links USING btree (created_at DESC);

-- Name: call_log_account_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX call_log_account_at_idx ON public.call_log USING btree (account, meeting_at DESC);

-- Name: card_attachments_card_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX card_attachments_card_idx ON public.card_attachments USING btree (card_id);

-- Name: channel_orders_partner_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX channel_orders_partner_idx ON public.channel_orders USING btree (partner_id);

-- Name: client_errors_created_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX client_errors_created_at_idx ON public.client_errors USING btree (created_at DESC);

-- Name: client_errors_fingerprint_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX client_errors_fingerprint_idx ON public.client_errors USING btree (fingerprint);

-- Name: competitor_facts_comp_kind; Type: INDEX; Schema: public; Owner: -

CREATE INDEX competitor_facts_comp_kind ON public.competitor_facts USING btree (competitor_id, kind, observed_at DESC);

-- Name: competitor_facts_period; Type: INDEX; Schema: public; Owner: -

CREATE INDEX competitor_facts_period ON public.competitor_facts USING btree (period);

-- Name: content_attachments_piece_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_attachments_piece_idx ON public.content_attachments USING btree (piece_id);

-- Name: content_cards_studio_id_key; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX content_cards_studio_id_key ON public.content_cards USING btree (studio_id);

-- Name: content_chat_card_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_chat_card_idx ON public.content_chat USING btree (card_id, created_at);

-- Name: content_comments_piece_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_comments_piece_idx ON public.content_comments USING btree (piece_id, created_at);

-- Name: content_jobs_card_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_jobs_card_idx ON public.content_jobs USING btree (card_id, created_at DESC);

-- Name: content_jobs_one_open; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX content_jobs_one_open ON public.content_jobs USING btree (card_id, kind) WHERE (status = ANY (ARRAY['queued'::text, 'running'::text]));

-- Name: content_jobs_open_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_jobs_open_idx ON public.content_jobs USING btree (status, runs) WHERE (status = ANY (ARRAY['queued'::text, 'running'::text]));

-- Name: content_pieces_funnel_stage_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_pieces_funnel_stage_idx ON public.content_pieces USING btree (funnel_stage);

-- Name: content_pieces_review_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_pieces_review_idx ON public.content_pieces USING btree (review_requested_from) WHERE (review_requested_from IS NOT NULL);

-- Name: content_pieces_status_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_pieces_status_idx ON public.content_pieces USING btree (status);

-- Name: content_pieces_week_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_pieces_week_idx ON public.content_pieces USING btree (week);

-- Name: content_plan_log_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_plan_log_at_idx ON public.content_plan_log USING btree (at DESC);

-- Name: content_reactions_piece_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_reactions_piece_idx ON public.content_reactions USING btree (piece_id);

-- Name: content_results_post_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_results_post_idx ON public.content_results USING btree (post_url, pulled_at DESC);

-- Name: content_versions_card_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX content_versions_card_idx ON public.content_versions USING btree (card_id);

-- Name: copilot_jobs_created_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX copilot_jobs_created_at_idx ON public.copilot_jobs USING btree (created_at);

-- Name: creators_handle_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX creators_handle_uniq ON public.creators USING btree (platform, lower(handle)) WHERE ((handle IS NOT NULL) AND (handle <> ''::text));

-- Name: creators_stage_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX creators_stage_idx ON public.creators USING btree (stage);

-- Name: crm_accounts_buyability_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX crm_accounts_buyability_idx ON public.crm_accounts USING btree (buyability);

-- Name: crm_accounts_type_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX crm_accounts_type_idx ON public.crm_accounts USING btree (account_type);

-- Name: crm_activities_account_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX crm_activities_account_idx ON public.crm_activities USING btree (account_id);

-- Name: deck_links_event_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX deck_links_event_idx ON public.deck_links USING btree (event_id) WHERE (event_id IS NOT NULL);

-- Name: financing_events_parent_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX financing_events_parent_idx ON public.financing_events USING btree (parent_id);

-- Name: gifts_campaign_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX gifts_campaign_idx ON public.gifts USING btree (campaign_id);

-- Name: gifts_creator_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX gifts_creator_idx ON public.gifts USING btree (creator_id) WHERE (creator_id IS NOT NULL);

-- Name: gifts_email_hash_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX gifts_email_hash_idx ON public.gifts USING btree (email_hash) WHERE (email_hash IS NOT NULL);

-- Name: gifts_status_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX gifts_status_idx ON public.gifts USING btree (status);

-- Name: idx_deck_links_token; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_deck_links_token ON public.deck_links USING btree (token) WHERE (NOT revoked);

-- Name: idx_deck_snapshots_current; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_deck_snapshots_current ON public.deck_snapshots USING btree (is_current, published_at DESC);

-- Name: idx_resource_links_batch; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_resource_links_batch ON public.resource_links USING btree (batch_id);

-- Name: idx_resource_links_resource; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_resource_links_resource ON public.resource_links USING btree (resource_id);

-- Name: idx_resource_views_link; Type: INDEX; Schema: public; Owner: -

CREATE INDEX idx_resource_views_link ON public.resource_views USING btree (link_id, opened_at DESC);

-- Name: inventory_ledger_code_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX inventory_ledger_code_idx ON public.inventory_ledger USING btree (code, occurred_on);

-- Name: inventory_ledger_source_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX inventory_ledger_source_idx ON public.inventory_ledger USING btree (source_type, source_id);

-- Name: mail_threads_board_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX mail_threads_board_idx ON public.mail_threads USING btree (account, status, whose_turn, last_message_at);

-- Name: mail_threads_due_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX mail_threads_due_idx ON public.mail_threads USING btree (account, needs_summary, updated_at) WHERE needs_summary;

-- Name: mail_threads_pipeline_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX mail_threads_pipeline_idx ON public.mail_threads USING btree (account, pipeline) WHERE (pipeline IS NOT NULL);

-- Name: mail_threads_relationship_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX mail_threads_relationship_idx ON public.mail_threads USING btree (relationship_kind, relationship_id) WHERE (relationship_id IS NOT NULL);

-- Name: map_places_layer_name_city_idx; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX map_places_layer_name_city_idx ON public.map_places USING btree (layer, name, city);

-- Name: notifications_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX notifications_created_idx ON public.notifications USING btree (created_at DESC);

-- Name: notifications_target_unread_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX notifications_target_unread_idx ON public.notifications USING btree (target_user, read_at DESC);

-- Name: outreach_sends_account_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX outreach_sends_account_idx ON public.outreach_sends USING btree (account_id);

-- Name: outreach_sends_due_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX outreach_sends_due_idx ON public.outreach_sends USING btree (scheduled_at) WHERE (status = 'queued'::text);

-- Name: outreach_sends_template_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX outreach_sends_template_idx ON public.outreach_sends USING btree (template_id);

-- Name: outreach_sends_vendor_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX outreach_sends_vendor_idx ON public.outreach_sends USING btree (vendor_id) WHERE (vendor_id IS NOT NULL);

-- Name: outreach_templates_audience_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX outreach_templates_audience_idx ON public.outreach_templates USING btree (audience, status);

-- Name: po_line_items_po_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX po_line_items_po_idx ON public.po_line_items USING btree (po_id);

-- Name: press_pitches_audience_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX press_pitches_audience_idx ON public.press_pitches USING btree (audience, pr_id);

-- Name: press_pitches_one_per_template; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX press_pitches_one_per_template ON public.press_pitches USING btree (audience, pr_id, template_id) WHERE (status <> 'discarded'::text);

-- Name: press_pitches_pr_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX press_pitches_pr_idx ON public.press_pitches USING btree (pr_id);

-- Name: press_pitches_status_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX press_pitches_status_idx ON public.press_pitches USING btree (status, mailbox);

-- Name: promo_orders_item_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX promo_orders_item_idx ON public.promo_orders USING btree (item_id);

-- Name: promo_usage_event_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX promo_usage_event_idx ON public.promo_usage USING btree (event_id);

-- Name: promo_usage_item_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX promo_usage_item_idx ON public.promo_usage USING btree (item_id);

-- Name: push_subscriptions_account; Type: INDEX; Schema: public; Owner: -

CREATE INDEX push_subscriptions_account ON public.push_subscriptions USING btree (account);

-- Name: raise_audit_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_audit_at_idx ON public.raise_audit USING btree (at DESC);

-- Name: raise_audit_prospect_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_audit_prospect_idx ON public.raise_audit USING btree (prospect_id, at DESC);

-- Name: raise_connections_firm_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_connections_firm_idx ON public.raise_connections USING btree (firm_key) WHERE ((firm_key IS NOT NULL) AND (firm_key <> ''::text));

-- Name: raise_connections_name_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_connections_name_idx ON public.raise_connections USING btree (name_key);

-- Name: raise_flags_open_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_flags_open_idx ON public.raise_flags USING btree (created_at DESC) WHERE (dismissed_at IS NULL);

-- Name: raise_prospects_dedupe_idx; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX raise_prospects_dedupe_idx ON public.raise_prospects USING btree (dedupe_key) WHERE (dedupe_key IS NOT NULL);

-- Name: raise_prospects_email_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_prospects_email_idx ON public.raise_prospects USING btree (lower(email)) WHERE (email IS NOT NULL);

-- Name: raise_prospects_tags_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_prospects_tags_idx ON public.raise_prospects USING gin (tags);

-- Name: raise_touches_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_touches_created_idx ON public.raise_touches USING btree (created_at DESC);

-- Name: raise_touches_open_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_touches_open_idx ON public.raise_touches USING btree (status) WHERE (status = ANY (ARRAY['drafted'::text, 'sent'::text]));

-- Name: raise_touches_prospect_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_touches_prospect_idx ON public.raise_touches USING btree (prospect_id, created_at DESC);

-- Name: raise_touches_received_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX raise_touches_received_uniq ON public.raise_touches USING btree (gmail_message_id) WHERE ((status = 'received'::text) AND (gmail_message_id IS NOT NULL));

-- Name: raise_touches_send_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX raise_touches_send_at_idx ON public.raise_touches USING btree (send_at) WHERE ((status = 'drafted'::text) AND (send_at IS NOT NULL));

-- Name: raise_warm_paths_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX raise_warm_paths_uniq ON public.raise_warm_paths USING btree (prospect_id, lower(COALESCE(connector_email, connector_name)));

-- Name: rate_cards_provider_code_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX rate_cards_provider_code_uniq ON public.rate_cards USING btree (provider, code);

-- Name: receipts_card_last4_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_card_last4_idx ON public.receipts USING btree (card_last4);

-- Name: receipts_due_date_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_due_date_idx ON public.receipts USING btree (due_date);

-- Name: receipts_gmail_message_id_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX receipts_gmail_message_id_uniq ON public.receipts USING btree (gmail_message_id) WHERE (gmail_message_id IS NOT NULL);

-- Name: receipts_month_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_month_idx ON public.receipts USING btree (month);

-- Name: receipts_payment_terms_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_payment_terms_idx ON public.receipts USING btree (payment_terms);

-- Name: receipts_status_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_status_idx ON public.receipts USING btree (status);

-- Name: receipts_type_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_type_idx ON public.receipts USING btree (type);

-- Name: receipts_vendor_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX receipts_vendor_idx ON public.receipts USING btree (vendor_id);

-- Name: relationship_log_ref_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX relationship_log_ref_idx ON public.relationship_log USING btree (kind, ref_id, created_at DESC);

-- Name: relationship_notes_ref_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX relationship_notes_ref_idx ON public.relationship_notes USING btree (kind, ref_id, created_at DESC);

-- Name: retail_partners_channel_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX retail_partners_channel_idx ON public.retail_partners USING btree (channel_id);

-- Name: seeding_campaigns_date; Type: INDEX; Schema: public; Owner: -

CREATE INDEX seeding_campaigns_date ON public.seeding_campaigns USING btree (campaign_date);

-- Name: self_heal_log_run_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX self_heal_log_run_idx ON public.self_heal_log USING btree (run_id);

-- Name: session_handoffs_account_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX session_handoffs_account_idx ON public.session_handoffs USING btree (account, created_at DESC);

-- Name: session_handoffs_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX session_handoffs_created_idx ON public.session_handoffs USING btree (created_at DESC);

-- Name: shipment_items_shipment_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX shipment_items_shipment_idx ON public.shipment_items USING btree (shipment_id);

-- Name: shipments_status_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX shipments_status_idx ON public.shipments USING btree (status, eta);

-- Name: shopify_orders_created_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX shopify_orders_created_idx ON public.shopify_orders USING btree (created_at);

-- Name: shopify_orders_customer_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX shopify_orders_customer_idx ON public.shopify_orders USING btree (customer_key, created_at);

-- Name: sku_cogs_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX sku_cogs_uniq ON public.sku_cogs USING btree (sku_id, run_size, component);

-- Name: sourcing_answers_q_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX sourcing_answers_q_idx ON public.sourcing_answers USING btree (question_id, created_at);

-- Name: sourcing_questions_event_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX sourcing_questions_event_idx ON public.sourcing_questions USING btree (event_id, status);

-- Name: sourcing_questions_num_idx; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX sourcing_questions_num_idx ON public.sourcing_questions USING btree (num);

-- Name: state_rule_log_state_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX state_rule_log_state_idx ON public.state_rule_log USING btree (state, created_at DESC);

-- Name: task_work_task_id_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX task_work_task_id_idx ON public.task_work USING btree (task_id);

-- Name: tenplus_history_row_at; Type: INDEX; Schema: public; Owner: -

CREATE INDEX tenplus_history_row_at ON public.tenplus_history USING btree (row_id, at);

-- Name: tracking_finds_state_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX tracking_finds_state_idx ON public.tracking_finds USING btree (state, found_at DESC);

-- Name: trade_costs_partner_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX trade_costs_partner_idx ON public.trade_costs USING btree (partner_id);

-- Name: trading_sessions_day_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX trading_sessions_day_idx ON public.trading_sessions USING btree (day);

-- Name: trading_sessions_trader_day_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX trading_sessions_trader_day_idx ON public.trading_sessions USING btree (trader, day);

-- Name: transactions_bucket_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_bucket_idx ON public.transactions USING btree (bucket);

-- Name: transactions_date_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_date_idx ON public.transactions USING btree (date);

-- Name: transactions_external_id_uniq; Type: INDEX; Schema: public; Owner: -

CREATE UNIQUE INDEX transactions_external_id_uniq ON public.transactions USING btree (external_id) WHERE (external_id IS NOT NULL);

-- Name: transactions_import_batch_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_import_batch_idx ON public.transactions USING btree (import_batch_id);

-- Name: transactions_month_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_month_idx ON public.transactions USING btree (month);

-- Name: transactions_status_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_status_idx ON public.transactions USING btree (status);

-- Name: transactions_status_receipt_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_status_receipt_idx ON public.transactions USING btree (status, receipt_id);

-- Name: transactions_vendor_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX transactions_vendor_idx ON public.transactions USING btree (vendor_id);

-- Name: tx_source_account_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX tx_source_account_idx ON public.transactions USING btree (source_account_id);

-- Name: vendor_coa_lookup; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_coa_lookup ON public.vendor_coa USING btree (vendor_id, lot);

-- Name: vendor_comms_from_domain_ix; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_comms_from_domain_ix ON public.vendor_communications USING btree (from_domain);

-- Name: vendor_comms_sent_at_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_comms_sent_at_idx ON public.vendor_communications USING btree (sent_at DESC);

-- Name: vendor_comms_thread_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_comms_thread_idx ON public.vendor_communications USING btree (gmail_thread_id);

-- Name: vendor_comms_vendor_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_comms_vendor_idx ON public.vendor_communications USING btree (vendor_id);

-- Name: vendor_flags_vendor_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_flags_vendor_idx ON public.vendor_flags USING btree (vendor_id, created_at);

-- Name: vendor_prices_lookup; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendor_prices_lookup ON public.vendor_prices USING btree (vendor_id, product_code, min_qty);

-- Name: vendors_email_domain_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendors_email_domain_idx ON public.vendors USING btree (email_domain);

-- Name: vendors_name_idx; Type: INDEX; Schema: public; Owner: -

CREATE INDEX vendors_name_idx ON public.vendors USING btree (name);

-- Name: category_rules category_rules_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER category_rules_touch BEFORE UPDATE ON public.category_rules FOR EACH ROW EXECUTE FUNCTION public.category_rules_touch();

-- Name: company_resources company_resources_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER company_resources_touch BEFORE UPDATE ON public.company_resources FOR EACH ROW EXECUTE FUNCTION public.company_resources_touch();

-- Name: content_experiments content_experiments_deleted; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER content_experiments_deleted AFTER DELETE ON public.content_experiments FOR EACH ROW EXECUTE FUNCTION public.content_experiments_deleted();

-- Name: content_experiments content_experiments_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER content_experiments_touch BEFORE INSERT OR UPDATE ON public.content_experiments FOR EACH ROW EXECUTE FUNCTION public.content_plan_touch();

-- Name: content_plan_log content_plan_log_frozen; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER content_plan_log_frozen BEFORE DELETE OR UPDATE ON public.content_plan_log FOR EACH ROW EXECUTE FUNCTION public.content_plan_log_frozen();

-- Name: content_plan_sections content_plan_sections_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER content_plan_sections_touch BEFORE INSERT OR UPDATE ON public.content_plan_sections FOR EACH ROW EXECUTE FUNCTION public.content_plan_touch();

-- Name: creators creators_lifecycle; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER creators_lifecycle AFTER UPDATE OF stage ON public.creators FOR EACH ROW EXECUTE FUNCTION public.creators_lifecycle();

-- Name: creators creators_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER creators_touch BEFORE INSERT OR UPDATE ON public.creators FOR EACH ROW EXECUTE FUNCTION public.creators_touch();

-- Name: crm_accounts crm_accounts_lifecycle; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER crm_accounts_lifecycle AFTER UPDATE OF stage ON public.crm_accounts FOR EACH ROW EXECUTE FUNCTION public.crm_accounts_lifecycle();

-- Name: crm_accounts crm_accounts_state_note; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER crm_accounts_state_note AFTER INSERT OR UPDATE OF state ON public.crm_accounts FOR EACH ROW EXECUTE FUNCTION public.crm_accounts_state_note();

-- Name: events events_lifecycle; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER events_lifecycle AFTER UPDATE OF status ON public.events FOR EACH ROW EXECUTE FUNCTION public.events_lifecycle();

-- Name: financing_events financing_events_lifecycle; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER financing_events_lifecycle AFTER UPDATE OF stage ON public.financing_events FOR EACH ROW EXECUTE FUNCTION public.financing_events_lifecycle();

-- Name: financing_events financing_events_pass_dnc; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER financing_events_pass_dnc AFTER UPDATE OF stage, pass_reason ON public.financing_events FOR EACH ROW EXECUTE FUNCTION public.raise_pass_blocks_contact();

-- Name: gifts gifts_before_delete; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER gifts_before_delete BEFORE DELETE ON public.gifts FOR EACH ROW EXECUTE FUNCTION public.gifts_before_delete();

-- Name: gifts gifts_rollup; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER gifts_rollup AFTER INSERT OR DELETE OR UPDATE ON public.gifts FOR EACH ROW EXECUTE FUNCTION public.gifts_rollup();

-- Name: gifts gifts_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER gifts_touch BEFORE INSERT OR UPDATE ON public.gifts FOR EACH ROW EXECUTE FUNCTION public.gifts_touch();

-- Name: ledger_adjustments ledger_adjustment_balanced; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER ledger_adjustment_balanced BEFORE INSERT OR UPDATE ON public.ledger_adjustments FOR EACH ROW EXECUTE FUNCTION public.ledger_adjustment_balanced();

-- Name: outreach_sends outreach_sends_guard; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER outreach_sends_guard BEFORE INSERT OR UPDATE ON public.outreach_sends FOR EACH ROW EXECUTE FUNCTION public.outreach_guard_send();

-- Name: po_line_items po_line_vendor_guard; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER po_line_vendor_guard BEFORE INSERT OR UPDATE ON public.po_line_items FOR EACH ROW EXECUTE FUNCTION public.po_line_vendor_guard();

-- Name: purchase_orders po_vendor_change_guard; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER po_vendor_change_guard BEFORE UPDATE ON public.purchase_orders FOR EACH ROW EXECUTE FUNCTION public.po_vendor_change_guard();

-- Name: finance_settings production_date_unconfirm; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER production_date_unconfirm AFTER INSERT OR UPDATE OF txt ON public.finance_settings FOR EACH ROW WHEN ((new.key = 'production_target_date'::text)) EXECUTE FUNCTION public.production_date_unconfirm();

-- Name: client_errors prune_client_errors_tg; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER prune_client_errors_tg AFTER INSERT ON public.client_errors FOR EACH ROW EXECUTE FUNCTION public.prune_client_errors();

-- Name: raise_audit raise_audit_no_change; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_audit_no_change BEFORE DELETE OR UPDATE ON public.raise_audit FOR EACH ROW EXECUTE FUNCTION public.raise_audit_append_only();

-- Name: raise_audit raise_audit_no_truncate; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_audit_no_truncate BEFORE TRUNCATE ON public.raise_audit FOR EACH STATEMENT EXECUTE FUNCTION public.raise_audit_append_only();

-- Name: raise_config raise_config_audit; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_config_audit AFTER UPDATE ON public.raise_config FOR EACH ROW EXECUTE FUNCTION public.raise_audit_human();

-- Name: raise_config raise_config_guard; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_config_guard BEFORE DELETE OR UPDATE ON public.raise_config FOR EACH ROW EXECUTE FUNCTION public.raise_guard_config();

-- Name: raise_prospects raise_prospects_audit; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_prospects_audit AFTER INSERT OR UPDATE ON public.raise_prospects FOR EACH ROW EXECUTE FUNCTION public.raise_audit_human();

-- Name: raise_prospects raise_prospects_eligibility; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_prospects_eligibility BEFORE INSERT OR UPDATE ON public.raise_prospects FOR EACH ROW EXECUTE FUNCTION public.raise_guard_eligibility();

-- Name: raise_prospects raise_prospects_sync_name; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_prospects_sync_name AFTER INSERT OR UPDATE OF name, firm, event_id ON public.raise_prospects FOR EACH ROW EXECUTE FUNCTION public.raise_sync_investor_name();

-- Name: raise_touches raise_touches_contact; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_touches_contact AFTER INSERT OR UPDATE OF status, sent_at ON public.raise_touches FOR EACH ROW EXECUTE FUNCTION public.raise_touch_contact();

-- Name: raise_touches raise_touches_guard; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER raise_touches_guard BEFORE INSERT OR UPDATE ON public.raise_touches FOR EACH ROW EXECUTE FUNCTION public.raise_guard_touch();

-- Name: seeding_campaigns seeding_gift_rollup; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER seeding_gift_rollup BEFORE INSERT OR UPDATE ON public.seeding_campaigns FOR EACH ROW EXECUTE FUNCTION public.seeding_gift_rollup();

-- Name: sourcing_answers sourcing_answer_moves_status; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER sourcing_answer_moves_status AFTER INSERT ON public.sourcing_answers FOR EACH ROW EXECUTE FUNCTION public.sourcing_answer_moves_status();

-- Name: state_rules state_rules_log; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER state_rules_log AFTER INSERT OR UPDATE ON public.state_rules FOR EACH ROW EXECUTE FUNCTION public.state_rules_log();

-- Name: state_rules state_rules_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER state_rules_touch BEFORE UPDATE ON public.state_rules FOR EACH ROW EXECUTE FUNCTION public.state_rules_touch();

-- Name: task_work task_work_touch; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER task_work_touch BEFORE UPDATE ON public.task_work FOR EACH ROW EXECUTE FUNCTION public.task_work_touch();

-- Name: tenplus tenplus_a_gantt_guard; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER tenplus_a_gantt_guard BEFORE UPDATE ON public.tenplus FOR EACH ROW EXECUTE FUNCTION public.tenplus_gantt_guard();

-- Name: tenplus tenplus_roster_lifecycle; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER tenplus_roster_lifecycle AFTER UPDATE OF tasks ON public.tenplus FOR EACH ROW WHEN ((new.id = 4)) EXECUTE FUNCTION public.roster_lifecycle();

-- Name: tenplus tenplus_touch_updated_at; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER tenplus_touch_updated_at BEFORE UPDATE ON public.tenplus FOR EACH ROW EXECUTE FUNCTION public.tenplus_touch_updated_at();

-- Name: deck_snapshots trg_deck_snapshot_single_current; Type: TRIGGER; Schema: public; Owner: -

CREATE TRIGGER trg_deck_snapshot_single_current AFTER INSERT OR UPDATE OF is_current ON public.deck_snapshots FOR EACH ROW EXECUTE FUNCTION public.deck_snapshot_single_current();

-- Name: account_line_interest account_line_interest_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.account_line_interest
    ADD CONSTRAINT account_line_interest_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.crm_accounts(id) ON DELETE CASCADE;

-- Name: bank_credits bank_credits_import_batch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.bank_credits
    ADD CONSTRAINT bank_credits_import_batch_id_fkey FOREIGN KEY (import_batch_id) REFERENCES public.import_batches(id) ON DELETE SET NULL;

-- Name: bom_items bom_items_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.bom_items
    ADD CONSTRAINT bom_items_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;

-- Name: card_attachments card_attachments_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.card_attachments
    ADD CONSTRAINT card_attachments_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.content_cards(id) ON DELETE CASCADE;

-- Name: channel_orders channel_orders_partner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.channel_orders
    ADD CONSTRAINT channel_orders_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.retail_partners(id) ON DELETE CASCADE;

-- Name: competitor_facts competitor_facts_competitor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.competitor_facts
    ADD CONSTRAINT competitor_facts_competitor_id_fkey FOREIGN KEY (competitor_id) REFERENCES public.competitors(id) ON DELETE CASCADE;

-- Name: content_attachments content_attachments_piece_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_attachments
    ADD CONSTRAINT content_attachments_piece_id_fkey FOREIGN KEY (piece_id) REFERENCES public.content_pieces(id) ON DELETE CASCADE;

-- Name: content_chat content_chat_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_chat
    ADD CONSTRAINT content_chat_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.content_cards(id) ON DELETE CASCADE;

-- Name: content_comments content_comments_piece_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_comments
    ADD CONSTRAINT content_comments_piece_id_fkey FOREIGN KEY (piece_id) REFERENCES public.content_pieces(id) ON DELETE CASCADE;

-- Name: content_jobs content_jobs_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_jobs
    ADD CONSTRAINT content_jobs_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.content_cards(id) ON DELETE CASCADE;

-- Name: content_jobs content_jobs_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_jobs
    ADD CONSTRAINT content_jobs_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.content_versions(id) ON DELETE SET NULL;

-- Name: content_reactions content_reactions_piece_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_reactions
    ADD CONSTRAINT content_reactions_piece_id_fkey FOREIGN KEY (piece_id) REFERENCES public.content_pieces(id) ON DELETE CASCADE;

-- Name: content_references content_references_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_references
    ADD CONSTRAINT content_references_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.content_cards(id) ON DELETE SET NULL;

-- Name: content_versions content_versions_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.content_versions
    ADD CONSTRAINT content_versions_card_id_fkey FOREIGN KEY (card_id) REFERENCES public.content_cards(id) ON DELETE CASCADE;

-- Name: creators creators_crm_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.creators
    ADD CONSTRAINT creators_crm_account_id_fkey FOREIGN KEY (crm_account_id) REFERENCES public.crm_accounts(id) ON DELETE SET NULL;

-- Name: crm_activities crm_activities_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.crm_activities
    ADD CONSTRAINT crm_activities_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.crm_accounts(id) ON DELETE CASCADE;

-- Name: deck_links deck_links_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_links
    ADD CONSTRAINT deck_links_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.financing_events(id) ON DELETE SET NULL;

-- Name: deck_links deck_links_snapshot_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.deck_links
    ADD CONSTRAINT deck_links_snapshot_id_fkey FOREIGN KEY (snapshot_id) REFERENCES public.deck_snapshots(id) ON DELETE SET NULL;

-- Name: financing_events financing_events_parent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.financing_events
    ADD CONSTRAINT financing_events_parent_id_fkey FOREIGN KEY (parent_id) REFERENCES public.financing_events(id) ON DELETE CASCADE;

-- Name: gifts gifts_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.gifts
    ADD CONSTRAINT gifts_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.seeding_campaigns(id) ON DELETE SET NULL;

-- Name: gifts gifts_creator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.gifts
    ADD CONSTRAINT gifts_creator_id_fkey FOREIGN KEY (creator_id) REFERENCES public.creators(id) ON DELETE SET NULL;

-- Name: gifts gifts_crm_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.gifts
    ADD CONSTRAINT gifts_crm_account_id_fkey FOREIGN KEY (crm_account_id) REFERENCES public.crm_accounts(id) ON DELETE SET NULL;

-- Name: gifts gifts_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.gifts
    ADD CONSTRAINT gifts_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE SET NULL;

-- Name: outreach_sends outreach_sends_account_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.outreach_sends
    ADD CONSTRAINT outreach_sends_account_id_fkey FOREIGN KEY (account_id) REFERENCES public.crm_accounts(id) ON DELETE SET NULL;

-- Name: outreach_sends outreach_sends_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.outreach_sends
    ADD CONSTRAINT outreach_sends_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.outreach_templates(id) ON DELETE SET NULL;

-- Name: outreach_templates outreach_templates_based_on_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.outreach_templates
    ADD CONSTRAINT outreach_templates_based_on_fkey FOREIGN KEY (based_on) REFERENCES public.outreach_templates(id) ON DELETE SET NULL;

-- Name: po_line_items po_line_items_po_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.po_line_items
    ADD CONSTRAINT po_line_items_po_id_fkey FOREIGN KEY (po_id) REFERENCES public.purchase_orders(id) ON DELETE CASCADE;

-- Name: press_pitches press_pitches_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.press_pitches
    ADD CONSTRAINT press_pitches_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.outreach_templates(id) ON DELETE SET NULL;

-- Name: production_runs production_runs_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.production_runs
    ADD CONSTRAINT production_runs_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id);

-- Name: promo_orders promo_orders_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.promo_orders
    ADD CONSTRAINT promo_orders_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.promo_items(id) ON DELETE CASCADE;

-- Name: promo_usage promo_usage_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.promo_usage
    ADD CONSTRAINT promo_usage_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE SET NULL;

-- Name: promo_usage promo_usage_item_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.promo_usage
    ADD CONSTRAINT promo_usage_item_id_fkey FOREIGN KEY (item_id) REFERENCES public.promo_items(id) ON DELETE CASCADE;

-- Name: purchase_orders purchase_orders_run_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.purchase_orders
    ADD CONSTRAINT purchase_orders_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.production_runs(id) ON DELETE SET NULL;

-- Name: raise_flags raise_flags_prospect_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_flags
    ADD CONSTRAINT raise_flags_prospect_id_fkey FOREIGN KEY (prospect_id) REFERENCES public.raise_prospects(id) ON DELETE CASCADE;

-- Name: raise_flags raise_flags_touch_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_flags
    ADD CONSTRAINT raise_flags_touch_id_fkey FOREIGN KEY (touch_id) REFERENCES public.raise_touches(id) ON DELETE SET NULL;

-- Name: raise_prospects raise_prospects_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_prospects
    ADD CONSTRAINT raise_prospects_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.financing_events(id) ON DELETE SET NULL;

-- Name: raise_touches raise_touches_deck_link_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_touches
    ADD CONSTRAINT raise_touches_deck_link_id_fkey FOREIGN KEY (deck_link_id) REFERENCES public.deck_links(id) ON DELETE SET NULL;

-- Name: raise_touches raise_touches_prospect_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_touches
    ADD CONSTRAINT raise_touches_prospect_id_fkey FOREIGN KEY (prospect_id) REFERENCES public.raise_prospects(id) ON DELETE CASCADE;

-- Name: raise_touches raise_touches_template_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_touches
    ADD CONSTRAINT raise_touches_template_id_fkey FOREIGN KEY (template_id) REFERENCES public.outreach_templates(id) ON DELETE SET NULL;

-- Name: raise_touches raise_touches_warm_path_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_touches
    ADD CONSTRAINT raise_touches_warm_path_id_fkey FOREIGN KEY (warm_path_id) REFERENCES public.raise_warm_paths(id) ON DELETE SET NULL;

-- Name: raise_warm_paths raise_warm_paths_prospect_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.raise_warm_paths
    ADD CONSTRAINT raise_warm_paths_prospect_id_fkey FOREIGN KEY (prospect_id) REFERENCES public.raise_prospects(id) ON DELETE CASCADE;

-- Name: receipts receipts_matched_transaction_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.receipts
    ADD CONSTRAINT receipts_matched_transaction_id_fkey FOREIGN KEY (matched_transaction_id) REFERENCES public.transactions(id) ON DELETE SET NULL;

-- Name: receipts receipts_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.receipts
    ADD CONSTRAINT receipts_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE SET NULL;

-- Name: resource_links resource_links_resource_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.resource_links
    ADD CONSTRAINT resource_links_resource_id_fkey FOREIGN KEY (resource_id) REFERENCES public.company_resources(id) ON DELETE CASCADE;

-- Name: resource_views resource_views_link_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.resource_views
    ADD CONSTRAINT resource_views_link_id_fkey FOREIGN KEY (link_id) REFERENCES public.resource_links(id) ON DELETE CASCADE;

-- Name: retail_partners retail_partners_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.retail_partners
    ADD CONSTRAINT retail_partners_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE SET NULL;

-- Name: shipment_items shipment_items_shipment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.shipment_items
    ADD CONSTRAINT shipment_items_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.shipments(id) ON DELETE CASCADE;

-- Name: shipments shipments_po_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.shipments
    ADD CONSTRAINT shipments_po_id_fkey FOREIGN KEY (po_id) REFERENCES public.purchase_orders(id) ON DELETE SET NULL;

-- Name: sku_cogs sku_cogs_sku_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sku_cogs
    ADD CONSTRAINT sku_cogs_sku_id_fkey FOREIGN KEY (sku_id) REFERENCES public.skus(id) ON DELETE CASCADE;

-- Name: sourcing_answers sourcing_answers_question_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sourcing_answers
    ADD CONSTRAINT sourcing_answers_question_id_fkey FOREIGN KEY (question_id) REFERENCES public.sourcing_questions(id) ON DELETE CASCADE;

-- Name: sourcing_questions sourcing_questions_event_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.sourcing_questions
    ADD CONSTRAINT sourcing_questions_event_id_fkey FOREIGN KEY (event_id) REFERENCES public.events(id) ON DELETE SET NULL;

-- Name: state_rule_log state_rule_log_state_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.state_rule_log
    ADD CONSTRAINT state_rule_log_state_fkey FOREIGN KEY (state) REFERENCES public.state_rules(state) ON DELETE CASCADE;

-- Name: task_work task_work_replaces_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.task_work
    ADD CONSTRAINT task_work_replaces_fkey FOREIGN KEY (replaces) REFERENCES public.task_work(id) ON DELETE SET NULL;

-- Name: tracking_finds tracking_finds_shipment_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.tracking_finds
    ADD CONSTRAINT tracking_finds_shipment_id_fkey FOREIGN KEY (shipment_id) REFERENCES public.shipments(id) ON DELETE SET NULL;

-- Name: trade_costs trade_costs_channel_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.trade_costs
    ADD CONSTRAINT trade_costs_channel_id_fkey FOREIGN KEY (channel_id) REFERENCES public.channels(id) ON DELETE SET NULL;

-- Name: trade_costs trade_costs_partner_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.trade_costs
    ADD CONSTRAINT trade_costs_partner_id_fkey FOREIGN KEY (partner_id) REFERENCES public.retail_partners(id) ON DELETE CASCADE;

-- Name: transactions transactions_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_receipt_id_fkey FOREIGN KEY (receipt_id) REFERENCES public.receipts(id) ON DELETE SET NULL;

-- Name: transactions transactions_suggested_receipt_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_suggested_receipt_id_fkey FOREIGN KEY (suggested_receipt_id) REFERENCES public.receipts(id) ON DELETE SET NULL;

-- Name: transactions transactions_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.transactions
    ADD CONSTRAINT transactions_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE SET NULL;

-- Name: vendor_communications vendor_communications_vendor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -

ALTER TABLE ONLY public.vendor_communications
    ADD CONSTRAINT vendor_communications_vendor_id_fkey FOREIGN KEY (vendor_id) REFERENCES public.vendors(id) ON DELETE SET NULL;

-- Name: events Authenticated users can delete events; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "Authenticated users can delete events" ON public.events FOR DELETE TO authenticated USING (true);

-- Name: events Authenticated users can insert events; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "Authenticated users can insert events" ON public.events FOR INSERT TO authenticated WITH CHECK (true);

-- Name: events Authenticated users can read events; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "Authenticated users can read events" ON public.events FOR SELECT TO authenticated USING (true);

-- Name: events Authenticated users can update events; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "Authenticated users can update events" ON public.events FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: account_line_interest; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.account_line_interest ENABLE ROW LEVEL SECURITY;

-- Name: relationship_log auth add relationship_log; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth add relationship_log" ON public.relationship_log FOR INSERT TO authenticated WITH CHECK (true);

-- Name: account_line_interest auth all account_line_interest; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all account_line_interest" ON public.account_line_interest TO authenticated USING (true) WITH CHECK (true);

-- Name: bom_items auth all bom_items; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all bom_items" ON public.bom_items TO authenticated USING (true) WITH CHECK (true);

-- Name: budget_actuals auth all budget_actuals; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all budget_actuals" ON public.budget_actuals TO authenticated USING (true) WITH CHECK (true);

-- Name: budget_manual auth all budget_manual; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all budget_manual" ON public.budget_manual TO authenticated USING (true) WITH CHECK (true);

-- Name: cash_anchors auth all cash_anchors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all cash_anchors" ON public.cash_anchors TO authenticated USING (true) WITH CHECK (true);

-- Name: cash_plan auth all cash_plan; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all cash_plan" ON public.cash_plan TO authenticated USING (true) WITH CHECK (true);

-- Name: cash_position auth all cash_position; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all cash_position" ON public.cash_position TO authenticated USING (true) WITH CHECK (true);

-- Name: cash_readings auth all cash_readings; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all cash_readings" ON public.cash_readings TO authenticated USING (true) WITH CHECK (true);

-- Name: channel_orders auth all channel_orders; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all channel_orders" ON public.channel_orders TO authenticated USING (true) WITH CHECK (true);

-- Name: channel_tests auth all channel_tests; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all channel_tests" ON public.channel_tests TO authenticated USING (true) WITH CHECK (true);

-- Name: channels auth all channels; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all channels" ON public.channels TO authenticated USING (true) WITH CHECK (true);

-- Name: cogs_tiers auth all cogs_tiers; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all cogs_tiers" ON public.cogs_tiers TO authenticated USING (true) WITH CHECK (true);

-- Name: company_profile auth all company_profile; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all company_profile" ON public.company_profile TO authenticated USING (true) WITH CHECK (true);

-- Name: company_resources auth all company_resources; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all company_resources" ON public.company_resources TO authenticated USING (true) WITH CHECK (true);

-- Name: content_experiments auth all content_experiments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all content_experiments" ON public.content_experiments TO authenticated USING (true) WITH CHECK (true);

-- Name: content_plan_sections auth all content_plan_sections; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all content_plan_sections" ON public.content_plan_sections TO authenticated USING (true) WITH CHECK (true);

-- Name: creators auth all creators; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all creators" ON public.creators TO authenticated USING (true) WITH CHECK (true);

-- Name: crm_accounts auth all crm_accounts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all crm_accounts" ON public.crm_accounts TO authenticated USING (true) WITH CHECK (true);

-- Name: crm_activities auth all crm_activities; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all crm_activities" ON public.crm_activities TO authenticated USING (true) WITH CHECK (true);

-- Name: deck_links auth all deck_links; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all deck_links" ON public.deck_links TO authenticated USING (true) WITH CHECK (true);

-- Name: deck_metrics auth all deck_metrics; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all deck_metrics" ON public.deck_metrics TO authenticated USING (true) WITH CHECK (true);

-- Name: deck_slide_order auth all deck_slide_order; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all deck_slide_order" ON public.deck_slide_order TO authenticated USING (true) WITH CHECK (true);

-- Name: deck_snapshots auth all deck_snapshots; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all deck_snapshots" ON public.deck_snapshots TO authenticated USING (true) WITH CHECK (true);

-- Name: finance_settings auth all finance_settings; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all finance_settings" ON public.finance_settings TO authenticated USING (true) WITH CHECK (true);

-- Name: financing_events auth all financing_events; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all financing_events" ON public.financing_events TO authenticated USING (true) WITH CHECK (true);

-- Name: formulation_specs auth all formulation_specs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all formulation_specs" ON public.formulation_specs TO authenticated USING (true) WITH CHECK (true);

-- Name: gifts auth all gifts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all gifts" ON public.gifts TO authenticated USING (true) WITH CHECK (true);

-- Name: growth_forecast auth all growth_forecast; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all growth_forecast" ON public.growth_forecast TO authenticated USING (true) WITH CHECK (true);

-- Name: inventory_ledger auth all inventory_ledger; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all inventory_ledger" ON public.inventory_ledger TO authenticated USING (true) WITH CHECK (true);

-- Name: keg_formats auth all keg_formats; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all keg_formats" ON public.keg_formats TO authenticated USING (true) WITH CHECK (true);

-- Name: map_places auth all map_places; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all map_places" ON public.map_places TO authenticated USING (true) WITH CHECK (true);

-- Name: merchant_rules auth all merchant_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all merchant_rules" ON public.merchant_rules TO authenticated USING (true) WITH CHECK (true);

-- Name: outreach_sends auth all outreach_sends; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all outreach_sends" ON public.outreach_sends TO authenticated USING (true) WITH CHECK (true);

-- Name: outreach_templates auth all outreach_templates; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all outreach_templates" ON public.outreach_templates TO authenticated USING (true) WITH CHECK (true);

-- Name: pack_formats auth all pack_formats; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all pack_formats" ON public.pack_formats TO authenticated USING (true) WITH CHECK (true);

-- Name: people auth all people; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all people" ON public.people TO authenticated USING (true) WITH CHECK (true);

-- Name: plan_flag_dismissals auth all plan_flag_dismissals; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all plan_flag_dismissals" ON public.plan_flag_dismissals TO authenticated USING (true) WITH CHECK (true);

-- Name: planned_runs auth all planned_runs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all planned_runs" ON public.planned_runs TO authenticated USING (true) WITH CHECK (true);

-- Name: po_line_items auth all po_line_items; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all po_line_items" ON public.po_line_items TO authenticated USING (true) WITH CHECK (true);

-- Name: production_runs auth all production_runs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all production_runs" ON public.production_runs TO authenticated USING (true) WITH CHECK (true);

-- Name: purchase_orders auth all purchase_orders; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all purchase_orders" ON public.purchase_orders TO authenticated USING (true) WITH CHECK (true);

-- Name: raise_connections auth all raise_connections; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all raise_connections" ON public.raise_connections TO authenticated USING (true) WITH CHECK (true);

-- Name: raise_flags auth all raise_flags; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all raise_flags" ON public.raise_flags TO authenticated USING (true) WITH CHECK (true);

-- Name: raise_prospects auth all raise_prospects; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all raise_prospects" ON public.raise_prospects TO authenticated USING (true) WITH CHECK (true);

-- Name: raise_touches auth all raise_touches; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all raise_touches" ON public.raise_touches TO authenticated USING (true) WITH CHECK (true);

-- Name: raise_warm_paths auth all raise_warm_paths; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all raise_warm_paths" ON public.raise_warm_paths TO authenticated USING (true) WITH CHECK (true);

-- Name: rate_cards auth all rate_cards; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all rate_cards" ON public.rate_cards TO authenticated USING (true) WITH CHECK (true);

-- Name: raw_inventory auth all raw_inventory; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all raw_inventory" ON public.raw_inventory TO authenticated USING (true) WITH CHECK (true);

-- Name: relationship_notes auth all relationship_notes; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all relationship_notes" ON public.relationship_notes TO authenticated USING (true) WITH CHECK (true);

-- Name: resource_links auth all resource_links; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all resource_links" ON public.resource_links TO authenticated USING (true) WITH CHECK (true);

-- Name: resource_views auth all resource_views; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all resource_views" ON public.resource_views TO authenticated USING (true) WITH CHECK (true);

-- Name: retail_partners auth all retail_partners; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all retail_partners" ON public.retail_partners TO authenticated USING (true) WITH CHECK (true);

-- Name: revenue_forecast auth all revenue_forecast; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all revenue_forecast" ON public.revenue_forecast TO authenticated USING (true) WITH CHECK (true);

-- Name: seeding_campaigns auth all seeding_campaigns; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all seeding_campaigns" ON public.seeding_campaigns TO authenticated USING (true) WITH CHECK (true);

-- Name: shipment_items auth all shipment_items; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all shipment_items" ON public.shipment_items TO authenticated USING (true) WITH CHECK (true);

-- Name: shipments auth all shipments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all shipments" ON public.shipments TO authenticated USING (true) WITH CHECK (true);

-- Name: sku_cogs auth all sku_cogs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all sku_cogs" ON public.sku_cogs TO authenticated USING (true) WITH CHECK (true);

-- Name: skus auth all skus; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all skus" ON public.skus TO authenticated USING (true) WITH CHECK (true);

-- Name: sourcing_answers auth all sourcing_answers; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all sourcing_answers" ON public.sourcing_answers TO authenticated USING (true) WITH CHECK (true);

-- Name: sourcing_questions auth all sourcing_questions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all sourcing_questions" ON public.sourcing_questions TO authenticated USING (true) WITH CHECK (true);

-- Name: state_rules auth all state_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all state_rules" ON public.state_rules TO authenticated USING (true) WITH CHECK (true);

-- Name: supply_order_marks auth all supply_order_marks; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all supply_order_marks" ON public.supply_order_marks TO authenticated USING (true) WITH CHECK (true);

-- Name: tracking_finds auth all tracking_finds; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all tracking_finds" ON public.tracking_finds TO authenticated USING (true) WITH CHECK (true);

-- Name: trade_costs auth all trade_costs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all trade_costs" ON public.trade_costs TO authenticated USING (true) WITH CHECK (true);

-- Name: trading_days auth all trading_days; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all trading_days" ON public.trading_days TO authenticated USING (true) WITH CHECK (true);

-- Name: trading_sessions auth all trading_sessions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all trading_sessions" ON public.trading_sessions TO authenticated USING (true) WITH CHECK (true);

-- Name: vendor_coa auth all vendor_coa; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all vendor_coa" ON public.vendor_coa TO authenticated USING (true) WITH CHECK (true);

-- Name: vendor_flags auth all vendor_flags; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all vendor_flags" ON public.vendor_flags TO authenticated USING (true) WITH CHECK (true);

-- Name: vendor_lead_times auth all vendor_lead_times; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all vendor_lead_times" ON public.vendor_lead_times TO authenticated USING (true) WITH CHECK (true);

-- Name: vendor_prices auth all vendor_prices; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth all vendor_prices" ON public.vendor_prices TO authenticated USING (true) WITH CHECK (true);

-- Name: content_jobs auth cancel content_jobs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth cancel content_jobs" ON public.content_jobs FOR UPDATE TO authenticated USING ((status = 'queued'::text)) WITH CHECK ((status = ANY (ARRAY['queued'::text, 'cancelled'::text])));

-- Name: receipts auth delete; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete" ON public.receipts FOR DELETE USING ((auth.uid() IS NOT NULL));

-- Name: transactions auth delete; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete" ON public.transactions FOR DELETE USING ((auth.uid() IS NOT NULL));

-- Name: brand_documents auth delete brand_documents; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete brand_documents" ON public.brand_documents FOR DELETE TO authenticated USING (true);

-- Name: brand_links auth delete brand_links; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete brand_links" ON public.brand_links FOR DELETE TO authenticated USING (true);

-- Name: card_attachments auth delete card_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete card_attachments" ON public.card_attachments FOR DELETE TO authenticated USING (true);

-- Name: card_registry auth delete card_registry; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete card_registry" ON public.card_registry FOR DELETE TO authenticated USING (true);

-- Name: category_rules auth delete category_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete category_rules" ON public.category_rules FOR DELETE TO authenticated USING (true);

-- Name: change_requests auth delete change_requests; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete change_requests" ON public.change_requests FOR DELETE TO authenticated USING (true);

-- Name: content_pieces auth delete content; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content" ON public.content_pieces FOR DELETE TO authenticated USING (true);

-- Name: content_attachments auth delete content_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_attachments" ON public.content_attachments FOR DELETE TO authenticated USING (true);

-- Name: content_cards auth delete content_cards; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_cards" ON public.content_cards FOR DELETE TO authenticated USING (true);

-- Name: content_comments auth delete content_comments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_comments" ON public.content_comments FOR DELETE TO authenticated USING (true);

-- Name: content_field_options auth delete content_field_options; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_field_options" ON public.content_field_options FOR DELETE TO authenticated USING (true);

-- Name: content_footage auth delete content_footage; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_footage" ON public.content_footage FOR DELETE TO authenticated USING (true);

-- Name: content_pieces auth delete content_pieces; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_pieces" ON public.content_pieces FOR DELETE TO authenticated USING (true);

-- Name: content_reactions auth delete content_reactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_reactions" ON public.content_reactions FOR DELETE TO authenticated USING (true);

-- Name: content_references auth delete content_references; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_references" ON public.content_references FOR DELETE TO authenticated USING (true);

-- Name: content_rules auth delete content_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_rules" ON public.content_rules FOR DELETE TO authenticated USING (true);

-- Name: content_versions auth delete content_versions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete content_versions" ON public.content_versions FOR DELETE TO authenticated USING (true);

-- Name: notifications auth delete notifications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete notifications" ON public.notifications FOR DELETE TO authenticated USING (true);

-- Name: receipts auth delete receipts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete receipts" ON public.receipts FOR DELETE TO authenticated USING (true);

-- Name: settings auth delete settings; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete settings" ON public.settings FOR DELETE TO authenticated USING (true);

-- Name: transactions auth delete transactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete transactions" ON public.transactions FOR DELETE TO authenticated USING (true);

-- Name: vendor_communications auth delete vendor_communications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete vendor_communications" ON public.vendor_communications FOR DELETE TO authenticated USING (true);

-- Name: vendors auth delete vendors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth delete vendors" ON public.vendors FOR DELETE TO authenticated USING (true);

-- Name: receipts auth insert; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert" ON public.receipts FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));

-- Name: transactions auth insert; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert" ON public.transactions FOR INSERT WITH CHECK ((auth.uid() IS NOT NULL));

-- Name: card_attachments auth insert card_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert card_attachments" ON public.card_attachments FOR INSERT TO authenticated WITH CHECK (true);

-- Name: change_requests auth insert change_requests; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert change_requests" ON public.change_requests FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_chat auth insert content_chat; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert content_chat" ON public.content_chat FOR INSERT TO authenticated WITH CHECK ((role = 'user'::text));

-- Name: content_jobs auth insert content_jobs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert content_jobs" ON public.content_jobs FOR INSERT TO authenticated WITH CHECK ((status = 'queued'::text));

-- Name: raise_audit auth insert raise_audit; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth insert raise_audit" ON public.raise_audit FOR INSERT TO authenticated WITH CHECK (true);

-- Name: press_pitches auth label press_pitches; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth label press_pitches" ON public.press_pitches FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: content_chat auth mark content_chat; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth mark content_chat" ON public.content_chat FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: receipts auth read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read" ON public.receipts FOR SELECT USING ((auth.uid() IS NOT NULL));

-- Name: transactions auth read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read" ON public.transactions FOR SELECT USING ((auth.uid() IS NOT NULL));

-- Name: vendors auth read; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read" ON public.vendors FOR SELECT USING ((auth.uid() IS NOT NULL));

-- Name: brand_documents auth read brand_documents; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read brand_documents" ON public.brand_documents FOR SELECT TO authenticated USING (true);

-- Name: brand_links auth read brand_links; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read brand_links" ON public.brand_links FOR SELECT TO authenticated USING (true);

-- Name: call_log auth read call_log; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read call_log" ON public.call_log FOR SELECT TO authenticated USING (true);

-- Name: card_attachments auth read card_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read card_attachments" ON public.card_attachments FOR SELECT TO authenticated USING (true);

-- Name: card_registry auth read card_registry; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read card_registry" ON public.card_registry FOR SELECT TO authenticated USING (true);

-- Name: category_rules auth read category_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read category_rules" ON public.category_rules FOR SELECT TO authenticated USING (true);

-- Name: change_requests auth read change_requests; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read change_requests" ON public.change_requests FOR SELECT TO authenticated USING (true);

-- Name: content_pieces auth read content; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content" ON public.content_pieces FOR SELECT TO authenticated USING (true);

-- Name: content_attachments auth read content_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_attachments" ON public.content_attachments FOR SELECT TO authenticated USING (true);

-- Name: content_cards auth read content_cards; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_cards" ON public.content_cards FOR SELECT TO authenticated USING (true);

-- Name: content_comments auth read content_comments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_comments" ON public.content_comments FOR SELECT TO authenticated USING (true);

-- Name: content_field_options auth read content_field_options; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_field_options" ON public.content_field_options FOR SELECT TO authenticated USING (true);

-- Name: content_footage auth read content_footage; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_footage" ON public.content_footage FOR SELECT TO authenticated USING (true);

-- Name: content_pieces auth read content_pieces; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_pieces" ON public.content_pieces FOR SELECT TO authenticated USING (true);

-- Name: content_plan_log auth read content_plan_log; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_plan_log" ON public.content_plan_log FOR SELECT TO authenticated USING (true);

-- Name: content_reactions auth read content_reactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_reactions" ON public.content_reactions FOR SELECT TO authenticated USING (true);

-- Name: content_references auth read content_references; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_references" ON public.content_references FOR SELECT TO authenticated USING (true);

-- Name: content_rules auth read content_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_rules" ON public.content_rules FOR SELECT TO authenticated USING (true);

-- Name: content_versions auth read content_versions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read content_versions" ON public.content_versions FOR SELECT TO authenticated USING (true);

-- Name: gift_log auth read gift_log; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read gift_log" ON public.gift_log FOR SELECT TO authenticated USING (true);

-- Name: notifications auth read notifications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read notifications" ON public.notifications FOR SELECT TO authenticated USING (true);

-- Name: outreach_jobs auth read outreach_jobs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read outreach_jobs" ON public.outreach_jobs FOR SELECT TO authenticated USING (true);

-- Name: press_pitches auth read press_pitches; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read press_pitches" ON public.press_pitches FOR SELECT TO authenticated USING (true);

-- Name: raise_audit auth read raise_audit; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read raise_audit" ON public.raise_audit FOR SELECT TO authenticated USING (true);

-- Name: raise_config auth read raise_config; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read raise_config" ON public.raise_config FOR SELECT TO authenticated USING (true);

-- Name: receipts auth read receipts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read receipts" ON public.receipts FOR SELECT TO authenticated USING (true);

-- Name: relationship_log auth read relationship_log; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read relationship_log" ON public.relationship_log FOR SELECT TO authenticated USING (true);

-- Name: scanned_emails auth read scanned_emails; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read scanned_emails" ON public.scanned_emails FOR SELECT TO authenticated USING (true);

-- Name: session_handoffs auth read session_handoffs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read session_handoffs" ON public.session_handoffs FOR SELECT TO authenticated USING (true);

-- Name: settings auth read settings; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read settings" ON public.settings FOR SELECT TO authenticated USING ((key !~* '(token|secret|password|credential)'::text));

-- Name: state_rule_log auth read state_rule_log; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read state_rule_log" ON public.state_rule_log FOR SELECT TO authenticated USING (true);

-- Name: transactions auth read transactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read transactions" ON public.transactions FOR SELECT TO authenticated USING (true);

-- Name: vendor_communications auth read vendor_communications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read vendor_communications" ON public.vendor_communications FOR SELECT TO authenticated USING (true);

-- Name: vendors auth read vendors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth read vendors" ON public.vendors FOR SELECT TO authenticated USING (true);

-- Name: content_chat auth select content_chat; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth select content_chat" ON public.content_chat FOR SELECT TO authenticated USING (true);

-- Name: content_jobs auth select content_jobs; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth select content_jobs" ON public.content_jobs FOR SELECT TO authenticated USING (true);

-- Name: receipts auth update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update" ON public.receipts FOR UPDATE USING ((auth.uid() IS NOT NULL));

-- Name: transactions auth update; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update" ON public.transactions FOR UPDATE USING ((auth.uid() IS NOT NULL));

-- Name: brand_documents auth update brand_documents; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update brand_documents" ON public.brand_documents FOR UPDATE TO authenticated USING (true);

-- Name: brand_links auth update brand_links; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update brand_links" ON public.brand_links FOR UPDATE TO authenticated USING (true);

-- Name: card_registry auth update card_registry; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update card_registry" ON public.card_registry FOR UPDATE TO authenticated USING (true);

-- Name: category_rules auth update category_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update category_rules" ON public.category_rules FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: change_requests auth update change_requests; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update change_requests" ON public.change_requests FOR UPDATE TO authenticated USING (true);

-- Name: content_pieces auth update content; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content" ON public.content_pieces FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: content_attachments auth update content_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_attachments" ON public.content_attachments FOR UPDATE TO authenticated USING (true);

-- Name: content_cards auth update content_cards; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_cards" ON public.content_cards FOR UPDATE TO authenticated USING (true);

-- Name: content_comments auth update content_comments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_comments" ON public.content_comments FOR UPDATE TO authenticated USING (true);

-- Name: content_field_options auth update content_field_options; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_field_options" ON public.content_field_options FOR UPDATE TO authenticated USING (true);

-- Name: content_footage auth update content_footage; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_footage" ON public.content_footage FOR UPDATE TO authenticated USING (true);

-- Name: content_pieces auth update content_pieces; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_pieces" ON public.content_pieces FOR UPDATE TO authenticated USING (true);

-- Name: content_reactions auth update content_reactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_reactions" ON public.content_reactions FOR UPDATE TO authenticated USING (true);

-- Name: content_references auth update content_references; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_references" ON public.content_references FOR UPDATE TO authenticated USING (true);

-- Name: content_rules auth update content_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_rules" ON public.content_rules FOR UPDATE TO authenticated USING (true);

-- Name: content_versions auth update content_versions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update content_versions" ON public.content_versions FOR UPDATE TO authenticated USING (true);

-- Name: notifications auth update notifications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update notifications" ON public.notifications FOR UPDATE TO authenticated USING (true);

-- Name: raise_config auth update raise_config; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update raise_config" ON public.raise_config FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: receipts auth update receipts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update receipts" ON public.receipts FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: settings auth update settings; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update settings" ON public.settings FOR UPDATE TO authenticated USING (true);

-- Name: transactions auth update transactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update transactions" ON public.transactions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: vendor_communications auth update vendor_communications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update vendor_communications" ON public.vendor_communications FOR UPDATE TO authenticated USING (true);

-- Name: vendors auth update vendors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth update vendors" ON public.vendors FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: vendors auth write; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write" ON public.vendors USING ((auth.uid() IS NOT NULL));

-- Name: brand_documents auth write brand_documents; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write brand_documents" ON public.brand_documents FOR INSERT TO authenticated WITH CHECK (true);

-- Name: brand_links auth write brand_links; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write brand_links" ON public.brand_links FOR INSERT TO authenticated WITH CHECK (true);

-- Name: card_registry auth write card_registry; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write card_registry" ON public.card_registry FOR INSERT TO authenticated WITH CHECK (true);

-- Name: category_rules auth write category_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write category_rules" ON public.category_rules FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_pieces auth write content; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content" ON public.content_pieces FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_attachments auth write content_attachments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_attachments" ON public.content_attachments FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_cards auth write content_cards; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_cards" ON public.content_cards FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_comments auth write content_comments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_comments" ON public.content_comments FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_field_options auth write content_field_options; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_field_options" ON public.content_field_options FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_footage auth write content_footage; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_footage" ON public.content_footage FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_pieces auth write content_pieces; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_pieces" ON public.content_pieces FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_reactions auth write content_reactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_reactions" ON public.content_reactions FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_references auth write content_references; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_references" ON public.content_references FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_rules auth write content_rules; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_rules" ON public.content_rules FOR INSERT TO authenticated WITH CHECK (true);

-- Name: content_versions auth write content_versions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write content_versions" ON public.content_versions FOR INSERT TO authenticated WITH CHECK (true);

-- Name: notifications auth write notifications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write notifications" ON public.notifications FOR INSERT TO authenticated WITH CHECK (true);

-- Name: receipts auth write receipts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write receipts" ON public.receipts FOR INSERT TO authenticated WITH CHECK (true);

-- Name: settings auth write settings; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write settings" ON public.settings FOR INSERT TO authenticated WITH CHECK (true);

-- Name: transactions auth write transactions; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write transactions" ON public.transactions FOR INSERT TO authenticated WITH CHECK (true);

-- Name: vendor_communications auth write vendor_communications; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write vendor_communications" ON public.vendor_communications FOR INSERT TO authenticated WITH CHECK (true);

-- Name: vendors auth write vendors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "auth write vendors" ON public.vendors FOR INSERT TO authenticated WITH CHECK (true);

-- Name: bank_credits; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.bank_credits ENABLE ROW LEVEL SECURITY;

-- Name: bom_items; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.bom_items ENABLE ROW LEVEL SECURITY;

-- Name: brand_documents; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.brand_documents ENABLE ROW LEVEL SECURITY;

-- Name: brand_links; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.brand_links ENABLE ROW LEVEL SECURITY;

-- Name: budget_actuals; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.budget_actuals ENABLE ROW LEVEL SECURITY;

-- Name: budget_manual; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.budget_manual ENABLE ROW LEVEL SECURITY;

-- Name: call_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.call_log ENABLE ROW LEVEL SECURITY;

-- Name: card_attachments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.card_attachments ENABLE ROW LEVEL SECURITY;

-- Name: card_registry; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.card_registry ENABLE ROW LEVEL SECURITY;

-- Name: cash_anchors; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.cash_anchors ENABLE ROW LEVEL SECURITY;

-- Name: cash_plan; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.cash_plan ENABLE ROW LEVEL SECURITY;

-- Name: cash_position; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.cash_position ENABLE ROW LEVEL SECURITY;

-- Name: cash_readings; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.cash_readings ENABLE ROW LEVEL SECURITY;

-- Name: category_rules; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.category_rules ENABLE ROW LEVEL SECURITY;

-- Name: change_requests; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.change_requests ENABLE ROW LEVEL SECURITY;

-- Name: channel_orders; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.channel_orders ENABLE ROW LEVEL SECURITY;

-- Name: channel_tests; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.channel_tests ENABLE ROW LEVEL SECURITY;

-- Name: channels; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.channels ENABLE ROW LEVEL SECURITY;

-- Name: client_errors; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.client_errors ENABLE ROW LEVEL SECURITY;

-- Name: cogs_tiers; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.cogs_tiers ENABLE ROW LEVEL SECURITY;

-- Name: company_profile; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.company_profile ENABLE ROW LEVEL SECURITY;

-- Name: company_resources; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.company_resources ENABLE ROW LEVEL SECURITY;

-- Name: competitor_facts; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.competitor_facts ENABLE ROW LEVEL SECURITY;

-- Name: competitor_reports; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.competitor_reports ENABLE ROW LEVEL SECURITY;

-- Name: competitors; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.competitors ENABLE ROW LEVEL SECURITY;

-- Name: content_attachments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_attachments ENABLE ROW LEVEL SECURITY;

-- Name: content_cards; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_cards ENABLE ROW LEVEL SECURITY;

-- Name: content_chat; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_chat ENABLE ROW LEVEL SECURITY;

-- Name: content_comments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_comments ENABLE ROW LEVEL SECURITY;

-- Name: content_experiments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_experiments ENABLE ROW LEVEL SECURITY;

-- Name: content_field_options; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_field_options ENABLE ROW LEVEL SECURITY;

-- Name: content_footage; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_footage ENABLE ROW LEVEL SECURITY;

-- Name: content_jobs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_jobs ENABLE ROW LEVEL SECURITY;

-- Name: content_pieces; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_pieces ENABLE ROW LEVEL SECURITY;

-- Name: content_plan_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_plan_log ENABLE ROW LEVEL SECURITY;

-- Name: content_plan_sections; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_plan_sections ENABLE ROW LEVEL SECURITY;

-- Name: content_reactions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_reactions ENABLE ROW LEVEL SECURITY;

-- Name: content_references; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_references ENABLE ROW LEVEL SECURITY;

-- Name: content_results; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_results ENABLE ROW LEVEL SECURITY;

-- Name: content_rules; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_rules ENABLE ROW LEVEL SECURITY;

-- Name: content_versions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.content_versions ENABLE ROW LEVEL SECURITY;

-- Name: copilot_jobs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.copilot_jobs ENABLE ROW LEVEL SECURITY;

-- Name: creators; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.creators ENABLE ROW LEVEL SECURITY;

-- Name: crm_accounts; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.crm_accounts ENABLE ROW LEVEL SECURITY;

-- Name: crm_activities; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;

-- Name: deck_links; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.deck_links ENABLE ROW LEVEL SECURITY;

-- Name: deck_metrics; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.deck_metrics ENABLE ROW LEVEL SECURITY;

-- Name: deck_slide_order; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.deck_slide_order ENABLE ROW LEVEL SECURITY;

-- Name: deck_snapshots; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.deck_snapshots ENABLE ROW LEVEL SECURITY;

-- Name: events; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;

-- Name: finance_settings; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.finance_settings ENABLE ROW LEVEL SECURITY;

-- Name: financing_events; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.financing_events ENABLE ROW LEVEL SECURITY;

-- Name: formulation_specs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.formulation_specs ENABLE ROW LEVEL SECURITY;

-- Name: gift_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.gift_log ENABLE ROW LEVEL SECURITY;

-- Name: gifts; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.gifts ENABLE ROW LEVEL SECURITY;

-- Name: growth_forecast; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.growth_forecast ENABLE ROW LEVEL SECURITY;

-- Name: import_batches; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.import_batches ENABLE ROW LEVEL SECURITY;

-- Name: import_batches import_batches auth all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "import_batches auth all" ON public.import_batches TO authenticated USING (true) WITH CHECK (true);

-- Name: inventory_ledger; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.inventory_ledger ENABLE ROW LEVEL SECURITY;

-- Name: keg_formats; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.keg_formats ENABLE ROW LEVEL SECURITY;

-- Name: klaviyo_daily; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.klaviyo_daily ENABLE ROW LEVEL SECURITY;

-- Name: ledger_adjustments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.ledger_adjustments ENABLE ROW LEVEL SECURITY;

-- Name: mail_threads; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.mail_threads ENABLE ROW LEVEL SECURITY;

-- Name: map_places; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.map_places ENABLE ROW LEVEL SECURITY;

-- Name: merchant_rules; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.merchant_rules ENABLE ROW LEVEL SECURITY;

-- Name: notifications; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Name: outreach_jobs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.outreach_jobs ENABLE ROW LEVEL SECURITY;

-- Name: outreach_sends; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.outreach_sends ENABLE ROW LEVEL SECURITY;

-- Name: outreach_templates; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.outreach_templates ENABLE ROW LEVEL SECURITY;

-- Name: pack_formats; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.pack_formats ENABLE ROW LEVEL SECURITY;

-- Name: people; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.people ENABLE ROW LEVEL SECURITY;

-- Name: plan_flag_dismissals; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.plan_flag_dismissals ENABLE ROW LEVEL SECURITY;

-- Name: planned_runs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.planned_runs ENABLE ROW LEVEL SECURITY;

-- Name: po_line_items; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.po_line_items ENABLE ROW LEVEL SECURITY;

-- Name: press_pitches; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.press_pitches ENABLE ROW LEVEL SECURITY;

-- Name: production_runs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.production_runs ENABLE ROW LEVEL SECURITY;

-- Name: promo_items; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.promo_items ENABLE ROW LEVEL SECURITY;

-- Name: promo_items promo_items auth all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "promo_items auth all" ON public.promo_items TO authenticated USING (true) WITH CHECK (true);

-- Name: promo_orders; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.promo_orders ENABLE ROW LEVEL SECURITY;

-- Name: promo_orders promo_orders auth all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "promo_orders auth all" ON public.promo_orders TO authenticated USING (true) WITH CHECK (true);

-- Name: promo_usage; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.promo_usage ENABLE ROW LEVEL SECURITY;

-- Name: promo_usage promo_usage auth all; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "promo_usage auth all" ON public.promo_usage TO authenticated USING (true) WITH CHECK (true);

-- Name: purchase_orders; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.purchase_orders ENABLE ROW LEVEL SECURITY;

-- Name: push_sent; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.push_sent ENABLE ROW LEVEL SECURITY;

-- Name: push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

-- Name: push_vapid; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.push_vapid ENABLE ROW LEVEL SECURITY;

-- Name: raise_audit; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_audit ENABLE ROW LEVEL SECURITY;

-- Name: raise_config; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_config ENABLE ROW LEVEL SECURITY;

-- Name: raise_connections; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_connections ENABLE ROW LEVEL SECURITY;

-- Name: raise_flags; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_flags ENABLE ROW LEVEL SECURITY;

-- Name: raise_prospects; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_prospects ENABLE ROW LEVEL SECURITY;

-- Name: raise_touches; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_touches ENABLE ROW LEVEL SECURITY;

-- Name: raise_warm_paths; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raise_warm_paths ENABLE ROW LEVEL SECURITY;

-- Name: rate_cards; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.rate_cards ENABLE ROW LEVEL SECURITY;

-- Name: raw_inventory; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.raw_inventory ENABLE ROW LEVEL SECURITY;

-- Name: receipts; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.receipts ENABLE ROW LEVEL SECURITY;

-- Name: relationship_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.relationship_log ENABLE ROW LEVEL SECURITY;

-- Name: relationship_notes; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.relationship_notes ENABLE ROW LEVEL SECURITY;

-- Name: resource_links; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.resource_links ENABLE ROW LEVEL SECURITY;

-- Name: resource_views; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.resource_views ENABLE ROW LEVEL SECURITY;

-- Name: retail_partners; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.retail_partners ENABLE ROW LEVEL SECURITY;

-- Name: revenue_forecast; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.revenue_forecast ENABLE ROW LEVEL SECURITY;

-- Name: scanned_emails; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.scanned_emails ENABLE ROW LEVEL SECURITY;

-- Name: seeding_campaigns; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.seeding_campaigns ENABLE ROW LEVEL SECURITY;

-- Name: self_heal_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.self_heal_log ENABLE ROW LEVEL SECURITY;

-- Name: session_handoffs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.session_handoffs ENABLE ROW LEVEL SECURITY;

-- Name: settings; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.settings ENABLE ROW LEVEL SECURITY;

-- Name: shipment_items; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.shipment_items ENABLE ROW LEVEL SECURITY;

-- Name: shipments; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.shipments ENABLE ROW LEVEL SECURITY;

-- Name: shopify_orders; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.shopify_orders ENABLE ROW LEVEL SECURITY;

-- Name: tenplus signed in; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed in" ON public.tenplus TO authenticated USING (true) WITH CHECK (true);

-- Name: bank_credits signed-in add bank_credits; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in add bank_credits" ON public.bank_credits FOR INSERT TO authenticated WITH CHECK (true);

-- Name: competitors signed-in add competitors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in add competitors" ON public.competitors FOR INSERT TO authenticated WITH CHECK (true);

-- Name: ledger_adjustments signed-in add ledger_adjustments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in add ledger_adjustments" ON public.ledger_adjustments FOR INSERT TO authenticated WITH CHECK (true);

-- Name: task_work signed-in add task_work; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in add task_work" ON public.task_work FOR INSERT TO authenticated WITH CHECK (true);

-- Name: bank_credits signed-in change bank_credits; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in change bank_credits" ON public.bank_credits FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: ledger_adjustments signed-in change ledger_adjustments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in change ledger_adjustments" ON public.ledger_adjustments FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: task_work signed-in change task_work; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in change task_work" ON public.task_work FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: task_work signed-in delete task_work; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in delete task_work" ON public.task_work FOR DELETE TO authenticated USING (true);

-- Name: bank_credits signed-in read bank_credits; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read bank_credits" ON public.bank_credits FOR SELECT TO authenticated USING (true);

-- Name: competitor_facts signed-in read competitor_facts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read competitor_facts" ON public.competitor_facts FOR SELECT TO authenticated USING (true);

-- Name: competitor_reports signed-in read competitor_reports; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read competitor_reports" ON public.competitor_reports FOR SELECT TO authenticated USING (true);

-- Name: competitors signed-in read competitors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read competitors" ON public.competitors FOR SELECT TO authenticated USING (true);

-- Name: content_results signed-in read content_results; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read content_results" ON public.content_results FOR SELECT TO authenticated USING (true);

-- Name: klaviyo_daily signed-in read klaviyo_daily; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read klaviyo_daily" ON public.klaviyo_daily FOR SELECT TO authenticated USING (true);

-- Name: ledger_adjustments signed-in read ledger_adjustments; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read ledger_adjustments" ON public.ledger_adjustments FOR SELECT TO authenticated USING (true);

-- Name: shopify_orders signed-in read shopify_orders; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read shopify_orders" ON public.shopify_orders FOR SELECT TO authenticated USING (true);

-- Name: social_daily signed-in read social_daily; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read social_daily" ON public.social_daily FOR SELECT TO authenticated USING (true);

-- Name: store_sessions_daily signed-in read store_sessions_daily; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read store_sessions_daily" ON public.store_sessions_daily FOR SELECT TO authenticated USING (true);

-- Name: store_traffic_daily signed-in read store_traffic_daily; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read store_traffic_daily" ON public.store_traffic_daily FOR SELECT TO authenticated USING (true);

-- Name: task_work signed-in read task_work; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in read task_work" ON public.task_work FOR SELECT TO authenticated USING (true);

-- Name: bank_credits signed-in remove bank_credits; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in remove bank_credits" ON public.bank_credits FOR DELETE TO authenticated USING (true);

-- Name: competitor_facts signed-in update competitor_facts; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in update competitor_facts" ON public.competitor_facts FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: competitors signed-in update competitors; Type: POLICY; Schema: public; Owner: -

CREATE POLICY "signed-in update competitors" ON public.competitors FOR UPDATE TO authenticated USING (true) WITH CHECK (true);

-- Name: sku_cogs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.sku_cogs ENABLE ROW LEVEL SECURITY;

-- Name: skus; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.skus ENABLE ROW LEVEL SECURITY;

-- Name: social_daily; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.social_daily ENABLE ROW LEVEL SECURITY;

-- Name: sourcing_answers; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.sourcing_answers ENABLE ROW LEVEL SECURITY;

-- Name: sourcing_questions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.sourcing_questions ENABLE ROW LEVEL SECURITY;

-- Name: state_rule_log; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.state_rule_log ENABLE ROW LEVEL SECURITY;

-- Name: state_rules; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.state_rules ENABLE ROW LEVEL SECURITY;

-- Name: store_sessions_daily; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.store_sessions_daily ENABLE ROW LEVEL SECURITY;

-- Name: store_traffic_daily; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.store_traffic_daily ENABLE ROW LEVEL SECURITY;

-- Name: supply_order_marks; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.supply_order_marks ENABLE ROW LEVEL SECURITY;

-- Name: task_work; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.task_work ENABLE ROW LEVEL SECURITY;

-- Name: tenplus; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.tenplus ENABLE ROW LEVEL SECURITY;

-- Name: tenplus_history; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.tenplus_history ENABLE ROW LEVEL SECURITY;

-- Name: tracking_finds; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.tracking_finds ENABLE ROW LEVEL SECURITY;

-- Name: trade_costs; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.trade_costs ENABLE ROW LEVEL SECURITY;

-- Name: trading_days; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.trading_days ENABLE ROW LEVEL SECURITY;

-- Name: trading_sessions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.trading_sessions ENABLE ROW LEVEL SECURITY;

-- Name: transactions; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.transactions ENABLE ROW LEVEL SECURITY;

-- Name: vendor_coa; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.vendor_coa ENABLE ROW LEVEL SECURITY;

-- Name: vendor_communications; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.vendor_communications ENABLE ROW LEVEL SECURITY;

-- Name: vendor_flags; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.vendor_flags ENABLE ROW LEVEL SECURITY;

-- Name: vendor_lead_times; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.vendor_lead_times ENABLE ROW LEVEL SECURITY;

-- Name: vendor_prices; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.vendor_prices ENABLE ROW LEVEL SECURITY;

-- Name: vendors; Type: ROW SECURITY; Schema: public; Owner: -

ALTER TABLE public.vendors ENABLE ROW LEVEL SECURITY;

-- Name: FUNCTION exec_sql(query text); Type: ACL; Schema: public; Owner: -

REVOKE ALL ON FUNCTION public.exec_sql(query text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.exec_sql(query text) TO service_role;

-- Name: FUNCTION receive_shipment(p_id uuid, p_on date); Type: ACL; Schema: public; Owner: -

GRANT ALL ON FUNCTION public.receive_shipment(p_id uuid, p_on date) TO authenticated;
GRANT ALL ON FUNCTION public.receive_shipment(p_id uuid, p_on date) TO service_role;

-- Name: FUNCTION relationship_close_threads(p_kind text, p_id text, p_why text); Type: ACL; Schema: public; Owner: -

REVOKE ALL ON FUNCTION public.relationship_close_threads(p_kind text, p_id text, p_why text) FROM PUBLIC;

-- Name: FUNCTION resource_open(p_token text, p_device text, p_place text); Type: ACL; Schema: public; Owner: -

REVOKE ALL ON FUNCTION public.resource_open(p_token text, p_device text, p_place text) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resource_open(p_token text, p_device text, p_place text) TO service_role;

-- Name: FUNCTION resource_ping(p_token text, p_view uuid, p_seconds integer); Type: ACL; Schema: public; Owner: -

REVOKE ALL ON FUNCTION public.resource_ping(p_token text, p_view uuid, p_seconds integer) FROM PUBLIC;
GRANT ALL ON FUNCTION public.resource_ping(p_token text, p_view uuid, p_seconds integer) TO service_role;

-- Name: FUNCTION unreceive_shipment(p_id uuid); Type: ACL; Schema: public; Owner: -

GRANT ALL ON FUNCTION public.unreceive_shipment(p_id uuid) TO authenticated;
GRANT ALL ON FUNCTION public.unreceive_shipment(p_id uuid) TO service_role;

-- Name: TABLE budget_actuals; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.budget_actuals TO authenticated;
GRANT ALL ON TABLE public.budget_actuals TO service_role;

-- Name: TABLE budget_manual; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.budget_manual TO authenticated;
GRANT ALL ON TABLE public.budget_manual TO service_role;

-- Name: TABLE call_log; Type: ACL; Schema: public; Owner: -

GRANT SELECT ON TABLE public.call_log TO authenticated;
GRANT ALL ON TABLE public.call_log TO service_role;

-- Name: SEQUENCE call_log_id_seq; Type: ACL; Schema: public; Owner: -

GRANT SELECT,USAGE ON SEQUENCE public.call_log_id_seq TO service_role;

-- Name: TABLE cash_anchors; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.cash_anchors TO authenticated;
GRANT ALL ON TABLE public.cash_anchors TO service_role;

-- Name: TABLE cash_readings; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.cash_readings TO authenticated;
GRANT ALL ON TABLE public.cash_readings TO service_role;

-- Name: TABLE channel_orders; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.channel_orders TO authenticated;
GRANT ALL ON TABLE public.channel_orders TO service_role;

-- Name: TABLE channels; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.channels TO authenticated;
GRANT ALL ON TABLE public.channels TO service_role;

-- Name: TABLE company_profile; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.company_profile TO authenticated;
GRANT ALL ON TABLE public.company_profile TO service_role;

-- Name: COLUMN competitor_facts.dismissed_at; Type: ACL; Schema: public; Owner: -

GRANT UPDATE(dismissed_at) ON TABLE public.competitor_facts TO authenticated;

-- Name: COLUMN competitors.active; Type: ACL; Schema: public; Owner: -

GRANT UPDATE(active) ON TABLE public.competitors TO authenticated;

-- Name: COLUMN content_chat.used; Type: ACL; Schema: public; Owner: -

GRANT UPDATE(used) ON TABLE public.content_chat TO authenticated;

-- Name: TABLE finance_settings; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.finance_settings TO authenticated;
GRANT ALL ON TABLE public.finance_settings TO service_role;

-- Name: TABLE financing_events; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.financing_events TO authenticated;
GRANT ALL ON TABLE public.financing_events TO service_role;

-- Name: TABLE inventory_ledger; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.inventory_ledger TO authenticated;
GRANT ALL ON TABLE public.inventory_ledger TO service_role;

-- Name: TABLE mail_threads; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.mail_threads TO service_role;

-- Name: TABLE map_places; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.map_places TO authenticated;
GRANT ALL ON TABLE public.map_places TO service_role;

-- Name: TABLE outreach_jobs; Type: ACL; Schema: public; Owner: -

GRANT SELECT ON TABLE public.outreach_jobs TO authenticated;
GRANT ALL ON TABLE public.outreach_jobs TO service_role;

-- Name: TABLE outreach_sends; Type: ACL; Schema: public; Owner: -

GRANT SELECT,UPDATE ON TABLE public.outreach_sends TO authenticated;
GRANT ALL ON TABLE public.outreach_sends TO service_role;

-- Name: TABLE outreach_templates; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.outreach_templates TO authenticated;
GRANT ALL ON TABLE public.outreach_templates TO service_role;

-- Name: TABLE planned_runs; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.planned_runs TO authenticated;
GRANT ALL ON TABLE public.planned_runs TO service_role;

-- Name: TABLE po_line_items; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.po_line_items TO authenticated;
GRANT ALL ON TABLE public.po_line_items TO service_role;

-- Name: SEQUENCE po_number_seq; Type: ACL; Schema: public; Owner: -

GRANT USAGE ON SEQUENCE public.po_number_seq TO authenticated;
GRANT USAGE ON SEQUENCE public.po_number_seq TO service_role;

-- Name: TABLE press_pitches; Type: ACL; Schema: public; Owner: -

GRANT SELECT ON TABLE public.press_pitches TO authenticated;
GRANT ALL ON TABLE public.press_pitches TO service_role;

-- Name: COLUMN press_pitches.outcome; Type: ACL; Schema: public; Owner: -

GRANT UPDATE(outcome) ON TABLE public.press_pitches TO authenticated;

-- Name: COLUMN press_pitches.outcome_by; Type: ACL; Schema: public; Owner: -

GRANT UPDATE(outcome_by) ON TABLE public.press_pitches TO authenticated;

-- Name: COLUMN press_pitches.outcome_at; Type: ACL; Schema: public; Owner: -

GRANT UPDATE(outcome_at) ON TABLE public.press_pitches TO authenticated;

-- Name: TABLE production_runs; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.production_runs TO authenticated;
GRANT ALL ON TABLE public.production_runs TO service_role;

-- Name: TABLE purchase_orders; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.purchase_orders TO authenticated;
GRANT ALL ON TABLE public.purchase_orders TO service_role;

-- Name: TABLE raise_audit; Type: ACL; Schema: public; Owner: -

GRANT SELECT,INSERT ON TABLE public.raise_audit TO authenticated;
GRANT SELECT,INSERT ON TABLE public.raise_audit TO service_role;

-- Name: SEQUENCE raise_audit_id_seq; Type: ACL; Schema: public; Owner: -

GRANT USAGE ON SEQUENCE public.raise_audit_id_seq TO authenticated;
GRANT USAGE ON SEQUENCE public.raise_audit_id_seq TO service_role;

-- Name: TABLE raise_config; Type: ACL; Schema: public; Owner: -

GRANT SELECT,UPDATE ON TABLE public.raise_config TO authenticated;
GRANT ALL ON TABLE public.raise_config TO service_role;

-- Name: TABLE raise_connections; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.raise_connections TO authenticated;
GRANT ALL ON TABLE public.raise_connections TO service_role;

-- Name: TABLE raise_flags; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.raise_flags TO authenticated;
GRANT ALL ON TABLE public.raise_flags TO service_role;

-- Name: TABLE raise_prospects; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.raise_prospects TO authenticated;
GRANT ALL ON TABLE public.raise_prospects TO service_role;

-- Name: TABLE raise_touches; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.raise_touches TO authenticated;
GRANT ALL ON TABLE public.raise_touches TO service_role;

-- Name: TABLE raise_warm_paths; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.raise_warm_paths TO authenticated;
GRANT ALL ON TABLE public.raise_warm_paths TO service_role;

-- Name: TABLE raw_inventory; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.raw_inventory TO authenticated;
GRANT ALL ON TABLE public.raw_inventory TO service_role;

-- Name: TABLE relationship_log; Type: ACL; Schema: public; Owner: -

GRANT SELECT,INSERT ON TABLE public.relationship_log TO authenticated;
GRANT ALL ON TABLE public.relationship_log TO service_role;

-- Name: TABLE relationship_notes; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.relationship_notes TO authenticated;
GRANT ALL ON TABLE public.relationship_notes TO service_role;

-- Name: TABLE retail_partners; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.retail_partners TO authenticated;
GRANT ALL ON TABLE public.retail_partners TO service_role;

-- Name: TABLE revenue_forecast; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.revenue_forecast TO authenticated;
GRANT ALL ON TABLE public.revenue_forecast TO service_role;

-- Name: TABLE session_handoffs; Type: ACL; Schema: public; Owner: -

GRANT SELECT ON TABLE public.session_handoffs TO authenticated;
GRANT ALL ON TABLE public.session_handoffs TO service_role;

-- Name: SEQUENCE session_handoffs_id_seq; Type: ACL; Schema: public; Owner: -

GRANT SELECT,USAGE ON SEQUENCE public.session_handoffs_id_seq TO service_role;

-- Name: TABLE shipment_items; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.shipment_items TO authenticated;
GRANT ALL ON TABLE public.shipment_items TO service_role;

-- Name: TABLE shipments; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.shipments TO authenticated;
GRANT ALL ON TABLE public.shipments TO service_role;

-- Name: TABLE shopify_order_facts; Type: ACL; Schema: public; Owner: -

GRANT SELECT ON TABLE public.shopify_order_facts TO authenticated;

-- Name: TABLE supply_order_marks; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.supply_order_marks TO authenticated;
GRANT ALL ON TABLE public.supply_order_marks TO service_role;

-- Name: TABLE tracking_finds; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.tracking_finds TO authenticated;
GRANT ALL ON TABLE public.tracking_finds TO service_role;

-- Name: TABLE trade_costs; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.trade_costs TO authenticated;
GRANT ALL ON TABLE public.trade_costs TO service_role;

-- Name: TABLE trading_days; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.trading_days TO authenticated;
GRANT ALL ON TABLE public.trading_days TO service_role;

-- Name: TABLE trading_sessions; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.trading_sessions TO authenticated;
GRANT ALL ON TABLE public.trading_sessions TO service_role;

-- Name: TABLE vendor_communications; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.vendor_communications TO authenticated;
GRANT ALL ON TABLE public.vendor_communications TO anon;

-- Name: SEQUENCE vendor_communications_id_seq; Type: ACL; Schema: public; Owner: -

GRANT SELECT,USAGE ON SEQUENCE public.vendor_communications_id_seq TO authenticated;
GRANT SELECT,USAGE ON SEQUENCE public.vendor_communications_id_seq TO anon;

-- Name: TABLE vendor_flags; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.vendor_flags TO authenticated;
GRANT ALL ON TABLE public.vendor_flags TO service_role;

-- Name: TABLE vendor_lead_times; Type: ACL; Schema: public; Owner: -

GRANT ALL ON TABLE public.vendor_lead_times TO authenticated;
GRANT ALL ON TABLE public.vendor_lead_times TO service_role;

-- PostgreSQL database dump complete


-- ===== Storage buckets =====
insert into storage.buckets (id, name, public) values ('brand-docs', 'brand-docs', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('content-assets', 'content-assets', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('content-media', 'content-media', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('receipts', 'receipts', true) on conflict (id) do nothing;
insert into storage.buckets (id, name, public) values ('vendor-docs', 'vendor-docs', false) on conflict (id) do nothing;

-- ===== Storage policies =====
drop policy if exists "auth storage delete" on storage.objects;
create policy "auth storage delete" on storage.objects as PERMISSIVE for delete to public using (((bucket_id = 'receipts'::text) AND (auth.uid() IS NOT NULL)));
drop policy if exists "auth storage read" on storage.objects;
create policy "auth storage read" on storage.objects as PERMISSIVE for select to public using (((bucket_id = 'receipts'::text) AND (auth.uid() IS NOT NULL)));
drop policy if exists "auth storage write" on storage.objects;
create policy "auth storage write" on storage.objects as PERMISSIVE for insert to public with check (((bucket_id = 'receipts'::text) AND (auth.uid() IS NOT NULL)));
drop policy if exists "brand-docs delete" on storage.objects;
create policy "brand-docs delete" on storage.objects as PERMISSIVE for delete to authenticated using ((bucket_id = 'brand-docs'::text));
drop policy if exists "brand-docs read" on storage.objects;
create policy "brand-docs read" on storage.objects as PERMISSIVE for select to authenticated using ((bucket_id = 'brand-docs'::text));
drop policy if exists "brand-docs update" on storage.objects;
create policy "brand-docs update" on storage.objects as PERMISSIVE for update to authenticated using ((bucket_id = 'brand-docs'::text));
drop policy if exists "brand-docs write" on storage.objects;
create policy "brand-docs write" on storage.objects as PERMISSIVE for insert to authenticated with check ((bucket_id = 'brand-docs'::text));
drop policy if exists "content-assets delete" on storage.objects;
create policy "content-assets delete" on storage.objects as PERMISSIVE for delete to authenticated using ((bucket_id = 'content-assets'::text));
drop policy if exists "content-assets read" on storage.objects;
create policy "content-assets read" on storage.objects as PERMISSIVE for select to authenticated using ((bucket_id = 'content-assets'::text));
drop policy if exists "content-assets update" on storage.objects;
create policy "content-assets update" on storage.objects as PERMISSIVE for update to authenticated using ((bucket_id = 'content-assets'::text));
drop policy if exists "content-assets write" on storage.objects;
create policy "content-assets write" on storage.objects as PERMISSIVE for insert to authenticated with check ((bucket_id = 'content-assets'::text));
drop policy if exists "receipts bucket delete" on storage.objects;
create policy "receipts bucket delete" on storage.objects as PERMISSIVE for delete to authenticated using ((bucket_id = 'receipts'::text));
drop policy if exists "receipts bucket read" on storage.objects;
create policy "receipts bucket read" on storage.objects as PERMISSIVE for select to authenticated using ((bucket_id = 'receipts'::text));
drop policy if exists "receipts bucket update" on storage.objects;
create policy "receipts bucket update" on storage.objects as PERMISSIVE for update to authenticated using ((bucket_id = 'receipts'::text));
drop policy if exists "receipts bucket write" on storage.objects;
create policy "receipts bucket write" on storage.objects as PERMISSIVE for insert to authenticated with check ((bucket_id = 'receipts'::text));
drop policy if exists "vendor-docs delete" on storage.objects;
create policy "vendor-docs delete" on storage.objects as PERMISSIVE for delete to authenticated using ((bucket_id = 'vendor-docs'::text));
drop policy if exists "vendor-docs read" on storage.objects;
create policy "vendor-docs read" on storage.objects as PERMISSIVE for select to authenticated using ((bucket_id = 'vendor-docs'::text));
drop policy if exists "vendor-docs update" on storage.objects;
create policy "vendor-docs update" on storage.objects as PERMISSIVE for update to authenticated using ((bucket_id = 'vendor-docs'::text)) with check ((bucket_id = 'vendor-docs'::text));
drop policy if exists "vendor-docs write" on storage.objects;
create policy "vendor-docs write" on storage.objects as PERMISSIVE for insert to authenticated with check ((bucket_id = 'vendor-docs'::text));

-- ===== Realtime =====
alter publication supabase_realtime add table public.account_line_interest;
alter publication supabase_realtime add table public.company_resources;
alter publication supabase_realtime add table public.content_cards;
alter publication supabase_realtime add table public.content_chat;
alter publication supabase_realtime add table public.content_field_options;
alter publication supabase_realtime add table public.content_jobs;
alter publication supabase_realtime add table public.content_versions;
alter publication supabase_realtime add table public.creators;
alter publication supabase_realtime add table public.events;
alter publication supabase_realtime add table public.finance_settings;
alter publication supabase_realtime add table public.gifts;
alter publication supabase_realtime add table public.import_batches;
alter publication supabase_realtime add table public.outreach_sends;
alter publication supabase_realtime add table public.outreach_templates;
alter publication supabase_realtime add table public.press_pitches;
alter publication supabase_realtime add table public.purchase_orders;
alter publication supabase_realtime add table public.receipts;
alter publication supabase_realtime add table public.resource_views;
alter publication supabase_realtime add table public.sourcing_answers;
alter publication supabase_realtime add table public.sourcing_questions;
alter publication supabase_realtime add table public.supply_order_marks;
alter publication supabase_realtime add table public.task_work;
alter publication supabase_realtime add table public.tenplus;
alter publication supabase_realtime add table public.transactions;

-- Access for the app's signed-in role and the server functions. Row-level
-- security above decides what each can see; these grants only let them ask.
-- (The SQL editor usually grants these by default; this makes sure, whoever runs it.)
do $grants$
declare r record;
begin
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and c.relname = lower(c.relname) and c.relname <> '_prisma_migrations'
  loop
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', r.relname);
  end loop;
  for r in select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'public' and c.relkind = 'S' and c.relname = lower(c.relname)
  loop
    execute format('grant usage, select on sequence public.%I to authenticated, service_role', r.relname);
  end loop;
end $grants$;
grant usage on schema public to anon, authenticated, service_role;
grant execute on all functions in schema public to authenticated, service_role;

-- ── Team & access (also supabase/team-access.sql) ─────────────────────────────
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

-- ── Features brought over 2026-12-10 (also supabase/2026-12-10-upstream-features.sql) ──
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
