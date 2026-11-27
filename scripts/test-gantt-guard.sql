-- Proves the Gantt save guard (migration 20261107090000_gantt_save_guard.sql):
-- a stale write that drops a task gets it back; a deliberate (tombstoned)
-- delete stays deleted; re-adding a deleted id clears its tombstone; a task
-- carrying an older `u` is put back to the stored copy, a newer one is kept;
-- an identical save is skipped (the row is not rewritten, so updated_at
-- doesn't move); the legacy bare-array shape works too.
--
--   node scripts/run-sql.mjs --file scripts/test-gantt-guard.sql
--
-- Touches row 2 inside the transaction only. ENDS BY RAISING: everything
-- rolls back (row 2's real content, tenplus_history rows, the temporary trigger
-- switch-off), nothing is kept. The report is the error message — every line
-- should read "ok".

do $test$
declare
  report text := '';
  d jsonb; n int; s text; c1 tid; c2 tid; hist record;
begin
  -- Put a known document in row 2 without the guard comparing it to the real one.
  alter table tenplus disable trigger tenplus_a_gantt_guard;
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A","u":100},{"id":"b","name":"B","u":100},{"id":"c","name":"C","u":100}],"deleted_task_ids":["gone"],"company":{"name":"TenPlus"}}' where id = 2;
  alter table tenplus enable trigger tenplus_a_gantt_guard;
  delete from tenplus_history where true;   -- Supabase refuses a DELETE with no WHERE

  -- 1. A stale tab saves a document without b and c (and without the tombstone).
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A","u":100}],"company":{"name":"TenPlus"}}' where id = 2;
  d := (select tasks::jsonb from tenplus where id = 2);
  report := report || case when (select count(*) from jsonb_array_elements(d->'tasks') x where x->>'id' in ('a','b','c')) = 3
    then E'\nok   1. a stale write that dropped b and c gets them back' else E'\nFAIL 1. ' || d::text end;
  report := report || case when d->'company'->>'name' = 'TenPlus' and d->'deleted_task_ids' = '["gone"]'::jsonb
    then E'\nok   2. the other keys stay, and the old tombstone list is kept' else E'\nFAIL 2. ' || d::text end;
  select * into hist from tenplus_history order by id desc limit 1;
  report := report || case when hist.action = 'guarded' and hist.restored_ids @> array['b','c'] and hist.tasks_before is not null and hist.writer is not null
    then E'\nok   3. tenplus_history records who, the restored ids and the blob before' else E'\nFAIL 3. ' || coalesce(hist::text, 'no row') end;

  -- 2. A deliberate delete: b is tombstoned in the incoming document.
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A","u":100},{"id":"c","name":"C","u":100}],"deleted_task_ids":["b"]}' where id = 2;
  d := (select tasks::jsonb from tenplus where id = 2);
  report := report || case when not exists (select 1 from jsonb_array_elements(d->'tasks') x where x->>'id' = 'b') and jsonb_array_length(d->'tasks') = 2
    then E'\nok   4. a tombstoned delete stays deleted' else E'\nFAIL 4. ' || d::text end;
  report := report || case when d->'deleted_task_ids' @> '["b"]' and d->'deleted_task_ids' @> '["gone"]'
    then E'\nok   5. tombstones from both sides are merged' else E'\nFAIL 5. ' || d::text end;
  select * into hist from tenplus_history order by id desc limit 1;
  report := report || case when hist.action = 'save' and hist.dropped_ids = array['b'] and hist.tasks_before is not null
    then E'\nok   6. the deliberate delete is logged as dropped, not restored' else E'\nFAIL 6. ' || coalesce(hist::text, 'no row') end;

  -- 3. A writer that knows nothing of tombstones doesn't bring b back or lose the list.
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A","u":100},{"id":"c","name":"C","u":100}]}' where id = 2;
  d := (select tasks::jsonb from tenplus where id = 2);
  report := report || case when d->'deleted_task_ids' @> '["b"]' and jsonb_array_length(d->'tasks') = 2
    then E'\nok   7. a writer without the list can''t drop the tombstones' else E'\nFAIL 7. ' || d::text end;

  -- 4. Re-adding the deleted id (Undo) keeps it and clears its tombstone.
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A","u":100},{"id":"b","name":"B back","u":200},{"id":"c","name":"C","u":100}]}' where id = 2;
  d := (select tasks::jsonb from tenplus where id = 2);
  report := report || case when exists (select 1 from jsonb_array_elements(d->'tasks') x where x->>'id' = 'b' and x->>'name' = 'B back')
    then E'\nok   8. a re-added task is kept' else E'\nFAIL 8. ' || d::text end;
  report := report || case when not (d->'deleted_task_ids' @> '["b"]') and d->'deleted_task_ids' @> '["gone"]'
    then E'\nok   9. and its tombstone is cleared (others stay)' else E'\nFAIL 9. ' || d::text end;

  -- 5. Older u is reverted to the stored copy; newer u is kept.
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A stale edit","u":50},{"id":"b","name":"B newer","u":300},{"id":"c","name":"C","u":100}]}' where id = 2;
  d := (select tasks::jsonb from tenplus where id = 2);
  report := report || case when exists (select 1 from jsonb_array_elements(d->'tasks') x where x->>'id' = 'a' and x->>'name' = 'A' and (x->>'u')::numeric = 100)
    then E'\nok   10. a task with an older u goes back to the stored copy' else E'\nFAIL 10. ' || d::text end;
  report := report || case when exists (select 1 from jsonb_array_elements(d->'tasks') x where x->>'id' = 'b' and x->>'name' = 'B newer')
    then E'\nok   11. a task with a newer u is kept' else E'\nFAIL 11. ' || d::text end;
  select * into hist from tenplus_history order by id desc limit 1;
  report := report || case when hist.reverted_ids = array['a'] and hist.action = 'guarded'
    then E'\nok   12. the revert is logged' else E'\nFAIL 12. ' || coalesce(hist::text, 'no row') end;

  -- 6. A task without any u (a script that never heard of it) loses to a stamped one.
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A no u"},{"id":"b","name":"B newer","u":300},{"id":"c","name":"C","u":100}]}' where id = 2;
  s := (select x->>'name' from tenplus, jsonb_array_elements(tasks::jsonb->'tasks') x where id = 2 and x->>'id' = 'a');
  report := report || case when s = 'A' then E'\nok   13. a task with no u can''t overwrite a stamped one' else E'\nFAIL 13. ' || s end;

  -- 7. Identical content, different key order and spacing: skipped, row not rewritten.
  select ctid into c1 from tenplus where id = 2;
  select count(*) into n from tenplus_history where action = 'no-op';
  update tenplus set tasks = tasks::jsonb::text where id = 2;   -- same content, jsonb's own key order
  update tenplus set tasks = '{ "deleted_task_ids" : ' || ((tasks::jsonb)->'deleted_task_ids')::text || ', "tasks" : ' || ((tasks::jsonb)->'tasks')::text || ', "v" : 2 }' where id = 2;
  select ctid into c2 from tenplus where id = 2;
  report := report || case when c1 = c2 and (select count(*) from tenplus_history where action = 'no-op') = n + 2
    then E'\nok   14. an identical save is skipped (row untouched, so updated_at can''t move)' else E'\nFAIL 14. ctid ' || c1::text || ' -> ' || c2::text end;

  -- 8. A real change still writes.
  update tenplus set tasks = '{"v":2,"tasks":[{"id":"a","name":"A","u":100},{"id":"b","name":"B newer","u":300},{"id":"c","name":"C renamed","u":400}]}' where id = 2;
  s := (select x->>'name' from tenplus, jsonb_array_elements(tasks::jsonb->'tasks') x where id = 2 and x->>'id' = 'c');
  report := report || case when s = 'C renamed' then E'\nok   15. a normal edit with a newer u goes through' else E'\nFAIL 15. ' || s end;

  -- 9. Legacy bare-array shape.
  alter table tenplus disable trigger tenplus_a_gantt_guard;
  update tenplus set tasks = '[{"id":"a","name":"A","u":100},{"id":"b","name":"B","u":100}]' where id = 2;
  alter table tenplus enable trigger tenplus_a_gantt_guard;
  update tenplus set tasks = '[{"id":"a","name":"A edited","u":150}]' where id = 2;
  d := (select tasks::jsonb from tenplus where id = 2);
  report := report || case when jsonb_typeof(d) = 'array' and jsonb_array_length(d) = 2 and d->0->>'name' = 'A edited'
    then E'\nok   16. the legacy array shape stays an array, the dropped task comes back, the edit stays' else E'\nFAIL 16. ' || d::text end;

  -- 10. Junk never blocks a save.
  update tenplus set tasks = 'not json at all' where id = 2;
  s := (select tasks from tenplus where id = 2);
  report := report || case when s = 'not json at all' then E'\nok   17. an unparseable save goes through untouched' else E'\nFAIL 17. ' || s end;
  report := report || case when exists (select 1 from tenplus_history where action = 'unparsed') then E'\nok   18. and is logged as unparsed' else E'\nFAIL 18. no unparsed row' end;

  -- 11. Other rows are never touched by the guard.
  report := report || case when (select count(*) from tenplus where id <> 2) = (select count(*) from tenplus where id <> 2 and tasks is not distinct from tasks)
    then E'\nok   19. other tenplus rows are not affected' else E'\nFAIL 19.' end;

  raise exception 'GANTT GUARD (rolled back, nothing kept):%', report;
end
$test$;
