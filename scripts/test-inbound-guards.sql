-- Proves receive_shipment / unreceive_shipment hold (migration
-- 20261009090000_inbound_shipments_inventory_ledger.sql).
--
--   node scripts/run-sql.mjs --file scripts/test-inbound-guards.sql
--
-- ENDS BY RAISING: the whole transaction rolls back, so no shipment, stock or
-- ledger row is left behind. The report is the error message — every line
-- should read "ok".
do $test$
declare report text := ''; s uuid; ok boolean;
begin
  insert into public.raw_inventory (code, vendor_id, ingredient, unit, on_hand) values ('TEST-A', 'test', 'Test A', 'kg', 5);
  insert into public.shipments (vendor_id, status, freight_cost) values ('test', 'in_transit', 30) returning id into s;
  insert into public.shipment_items (shipment_id, code, description, qty, unit, unit_cost) values
    (s, 'TEST-A', 'Test A', 2, 'kg', 10), (s, 'TEST-B', 'Test B', 4, 'kg', 5);
  perform public.receive_shipment(s, '2026-10-20');
  report := report || E'\n' || (case when (select on_hand from public.raw_inventory where code = 'TEST-A') = 7 then 'ok  ' else 'FAIL' end) || ' receipt adds to on hand';
  report := report || E'\n' || (case when (select on_hand from public.raw_inventory where code = 'TEST-B') = 4 then 'ok  ' else 'FAIL' end) || ' receipt creates a missing stock row';
  report := report || E'\n' || (case when (select total_cost from public.inventory_ledger where source_id = s and code = 'TEST-A') = 35 then 'ok  ' else 'FAIL' end) || ' landed cost = value + freight share by value ($20 + $15)';
  report := report || E'\n' || (case when (select occurred_on from public.inventory_ledger where source_id = s and code = 'TEST-A') = '2026-10-20' then 'ok  ' else 'FAIL' end) || ' receipt dated as received';
  report := report || E'\n' || (case when (select status from public.shipments where id = s) = 'received' then 'ok  ' else 'FAIL' end) || ' shipment marked received';
  begin perform public.receive_shipment(s); ok := false; exception when others then ok := true; end;
  report := report || E'\n' || (case when ok then 'ok  ' else 'FAIL' end) || ' a second receipt is refused';
  perform public.unreceive_shipment(s);
  report := report || E'\n' || (case when (select on_hand from public.raw_inventory where code = 'TEST-A') = 5 then 'ok  ' else 'FAIL' end) || ' undo takes the stock back out';
  report := report || E'\n' || (case when (select sum(total_cost) from public.inventory_ledger where source_id = s) = 0 then 'ok  ' else 'FAIL' end) || ' undo nets the ledger to zero';
  report := report || E'\n' || (case when (select status from public.shipments where id = s) = 'delivered' then 'ok  ' else 'FAIL' end) || ' undo puts the shipment back to delivered';
  report := report || E'\n' || (case when (select auto_receive from public.shipments where id = s) = false then 'ok  ' else 'FAIL' end) || ' an undone receipt is never received again by itself';
  -- A PO received in Purchasing: its shipment can't add the same stock again.
  declare p uuid; s2 uuid;
  begin
    insert into public.purchase_orders (po_number, vendor_id, status) values ('PO-TEST-0001', 'test', 'received') returning id into p;
    insert into public.inventory_ledger (code, vendor_id, qty, unit_cost, total_cost, kind, source_type, source_id) values ('TEST-A', 'test', 2, 10, 20, 'receipt', 'po', p);
    insert into public.shipments (vendor_id, po_id, status) values ('test', p, 'delivered') returning id into s2;
    insert into public.shipment_items (shipment_id, code, description, qty, unit, unit_cost) values (s2, 'TEST-A', 'Test A', 2, 'kg', 10);
    begin perform public.receive_shipment(s2); ok := false; exception when others then ok := sqlerrm like '%Purchasing%'; end;
    report := report || E'\n' || (case when ok then 'ok  ' else 'FAIL' end) || ' a shipment whose PO was received in Purchasing is refused';
  end;
  raise exception 'INBOUND GUARDS (rolled back, nothing kept):%', report;
end
$test$;
