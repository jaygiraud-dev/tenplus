-- Proves the seed-raise database guards hold (migrations 20261006120000_raise_agent.sql
-- and 20261008100000_raise_no_counsel_checklist.sql: eligibility is Hendra's yes or no)
-- and the one-investor-area rules (20261007120000_raise_one_investor_area.sql):
-- name and firm follow the profile onto the investor row, any pass blocks
-- contact for 12 months, a message moves last_contact, deck links carry event_id;
-- and the drafter's (20261008120000): a deleted draft pauses the sequence until
-- Redraft, a reply stops it.
--
--   node scripts/run-sql.mjs --file scripts/test-raise-guards.sql
--
-- Runs as the service role (exec_sql), which is what every Netlify function and
-- routine holds, and plays Hendra and Dylan by setting the JWT claims PostgREST
-- would. It ENDS BY RAISING: the whole transaction rolls back, so no prospect,
-- touch, config change or audit row is left behind. The report is the error
-- message — every line should read "ok". Any "FAIL" line is a broken guard.

do $test$
declare
  report text := '';
  pid uuid; pid2 uuid; tid uuid; n int; s text; hendra_claims text; dylan_claims text; svc text;
  rid uuid; eid uuid; pid3 uuid; d date; s2 text;
begin
  svc := current_setting('request.jwt.claims', true);
  hendra_claims   := '{"role":"authenticated","email":"hendra@mytenplus.com"}';
  dylan_claims := '{"role":"authenticated","email":"dylan@mytenplus.com"}';

  -- 1. a job adds an unverified prospect
  insert into raise_prospects (name, firm, sourced_by) values ('Guard Test', 'Guard Fund', 'agent') returning id into pid;
  report := report || E'\nok   1. service role inserts an unverified prospect';

  -- 2. a job cannot verify it
  begin
    update raise_prospects set eligibility_status = 'verified' where id = pid;
    report := report || E'\nFAIL 2. service role set eligibility';
  exception when insufficient_privilege then report := report || E'\nok   2. service role cannot write eligibility';
  end;

  -- 3. nor insert one already verified
  begin
    insert into raise_prospects (name, eligibility_status) values ('Guard Test 2', 'verified');
    report := report || E'\nFAIL 3. service role inserted a verified prospect';
  exception when insufficient_privilege then report := report || E'\nok   3. service role cannot insert a verified prospect';
  end;

  -- 4. nor forge the stamp; other fields are fine
  update raise_prospects set fit_score = 70, eligibility_set_by = 'hendra@mytenplus.com' where id = pid;
  select eligibility_set_by into s from raise_prospects where id = pid;
  report := report || case when s is null then E'\nok   4. score update allowed, eligibility stamp not forgeable' else E'\nFAIL 4. stamp forged: ' || s end;

  -- 5. nothing reaches Gmail for an unverified prospect
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid, 'first_touch', 'drafting', 'hi');
    report := report || E'\nFAIL 5. drafting touch for an unverified prospect';
  exception when insufficient_privilege then report := report || E'\nok   5. no drafting touch for an unverified prospect';
  end;

  -- 6. a rejected draft is still recorded (review queue)
  insert into raise_touches (prospect_id, kind, status, body) values (pid, 'first_touch', 'rejected_by_check', 'valuation') returning id into tid;
  report := report || E'\nok   6. rejected_by_check touch recorded';

  -- …and can't be promoted into Gmail behind the gate's back
  begin
    update raise_touches set status = 'drafted' where id = tid;
    report := report || E'\nFAIL 6b. rejected touch promoted to drafted';
  exception when insufficient_privilege then report := report || E'\nok   6b. rejected touch cannot be promoted to drafted';
  end;

  -- 7. the service role cannot change settings
  begin
    update raise_config set config = jsonb_set(config, '{outreach,enabled}', 'true') where id = 1;
    report := report || E'\nFAIL 7. service role changed settings';
  exception when insufficient_privilege then report := report || E'\nok   7. service role cannot change settings';
  end;

  -- 8. Dylan is signed in but not an approver
  perform set_config('request.jwt.claims', dylan_claims, true);
  begin
    update raise_prospects set eligibility_status = 'ineligible' where id = pid;
    report := report || E'\nFAIL 8. non-approver set eligibility';
  exception when insufficient_privilege then report := report || E'\nok   8. a signed-in non-approver cannot set eligibility';
  end;

  -- 9. counsel's checklist is gone: no eligibility basis to need
  select count(*) into n from information_schema.columns where table_schema = 'public' and table_name = 'raise_prospects' and column_name = 'eligibility_basis';
  report := report || case when n = 0 then E'\nok   9. no eligibility basis: Hendra''s yes or no' else E'\nFAIL 9. eligibility_basis still there' end;

  -- 10. Hendra sets the cap to 2 and verifies — stamped and audited
  perform set_config('request.jwt.claims', hendra_claims, true);
  update raise_config set config = jsonb_set(config, '{outreach,weekly_first_touch_cap}', '2') where id = 1;
  update raise_prospects set eligibility_status = 'verified' where id = pid;
  select eligibility_set_by into s from raise_prospects where id = pid;
  select count(*) into n from raise_audit where prospect_id = pid and action = 'eligibility' and actor = 'hendra@mytenplus.com';
  report := report || case when s = 'hendra@mytenplus.com' and n = 1 then E'\nok   10. Hendra verifies: stamped and audited' else E'\nFAIL 10. stamp=' || coalesce(s, 'null') || ' audit=' || n end;
  select count(*) into n from raise_audit where action = 'config' and actor = 'hendra@mytenplus.com' and at >= now();
  report := report || case when n >= 1 then E'\nok   10b. Hendra''s settings change audited' else E'\nFAIL 10b. settings change not audited' end;
  insert into raise_prospects (name, firm, eligibility_status) values ('Guard Test 3', 'Other Fund', 'verified') returning id into pid2;

  -- 11. back to the service role: the cap holds at 2 first touches
  perform set_config('request.jwt.claims', svc, true);
  insert into raise_touches (prospect_id, kind, status, body) values (pid, 'first_touch', 'drafting', 'one');
  insert into raise_touches (prospect_id, kind, status, body) values (pid2, 'intro_request', 'drafting', 'two');
  insert into raise_touches (prospect_id, kind, status, body) values (pid, 'follow_up', 'drafting', 'follow-ups don''t count');
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid2, 'first_touch', 'drafting', 'three');
    report := report || E'\nFAIL 11. third first touch past a cap of 2';
  exception when insufficient_privilege then report := report || E'\nok   11. cap: third first touch refused, follow-ups not counted';
  end;

  -- 11b. Hendra clears the cap (blank = no cap): the same third first touch goes through
  perform set_config('request.jwt.claims', hendra_claims, true);
  update raise_config set config = jsonb_set(config, '{outreach,weekly_first_touch_cap}', 'null'::jsonb) where id = 1;
  perform set_config('request.jwt.claims', svc, true);
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid2, 'first_touch', 'drafting', 'three, no cap');
    report := report || E'\nok   11b. no cap set: the third first touch goes through';
  exception when insufficient_privilege then report := report || E'\nFAIL 11b. refused with no cap set';
  end;

  -- 12. do-not-contact blocks a verified prospect
  update raise_prospects set do_not_contact_until = current_date + 365 where id = pid2;
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid2, 'update', 'drafting', 'update');
    report := report || E'\nFAIL 12. draft for a do-not-contact prospect';
  exception when insufficient_privilege then report := report || E'\nok   12. do-not-contact blocks drafts';
  end;

  -- 13. the audit log is append-only, even for the service role
  insert into raise_audit (job, actor, action) values ('test', 'test', 'probe');
  begin
    update raise_audit set action = 'edited' where action = 'probe';
    report := report || E'\nFAIL 13. audit row updated';
  exception when insufficient_privilege then report := report || E'\nok   13. audit rows cannot be updated';
  end;
  begin
    delete from raise_audit where action = 'probe';
    report := report || E'\nFAIL 13b. audit row deleted';
  exception when insufficient_privilege then report := report || E'\nok   13b. audit rows cannot be deleted';
  end;

  -- 14. one investor area: the profile's name and firm land on the investor row
  insert into financing_events (kind, label, status) values ('safe', 'Guard Round', 'idea') returning id into rid;
  insert into financing_events (parent_id, kind, counterparty, label, status, stage) values (rid, 'safe', 'Gaurd', 'angel', 'idea', 'target') returning id into eid;
  insert into raise_prospects (name, sourced_by, event_id) values ('Gaurd', 'manual', eid) returning id into pid3;
  update raise_prospects set name = 'Guard Person' where id = pid3;
  select counterparty, label into s, s2 from financing_events where id = eid;
  report := report || case when s = 'Guard Person' and s2 = 'angel' then E'\nok   14. a rename follows onto the investor row; a blank firm leaves the role note'
                           else E'\nFAIL 14. investor row reads ' || coalesce(s, 'null') || ' / ' || coalesce(s2, 'null') end;
  update raise_prospects set firm = 'Guard Fund LP' where id = pid3;
  select label into s2 from financing_events where id = eid;
  report := report || case when s2 = 'Guard Fund LP' then E'\nok   14b. the firm becomes the investor row''s label'
                           else E'\nFAIL 14b. label reads ' || coalesce(s2, 'null') end;

  -- 15. any move to Passed blocks contact for 12 months, with the reason as the why
  update financing_events set stage = 'passed', status = 'lost', pass_reason = 'too early' where id = eid;
  select do_not_contact_until, dnc_reason into d, s from raise_prospects where id = pid3;
  report := report || case when d = (current_date + interval '1 year')::date and s = 'too early' then E'\nok   15. a pass by hand blocks contact for 12 months'
                           else E'\nFAIL 15. after a pass: until ' || coalesce(d::text, 'null') || ', why ' || coalesce(s, 'null') end;
  update financing_events set pass_reason = 'wrong category' where id = eid;
  select dnc_reason into s from raise_prospects where id = pid3;
  report := report || case when s = 'wrong category' then E'\nok   15b. editing the pass reason updates the why'
                           else E'\nFAIL 15b. why reads ' || coalesce(s, 'null') end;

  -- 16. a message sent or received moves last_contact forward, never back
  update financing_events set stage = 'contacted', status = 'idea', last_contact = null where id = eid;
  insert into raise_touches (prospect_id, kind, status, sent_at) values (pid3, 'first_touch', 'sent', now());
  select last_contact into d from financing_events where id = eid;
  report := report || case when d = (now() at time zone 'America/Vancouver')::date then E'\nok   16. a sent message sets last_contact'
                           else E'\nFAIL 16. last_contact reads ' || coalesce(d::text, 'null') end;
  insert into raise_touches (prospect_id, kind, status, sent_at) values (pid3, 'follow_up', 'sent', now() - interval '30 days');
  select last_contact into d from financing_events where id = eid;
  report := report || case when d = (now() at time zone 'America/Vancouver')::date then E'\nok   16b. an older message doesn''t move it back'
                           else E'\nFAIL 16b. last_contact moved to ' || coalesce(d::text, 'null') end;

  -- 17. deck links belong to an investor
  insert into deck_links (token, recipient, event_id) values ('guard-' || gen_random_uuid(), 'Guard Person', eid);
  select count(*) into n from deck_links where event_id = eid;
  report := report || case when n = 1 then E'\nok   17. a deck link carries the investor it was made for'
                           else E'\nFAIL 17. deck link not tied to the investor' end;

  -- 18. the drafter (20261008120000): no cold email after Hendra deleted the last
  --     draft, until Hendra chooses Redraft
  perform set_config('request.jwt.claims', hendra_claims, true);
  update raise_prospects set eligibility_status = 'verified', do_not_contact_until = null where id = pid3;
  perform set_config('request.jwt.claims', svc, true);
  insert into raise_touches (prospect_id, kind, status, body) values (pid3, 'follow_up', 'discarded', 'deleted by Hendra') returning id into tid;
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid3, 'follow_up', 'drafting', 'again');
    report := report || E'\nFAIL 18. redrafted after Hendra deleted the draft';
  exception when insufficient_privilege then report := report || E'\nok   18. a deleted draft pauses the sequence';
  end;
  update raise_touches set released_at = now(), released_by = 'hendra@mytenplus.com' where id = tid;
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid3, 'follow_up', 'drafting', 'again, released') returning id into tid;
    report := report || E'\nok   18b. after Redraft the next one goes through';
  exception when insufficient_privilege then report := report || E'\nFAIL 18b. still refused after Redraft';
  end;

  -- 19. they wrote back: no more cold email (a connector's answer doesn't count)
  update raise_touches set status = 'discarded', released_at = now() where id = tid;
  insert into raise_touches (prospect_id, kind, status, gmail_message_id, sent_at) values (pid3, 'reply_in', 'received', 'guard-msg-1', now());
  begin
    insert into raise_touches (prospect_id, kind, status, body) values (pid3, 'check_in', 'drafting', 'still there?');
    report := report || E'\nFAIL 19. cold email after they wrote back';
  exception when insufficient_privilege then report := report || E'\nok   19. a reply stops the sequence';
  end;
  begin
    insert into raise_touches (prospect_id, kind, status, gmail_message_id, sent_at) values (pid3, 'reply_in', 'received', 'guard-msg-1', now());
    report := report || E'\nFAIL 19b. the same reply recorded twice';
  exception when unique_violation then report := report || E'\nok   19b. a reply is recorded once';
  end;
  begin
    insert into raise_touches (prospect_id, kind, series_step, status, body) values (pid3, 'rapport', 2, 'drafting', 'the third option');
    report := report || E'\nFAIL 19c. rapport email after they wrote back';
  exception when insufficient_privilege then report := report || E'\nok   19c. a reply stops the rapport series too';
  end;

  raise exception 'RAISE GUARDS (rolled back, nothing kept):%', report;
end
$test$;
