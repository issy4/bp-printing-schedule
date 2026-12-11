
-- TEST ONLY. Append to original migration + extension + existing rehearsal without final ROLLBACK.
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims='{"sub":"481920af-8b6c-423e-8302-5d6f2012b619","role":"authenticated","session_id":"dab92870-8060-43e6-bafa-2e9c9dcd00b9"}';
DO $side_test$
DECLARE
 a uuid:='cd872a22-4b21-4d13-aa0b-412895746144';
 b uuid:='cd872a22-4b21-4d13-aa0b-412895746145';
 c uuid:='cd872a22-4b21-4d13-aa0b-412895746146';
 bad uuid:='cd872a22-4b21-4d13-aa0b-412895746147';
 result jsonb;
BEGIN
 PERFORM public.manage_manual_print_job('create',a,NULL,'{"kind":"片面印刷","side":"front","name":"TEST ONLY front","linked_order":"99999999999901","paid":true}');
 PERFORM public.manage_manual_print_job('create',b,NULL,'{"kind":"片面印刷","side":"back","name":"TEST ONLY back","linked_order":"99999999999901","paid":true}');
 PERFORM public.manage_manual_print_job('create',c,NULL,'{"kind":"刷り込み","name":"TEST ONLY overprint","linked_order":"99999999999901","paid":true}');
 IF (SELECT count(*) FROM public.print_items WHERE id IN(a,b,c) AND manual_linked_order_number='99999999999901' AND legacy_order_number IS NULL AND legacy_print_uuid IS NULL AND NOT manual_mq_enabled)<>3 THEN RAISE EXCEPTION 'linked job isolation or MQ failure'; END IF;
 IF (SELECT count(*) FROM public.vw_schedule_blocks_with_details WHERE print_item_id IN(a,b,c) AND block_status='unassigned')<>3 THEN RAISE EXCEPTION 'unassigned rows missing'; END IF;
 IF NOT EXISTS (SELECT 1 FROM public.vw_schedule_blocks_with_details WHERE print_item_id=a AND manual_side='front' AND part_name='片面印刷（表面）') OR NOT EXISTS (SELECT 1 FROM public.vw_schedule_blocks_with_details WHERE print_item_id=b AND manual_side='back' AND part_name='片面印刷（裏面）') THEN RAISE EXCEPTION 'print sides missing'; END IF;
 IF EXISTS(SELECT 1 FROM public.vw_schedule_unit_mq m JOIN public.print_units u ON u.id=m.print_unit_id WHERE u.print_item_id IN(a,b,c)) THEN RAISE EXCEPTION 'linked MQ duplicated'; END IF;
 BEGIN
  PERFORM public.manage_manual_print_job('create',bad,NULL,'{"kind":"片面印刷","name":"invalid"}');
  RAISE EXCEPTION 'missing side accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.manage_manual_print_job('create',bad,NULL,'{"kind":"刷り込み","name":"invalid","side":"back"}');
  RAISE EXCEPTION 'side on overprint accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.manage_manual_print_job('create',bad,NULL,'{"kind":"刷り込み","name":"invalid","linked_order":"99999999999999"}');
  RAISE EXCEPTION 'unknown order accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 result:=public.manage_manual_print_job('edit',a,(SELECT updated_at FROM public.print_items WHERE id=a),'{"kind":"片面印刷","side":"back","name":"TEST ONLY edited","linked_order":"99999999999901","paid":true}');
 IF NOT EXISTS(SELECT 1 FROM public.print_items WHERE id=a AND manual_side='back' AND NOT manual_mq_enabled) THEN RAISE EXCEPTION 'side edit failed'; END IF;
 PERFORM public.manage_manual_print_job('edit',a,(result->>'updated_at')::timestamptz,'{"kind":"刷り込み","name":"TEST ONLY converted","side":null,"linked_order":"99999999999901"}');
 IF NOT EXISTS(SELECT 1 FROM public.print_items WHERE id=a AND manual_kind='刷り込み' AND manual_side IS NULL) THEN RAISE EXCEPTION 'side reset failed'; END IF;
 PERFORM public.manage_manual_print_job('create',bad,NULL,'{"kind":"刷り込み","name":"TEST ONLY no order"}');
 IF NOT EXISTS(SELECT 1 FROM public.print_items WHERE id=bad AND manual_linked_order_number IS NULL) THEN RAISE EXCEPTION 'optional order failed'; END IF;
END $side_test$;
RESET ROLE;
SELECT 'MANUAL_PRINT_ORDER_SIDE_REHEARSAL_PASS' AS result,'synthetic claims, rollback only' AS scope;
ROLLBACK;
