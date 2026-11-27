-- Proves a new production date resets "Confirmed by the co-packer" (migration
-- 20261125150000_production_date_confirmed.sql).
--
--   node scripts/run-sql.mjs --file scripts/test-production-date-guards.sql
--
-- ENDS BY RAISING: the whole transaction rolls back, so the live date and its
-- confirmation are left as they were. Every line should read "ok".
do $test$
declare report text := ''; d text; c text;
begin
  select txt into d from public.finance_settings where key = 'production_target_date';
  insert into public.finance_settings (key, txt) values ('production_date_confirmed', 'yes')
    on conflict (key) do update set txt = 'yes';

  -- the same date written again (Purchasing's debounced save) keeps it confirmed
  insert into public.finance_settings (key, txt) values ('production_target_date', coalesce(d, '2026-12-01'))
    on conflict (key) do update set txt = excluded.txt;
  if d is null then update public.finance_settings set txt = 'yes' where key = 'production_date_confirmed'; end if;
  insert into public.finance_settings (key, txt) values ('production_target_date', coalesce(d, '2026-12-01'))
    on conflict (key) do update set txt = excluded.txt;
  select txt into c from public.finance_settings where key = 'production_date_confirmed';
  report := report || E'\n' || (case when c = 'yes' then 'ok  ' else 'FAIL' end) || ' re-saving the same date keeps it confirmed (' || coalesce(c, '—') || ')';

  -- a new date sets it back to no
  update public.finance_settings set txt = '2031-01-02' where key = 'production_target_date';
  select txt into c from public.finance_settings where key = 'production_date_confirmed';
  report := report || E'\n' || (case when c = 'no' then 'ok  ' else 'FAIL' end) || ' moving the date makes it tentative (' || coalesce(c, '—') || ')';

  -- confirming again sticks; another key's write leaves it alone
  update public.finance_settings set txt = 'yes' where key = 'production_date_confirmed';
  insert into public.finance_settings (key, txt) values ('production_mix', '{}')
    on conflict (key) do update set txt = public.finance_settings.txt;
  select txt into c from public.finance_settings where key = 'production_date_confirmed';
  report := report || E'\n' || (case when c = 'yes' then 'ok  ' else 'FAIL' end) || ' other settings never touch it (' || coalesce(c, '—') || ')';

  raise exception 'PRODUCTION DATE GUARDS (rolled back, nothing kept):%', report;
end
$test$;
