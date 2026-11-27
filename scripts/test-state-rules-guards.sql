-- Proves the state_rules changelog and the account-file note hold (migration
-- 20261026120000_state_rules.sql).
--
--   node scripts/run-sql.mjs --file scripts/test-state-rules-guards.sql
--
-- ENDS BY RAISING: the whole transaction rolls back, so no account, note or
-- rule change is left behind. The report is the error message — every line
-- should read "ok".
do $test$
declare report text := ''; a uuid; b uuid; n int; s text;
begin
  -- a change to a rule is logged with who, why and what changed
  perform set_config('tenplus.change_reason', 'guard test', true);
  update public.state_rules set watch = coalesce(watch, '') || ' (guard)' where state = 'FL';
  select summary into s from public.state_rule_log where state = 'FL' order by created_at desc limit 1;
  report := report || E'\n' || (case when s = 'guard test — changed watch' then 'ok  ' else 'FAIL' end) || ' a change logs why and which field (' || coalesce(s, '—') || ')';
  select count(*) into n from public.state_rule_log where state = 'FL';
  update public.state_rules set watch = watch where state = 'FL';
  report := report || E'\n' || (case when (select count(*) from public.state_rule_log where state = 'FL') = n then 'ok  ' else 'FAIL' end) || ' a save that changes nothing logs nothing';

  -- a new account file is stamped with its state's rules
  insert into public.crm_accounts (name, account_type, state) values ('Guard kava bar', 'kava_bar', 'FL') returning id into a;
  select summary into s from public.crm_activities where account_id = a;
  report := report || E'\n' || (case when s like 'State rules at creation (FL · kava bar, verified %' and s like '%Samesota County%' and s like '%on-premise caution%' and s like '%retail shelf ok%' then 'ok  ' else 'FAIL' end) || ' a FL kava bar opens with the FL note';
  update public.crm_accounts set name = 'Guard kava bar 2' where id = a;
  report := report || E'\n' || (case when (select count(*) from public.crm_activities where account_id = a) = 1 then 'ok  ' else 'FAIL' end) || ' an edit that keeps the state adds nothing';
  update public.crm_accounts set state = 'TN' where id = a;
  report := report || E'\n' || (case when (select count(*) from public.crm_activities where account_id = a and summary like '%after the state changed from FL%banned%') = 1 then 'ok  ' else 'FAIL' end) || ' moving it to TN stamps the ban';
  insert into public.crm_accounts (name, account_type, state) values ('Guard shop', 'na_bottle_shop', 'NY') returning id into b;
  select summary into s from public.crm_activities where account_id = b;
  report := report || E'\n' || (case when s like '%HYDRATION: New York reportedly%' and s not like '%on-premise%' then 'ok  ' else 'FAIL' end) || ' a NY bottle shop carries the kava note, no on-premise line';
  insert into public.crm_accounts (name, account_type, state) values ('Guard nowhere', 'bar', null) returning id into b;
  report := report || E'\n' || (case when (select count(*) from public.crm_activities where account_id = b) = 0 then 'ok  ' else 'FAIL' end) || ' no state, no note';
  report := report || E'\n' || (case when public.state_rules_note('US', 'bar') is null then 'ok  ' else 'FAIL' end) || ' the federal row is never a state';
  raise exception 'STATE RULES GUARDS (rolled back, nothing kept):%', report;
end
$test$;
