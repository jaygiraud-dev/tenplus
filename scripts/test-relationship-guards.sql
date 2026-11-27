-- Proves the investor wire of Relationships (migration
-- 20261016180000_relationships_investors.sql): moving an investor to Passed
-- or Dropped closes their conversations and task tags and logs it; a vendor
-- conversation with the same person (Blake Tanner is Kalani's contact AND an
-- investor) is never touched; moving them back logs a reactivation. And
-- retailers (20261016210000): Passed closes them and cancels queued outreach.
-- And creators / press / events (20261017090000): Dropped, Declined, cancelled.
--
--   node scripts/run-sql.mjs --file scripts/test-relationship-guards.sql
--
-- ENDS BY RAISING: the whole transaction rolls back, nothing is kept. The
-- report is the error message — every line should read "ok".

do $test$
declare
  report text := '';
  rid uuid; eid uuid; n int; s text; t jsonb; aid uuid; sid uuid; evid uuid; doc jsonb;
begin
  insert into financing_events (kind, label, status, stage) values ('safe', 'Guard round', 'in_discussion', 'target') returning id into rid;
  insert into financing_events (kind, label, counterparty, status, stage, parent_id) values ('safe', 'Guard Investor', 'Guard Investor', 'idea', 'meeting', rid) returning id into eid;
  insert into mail_threads (account, thread_id, subject, status, whose_turn, relationship_kind, relationship_id, tasks)
  values ('guard', 'g-inv', 'Seed round', 'open', 'us', 'investor', eid::text,
          jsonb_build_array(jsonb_build_object('id', 'k1', 'kind', 'send', 'what', 'Send the deck'), jsonb_build_object('id', 'k2', 'kind', 'send', 'what', 'old', 'done_at', '2026-10-01')));
  insert into mail_threads (account, thread_id, subject, status, whose_turn, vendor_id) values ('guard', 'g-ven', 'Kava order', 'open', 'us', 'kalani');

  update financing_events set stage = 'passed', status = 'lost', pass_reason = 'not investing in beverage' where id = eid;

  select status || '/' || whose_turn || '/' || coalesce(closed_reason, ''), tasks into s, t from mail_threads where account = 'guard' and thread_id = 'g-inv';
  report := report || case when s like 'done/none/Guard Investor passed%not investing in beverage' then E'\nok   1. Passed closes their conversation, with the reason' else E'\nFAIL 1. ' || s end;
  report := report || case when t->0->>'done_via' = 'relationship' and t->0->>'dismissed_at' is not null and t->1->>'dismissed_at' is null
    then E'\nok   2. their open task tag is dismissed; a done one is left as it was' else E'\nFAIL 2. ' || t::text end;
  select status into s from mail_threads where account = 'guard' and thread_id = 'g-ven';
  report := report || case when s = 'open' then E'\nok   3. the same person''s vendor conversation stays open' else E'\nFAIL 3. vendor thread ' || s end;
  select count(*) into n from relationship_log where kind = 'investor' and ref_id = eid::text and action = 'retire' and (cascade->>'threads_closed')::int = 1;
  report := report || case when n = 1 then E'\nok   4. it is logged once, with what it closed' else E'\nFAIL 4. log rows ' || n end;

  update financing_events set pass_reason = 'changed the reason' where id = eid;
  select count(*) into n from relationship_log where kind = 'investor' and ref_id = eid::text;
  report := report || case when n = 1 then E'\nok   5. editing the reason doesn''t log again' else E'\nFAIL 5. log rows ' || n end;

  update financing_events set stage = 'meeting', status = 'idea' where id = eid;
  select count(*) into n from relationship_log where kind = 'investor' and ref_id = eid::text and action = 'reactivate';
  report := report || case when n = 1 then E'\nok   6. moving back out logs a reactivation' else E'\nFAIL 6. reactivate rows ' || n end;

  update financing_events set stage = 'dropped', status = 'lost' where id = eid;
  select count(*) into n from relationship_log where kind = 'investor' and ref_id = eid::text and action = 'retire';
  report := report || case when n = 2 then E'\nok   7. Dropped closes them too' else E'\nFAIL 7. retire rows ' || n end;

  update financing_events set stage = 'docs', status = 'committed' where id = rid;
  select count(*) into n from relationship_log where ref_id = rid::text;
  report := report || case when n = 0 then E'\nok   8. a round (no parent) is never a relationship' else E'\nFAIL 8. round logged' end;

  -- retailers
  insert into crm_accounts (name, stage, email) values ('Guard Market', 'contacted', 'buyer@guardmarket.test') returning id into aid;
  insert into mail_threads (account, thread_id, subject, status, whose_turn, relationship_kind, relationship_id)
  values ('guard', 'g-ret', 'Samples', 'open', 'them', 'retailer', aid::text);
  insert into outreach_sends (account_id, to_email, subject, body_html, body_text, status, scheduled_at) values (aid, 'buyer@guardmarket.test', 'Hi', '<p>x</p>', 'x', 'queued', now() + interval '1 day') returning id into sid;
  update crm_accounts set stage = 'passed' where id = aid;
  select status || '/' || coalesce(closed_reason, '') into s from mail_threads where account = 'guard' and thread_id = 'g-ret';
  report := report || case when s like 'done/Guard Market passed%' then E'\nok   9. a retailer''s Passed closes their conversation' else E'\nFAIL 9. ' || s end;
  select status into s from outreach_sends where id = sid;
  report := report || case when s = 'cancelled' then E'\nok   10. and cancels outreach still queued to them' else E'\nFAIL 10. send ' || s end;
  update crm_accounts set stage = 'sampling' where id = aid;
  select count(*) into n from relationship_log where kind = 'retailer' and ref_id = aid::text;
  report := report || case when n = 2 then E'\nok   11. retire and reactivation are both logged' else E'\nFAIL 11. log rows ' || n end;

  -- events
  insert into events (name, event_date, status, contact_email) values ('Guard Fest', current_date + 30, 'scheduled', 'org@guardfest.test') returning id into evid;
  insert into mail_threads (account, thread_id, subject, status, whose_turn, relationship_kind, relationship_id)
  values ('guard', 'g-evt', 'Booth', 'open', 'us', 'event', evid::text);
  update events set status = 'cancelled' where id = evid;
  select status || '/' || coalesce(closed_reason, '') into s from mail_threads where account = 'guard' and thread_id = 'g-evt';
  report := report || case when s like 'done/Guard Fest cancelled%' then E'\nok   12. a cancelled event closes its organiser''s conversation' else E'\nFAIL 12. ' || s end;

  -- creators and press (the roster document, tenplus row 4)
  select tasks::jsonb into doc from tenplus where id = 4;
  doc := jsonb_set(doc, '{influencers}', coalesce(doc->'influencers', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('id', 990001, 'name', 'Guard Creator', 'status', 'Active')));
  doc := jsonb_set(doc, '{prLog}', coalesce(doc->'prLog', '[]'::jsonb) || jsonb_build_array(jsonb_build_object('id', 990002, 'contact', 'Guard Writer', 'outlet', 'Guard Daily', 'status', 'Pitched')));
  update tenplus set tasks = doc::text where id = 4;
  select count(*) into n from relationship_log where ref_id in ('990001', '990002');
  report := report || case when n = 0 then E'\nok   13. adding a creator or a pitch logs nothing' else E'\nFAIL 13. log rows ' || n end;
  insert into mail_threads (account, thread_id, subject, status, whose_turn, relationship_kind, relationship_id) values
    ('guard', 'g-cre', 'Collab', 'open', 'us', 'creator', '990001'), ('guard', 'g-pr', 'Pitch', 'open', 'them', 'press', '990002');
  doc := jsonb_set(doc, '{influencers}', (select jsonb_agg(case when x->>'id' = '990001' then x || '{"status":"Dropped"}' else x end) from jsonb_array_elements(doc->'influencers') x));
  doc := jsonb_set(doc, '{prLog}', (select jsonb_agg(case when x->>'id' = '990002' then x || '{"status":"Declined"}' else x end) from jsonb_array_elements(doc->'prLog') x));
  update tenplus set tasks = doc::text where id = 4;
  select string_agg(thread_id || '=' || status || ':' || coalesce(closed_reason, ''), ' ' order by thread_id) into s from mail_threads where account = 'guard' and thread_id in ('g-cre', 'g-pr');
  report := report || case when s like 'g-cre=done:Guard Creator dropped% g-pr=done:Guard Writer (Guard Daily) declined%' then E'\nok   14. Dropped / Declined close the creator''s and the writer''s conversations' else E'\nFAIL 14. ' || s end;
  update tenplus set tasks = doc::text where id = 4;
  select count(*) into n from relationship_log where ref_id in ('990001', '990002');
  report := report || case when n = 2 then E'\nok   15. saving the roster again logs nothing new' else E'\nFAIL 15. log rows ' || n end;

  raise exception 'RELATIONSHIP GUARDS (rolled back, nothing kept):%', report;
end
$test$;
