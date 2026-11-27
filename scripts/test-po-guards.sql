-- Proves the single-vendor purchase-order guards still hold.
--
--   node scripts/run-sql.mjs --file scripts/test-po-guards.sql
--   node scripts/run-sql.mjs "select step, outcome from public._po_guard_test()"
--   node scripts/run-sql.mjs "drop function if exists public._po_guard_test()"
--
-- It creates a PO and deletes it again, so it leaves no rows behind — but it
-- does consume one number from po_number_seq. That is correct behaviour, not a
-- leak: an issued number is never handed back, which is exactly the property
-- being protected. Gaps in the series are normal and expected.

create or replace function public._po_guard_test()
returns table(step text, outcome text)
language plpgsql as $fn$
declare po uuid; msg text;
begin
  insert into public.purchase_orders (vendor_id, vendor_name, status, subtotal)
       values ('sol_nutra','Sol Nutraceuticals','draft',0) returning id into po;

  step := '1. line with no vendor';
  insert into public.po_line_items (po_id, code, description, qty, unit, unit_price, line_total)
       values (po,'KAVA-EMU-8.5','Kava Emulsion',60,'kg',123,7380);
  outcome := 'inherited vendor_id = ' || (select vendor_id from public.po_line_items where po_id=po and code='KAVA-EMU-8.5');
  return next;

  step := '2. line naming the same vendor';
  insert into public.po_line_items (po_id, vendor_id, code, description, qty, unit, unit_price, line_total)
       values (po,'sol_nutra','KAVA-2','Second kava line',1,'kg',1,1);
  outcome := 'accepted (correct)'; return next;

  step := '3. line from a DIFFERENT vendor';
  begin
    insert into public.po_line_items (po_id, vendor_id, code, description, qty, unit, unit_price, line_total)
         values (po,'dorfler','HIB-60','Hibiscus PE 60',25,'lb',9,225);
    outcome := 'ACCEPTED — GUARD FAILED';
  exception when check_violation then
    get stacked diagnostics msg = message_text;
    outcome := 'rejected: ' || msg;
  end;
  return next;

  step := '4. re-point the PO at another vendor';
  begin
    update public.purchase_orders set vendor_id='greenfield' where id=po;
    outcome := 'ACCEPTED — GUARD FAILED';
  exception when check_violation then
    get stacked diagnostics msg = message_text;
    outcome := 'rejected: ' || msg;
  end;
  return next;

  step := '5. po_number issued';
  outcome := (select po_number from public.purchase_orders where id=po); return next;

  delete from public.purchase_orders where id=po;   -- lines cascade
end $fn$;

select step, outcome from public._po_guard_test();
