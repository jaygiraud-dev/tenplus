-- Proves the gifts table's database rules (migration 20261127090000_gifts.sql):
-- the status log, the guards (address before Ready to order, ship date before
-- Shipped, delivery date before Delivered, a why to drop an ordered gift),
-- the email scramble matches the order sync's, pack cost defaults, an ordered
-- gift can't be deleted, a never-ordered delete is logged, and a gift
-- campaign's costs roll up from its gifts while a creator wave is untouched.
--
--   node scripts/run-sql.mjs --file scripts/test-gifts-guards.sql
--
-- ENDS BY RAISING: the whole transaction rolls back, nothing is kept. Every
-- line should read "ok".
do $test$
declare report text := ''; gid uuid; cid uuid; wid uuid; h jsonb; n int; g record; c record; w0 record; w1 record;
begin
  perform set_config('tenplus.change_by', 'guard-test', true);
  insert into public.seeding_campaigns (name, campaign_date, audience_type, status, budget_mode, cost_product, cost_shipping)
  values ('Guard gift campaign', '2026-12-12', 'gift', 'confirmed', 'actual', 999, 999) returning id into cid;
  select * into c from public.seeding_campaigns where id = cid;
  report := report || E'\n' || (case when c.cost_product = 0 and c.cost_shipping = 0 then 'ok  ' else 'FAIL' end) || ' a gift campaign''s costs can''t be typed (' || c.cost_product || ')';

  select id into wid from public.seeding_campaigns where coalesce(audience_type, '') <> 'gift' order by campaign_date limit 1;
  select * into w0 from public.seeding_campaigns where id = wid;

  insert into public.gifts (name, email, pack, campaign_id) values ('Guard Test', '  Guard@Example.COM ', '4-pack', cid) returning id into gid;
  select * into g from public.gifts where id = gid;
  report := report || E'\n' || (case when g.email = 'guard@example.com' and g.email_hash = left(encode(sha256('guard@example.com'::bytea), 'hex'), 32) then 'ok  ' else 'FAIL' end) || ' the email is tidied and scrambled like the order sync (' || coalesce(g.email_hash, '—') || ')';
  report := report || E'\n' || (case when g.cost_product = 8 and g.cost_shipping > 0 then 'ok  ' else 'FAIL' end) || ' a 4-pack costs 4 cans at $2 + its postage (' || g.cost_product || ' + ' || g.cost_shipping || ')';
  report := report || E'\n' || (case when jsonb_array_length(g.status_history) = 1 and g.status_history->0->>'to' = 'idea' and g.status_history->0->>'by' = 'guard-test' then 'ok  ' else 'FAIL' end) || ' a new gift starts its log';

  select * into c from public.seeding_campaigns where id = cid;
  report := report || E'\n' || (case when c.cost_product = 0 then 'ok  ' else 'FAIL' end) || ' an Idea costs the campaign nothing';

  begin
    update public.gifts set status = 'ready_to_order' where id = gid;
    report := report || E'\nFAIL Ready to order needs an address';
  exception when raise_exception then report := report || E'\nok   Ready to order needs an address';
  end;

  update public.gifts set status = 'ready_to_order', status_why = 'Address in', address1 = '1 Main St', city = 'Tampa', state = 'FL', zip = '33602' where id = gid;
  select * into g from public.gifts where id = gid;
  report := report || E'\n' || (case when jsonb_array_length(g.status_history) = 2 and g.status_history->1->>'from' = 'idea' and g.status_history->1->>'why' = 'Address in' then 'ok  ' else 'FAIL' end) || ' a move is logged with from, to, why and who';
  select * into c from public.seeding_campaigns where id = cid;
  report := report || E'\n' || (case when c.cost_product = 8 and c.seed_creators = 1 then 'ok  ' else 'FAIL' end) || ' past Idea, the gift''s cost rolls up to the campaign (' || c.cost_product || ')';

  update public.gifts set status_history = '[]'::jsonb, notes = 'x' where id = gid;
  select status_history into h from public.gifts where id = gid;
  report := report || E'\n' || (case when jsonb_array_length(h) = 2 then 'ok  ' else 'FAIL' end) || ' the log can''t be rewritten by hand';

  begin
    update public.gifts set status = 'shipped' where id = gid;
    report := report || E'\nFAIL Shipped needs a ship date';
  exception when raise_exception then report := report || E'\nok   Shipped needs a ship date';
  end;
  begin
    update public.gifts set status = 'delivered', ship_date = '2026-12-12' where id = gid;
    report := report || E'\nFAIL Delivered needs a delivery date';
  exception when raise_exception then report := report || E'\nok   Delivered needs a delivery date';
  end;

  update public.gifts set status = 'order_created', shopify_order_name = '1042' where id = gid;
  select shopify_order_name into g from public.gifts where id = gid;
  report := report || E'\n' || (case when g.shopify_order_name = '#1042' then 'ok  ' else 'FAIL' end) || ' an order number gets its #';

  begin
    delete from public.gifts where id = gid;
    report := report || E'\nFAIL an ordered gift can''t be deleted';
  exception when raise_exception then report := report || E'\nok   an ordered gift can''t be deleted';
  end;
  begin
    update public.gifts set status = 'idea' where id = gid;
    report := report || E'\nFAIL an ordered gift needs a why to go back to Idea';
  exception when raise_exception then report := report || E'\nok   an ordered gift needs a why to go back to Idea';
  end;

  update public.gifts set pack = '8-pack' where id = gid;
  select * into g from public.gifts where id = gid;
  select * into c from public.seeding_campaigns where id = cid;
  report := report || E'\n' || (case when g.cost_product = 16 and c.cost_product = 16 then 'ok  ' else 'FAIL' end) || ' a pack change re-costs the gift and the campaign';

  begin
    update public.gifts set status = 'teleported' where id = gid;
    report := report || E'\nFAIL an unknown status is refused';
  exception when check_violation then report := report || E'\nok   an unknown status is refused';
  end;

  insert into public.gifts (name, campaign_id) values ('Guard Two', cid) returning id into gid;
  delete from public.gifts where id = gid;
  select count(*) into n from public.gift_log where gift_id = gid and action = 'delete';
  report := report || E'\n' || (case when n = 1 then 'ok  ' else 'FAIL' end) || ' a never-ordered delete is logged';

  select * into w1 from public.seeding_campaigns where id = wid;
  report := report || E'\n' || (case when w1.cost_product is not distinct from w0.cost_product and w1.cost_shipping is not distinct from w0.cost_shipping and w1.seed_creators is not distinct from w0.seed_creators then 'ok  ' else 'FAIL' end) || ' the creator waves are untouched';

  raise exception 'GIFTS GUARDS (rolled back, nothing kept):%', report;
end
$test$;
