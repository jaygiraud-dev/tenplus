-- Proves the creators table's database rules (migration 20261126160000_creators.sql):
-- every stage move is logged on the card, the log can't be written by hand,
-- Dropped is the retire (relationship_log) and moving back out a reactivation.
--
--   node scripts/run-sql.mjs --file scripts/test-creators-guards.sql
--
-- ENDS BY RAISING: the whole transaction rolls back, nothing is kept. Every
-- line should read "ok".
do $test$
declare report text := ''; cid uuid; h jsonb; n int; a text;
begin
  perform set_config('tenplus.change_by', 'guard-test', true);
  insert into public.creators (name, handle, stage, stage_why) values ('Guard Test', 'zz_guard_test', 'shortlist', 'test') returning id into cid;
  select stage_history into h from public.creators where id = cid;
  report := report || E'\n' || (case when jsonb_array_length(h) = 1 and h->0->>'to' = 'shortlist' then 'ok  ' else 'FAIL' end) || ' a new card starts its log (' || h::text || ')';

  update public.creators set stage = 'contacted', stage_why = 'Invite DM sent', updated_by = 'Claude' where id = cid;
  select stage_history into h from public.creators where id = cid;
  report := report || E'\n' || (case when jsonb_array_length(h) = 2 and h->1->>'from' = 'shortlist' and h->1->>'to' = 'contacted' and h->1->>'why' = 'Invite DM sent' and h->1->>'by' = 'guard-test' then 'ok  ' else 'FAIL' end) || ' a move is logged with from, to, why and who (' || (h->1)::text || ')';

  update public.creators set stage_history = '[]'::jsonb, notes = 'x' where id = cid;
  select stage_history into h from public.creators where id = cid;
  report := report || E'\n' || (case when jsonb_array_length(h) = 2 then 'ok  ' else 'FAIL' end) || ' the log can''t be rewritten by hand';

  update public.creators set stage = 'dropped', stage_why = 'Not a fit' where id = cid;
  select count(*), max(action) into n, a from public.relationship_log where kind = 'creator' and ref_id = cid::text;
  report := report || E'\n' || (case when n = 1 and a = 'retire' then 'ok  ' else 'FAIL' end) || ' Dropped is the retire (' || n || ' ' || coalesce(a, '—') || ')';

  update public.creators set stage = 'shortlist', stage_why = 'Back on' where id = cid;
  select count(*) into n from public.relationship_log where kind = 'creator' and ref_id = cid::text and action = 'reactivate';
  report := report || E'\n' || (case when n = 1 then 'ok  ' else 'FAIL' end) || ' moving back out is a reactivation';

  begin
    update public.creators set stage = 'famous' where id = cid;
    report := report || E'\nFAIL an unknown stage is refused';
  exception when check_violation then report := report || E'\nok   an unknown stage is refused';
  end;

  raise exception 'CREATORS GUARDS (rolled back, nothing kept):%', report;
end
$test$;
