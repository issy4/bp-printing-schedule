
-- TEST ONLY. Synthetic session claims, not a live login; all fixture changes rolled back.
-- Run combined with manual_print_jobs.sql without its final COMMIT, on bp-erp-pro-test only.
DO $test$ BEGIN
 IF EXISTS (SELECT 1 FROM public.machines WHERE machine_name='TEST_ONLY_MANUAL_JET_20261211')
 OR EXISTS(SELECT 1 FROM auth.users WHERE id='481920af-8b6c-423e-8302-5d6f2012b619') THEN RAISE EXCEPTION 'fixture collision'; END IF;
 IF has_function_privilege('anon','public.manage_manual_print_job(text,uuid,timestamptz,jsonb)','EXECUTE')
 OR has_function_privilege('anon','schedule_security.manage_manual_print_job(text,uuid,timestamptz,jsonb)','EXECUTE')
 OR has_table_privilege('authenticated','public.print_items','INSERT')
 OR has_table_privilege('authenticated','public.print_items','UPDATE')
 OR has_table_privilege('authenticated','public.print_units','INSERT') THEN RAISE EXCEPTION 'unexpected privileges'; END IF;
END $test$;
INSERT INTO auth.users(id,aud,role,email,created_at,updated_at)
VALUES('481920af-8b6c-423e-8302-5d6f2012b619','authenticated','authenticated','manual-print-rehearsal-20261211@example.invalid',now(),now());
INSERT INTO auth.sessions(id,user_id,created_at,updated_at,not_after)
VALUES('dab92870-8060-43e6-bafa-2e9c9dcd00b9','481920af-8b6c-423e-8302-5d6f2012b619',now(),now(),now()+interval '30 minutes');
INSERT INTO public.users(name,auth_user_id,is_active) VALUES('TEST ONLY Manual printing','481920af-8b6c-423e-8302-5d6f2012b619',true);
INSERT INTO public.machines(id,machine_name,machine_type,is_active,day_shift_enabled,night_shift_enabled,display_order)
VALUES('5a961ce2-36b8-41fa-98de-fef173ab68b0','TEST_ONLY_MANUAL_JET_20261211','digital',true,true,false,999);
INSERT INTO public.projects_legacy(project_code,project_id,customer_code,project_name,project_status,create_user_code,order_code)
VALUES('TEST-MANUAL-20261211','TEST-MANUAL-20261211','TEST','TEST ONLY order','5','TEST','99999999999901');
INSERT INTO public.print_items(id,part_name,product_name,press_count) VALUES('5e969257-0e85-45f5-a021-4746261039a1','通常','TEST ONLY nonmanual',1);
SET LOCAL ROLE authenticated;
SET LOCAL request.jwt.claims='{}';
DO $test$ BEGIN
 BEGIN
  PERFORM public.manage_manual_print_job('create','7fb9e2a0-c539-401e-aab2-182e7f1c179e',NULL,'{"kind":"色校","name":"unauthorized"}');
  RAISE EXCEPTION 'unauthenticated accepted';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
SET LOCAL request.jwt.claims='{"sub":"481920af-8b6c-423e-8302-5d6f2012b619","role":"authenticated","session_id":"dab92870-8060-43e6-bafa-2e9c9dcd00b9"}';
DO $test$
DECLARE
 v_id uuid:='7fb9e2a0-c539-401e-aab2-182e7f1c179e';
 v_unassigned uuid:='af2c20bf-f950-4d8e-bec7-5e7c363e72cc';
 v_machine uuid:='5a961ce2-36b8-41fa-98de-fef173ab68b0';
 v_data jsonb; v_updated timestamptz; v_result jsonb; v_unit uuid;
BEGIN
 IF public.check_printing_schedule_access() IS NOT TRUE THEN RAISE EXCEPTION 'synthetic session rejected'; END IF;
 v_data:=jsonb_build_object('kind','色校','name','TEST ONLY proof','count',10,'minutes',30,'paid',false,'machine_id',v_machine,'date','2026-12-14','shift','day');
 v_result:=public.manage_manual_print_job('create',v_id,NULL,v_data);
 v_updated:=(v_result->>'updated_at')::timestamptz;
 IF v_updated IS NULL THEN RAISE EXCEPTION 'missing updated_at'; END IF;
 IF (SELECT count(*) FROM public.print_items WHERE id=v_id AND manual_kind='色校' AND legacy_print_uuid IS NULL AND legacy_order_number IS NULL)<>1 THEN RAISE EXCEPTION 'item creation failed'; END IF;
 IF (SELECT count(*) FROM public.vw_schedule_blocks_with_details WHERE print_item_id=v_id AND manual_kind='色校' AND machine_id=v_machine AND block_status='assigned' AND planned_print_count=10)<>1 THEN RAISE EXCEPTION 'assigned view failed'; END IF;
 IF (SELECT count(*) FROM public.print_units WHERE print_item_id=v_id)<>1 OR (SELECT count(*) FROM public.print_item_details WHERE print_item_id=v_id)<>1 THEN RAISE EXCEPTION 'trigger duplication or details missing'; END IF;
 SELECT id INTO STRICT v_unit FROM public.print_units WHERE print_item_id=v_id;
 IF EXISTS(SELECT 1 FROM public.vw_schedule_unit_mq WHERE print_unit_id=v_unit) THEN RAISE EXCEPTION 'unpaid in MQ'; END IF;
 BEGIN
  PERFORM public.set_schedule_mq_manual('item:'||v_id::text,100);
  RAISE EXCEPTION 'unpaid MQ write accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 v_result:=public.manage_manual_print_job('create',v_id,NULL,v_data);
 IF v_result->>'replayed'<>'true' OR (SELECT count(*) FROM public.print_units WHERE print_item_id=v_id)<>1 THEN RAISE EXCEPTION 'retry not idempotent'; END IF;
 BEGIN
  PERFORM public.manage_manual_print_job('create',v_unassigned,NULL,jsonb_set(v_data,'{shift}','"night"'));
  RAISE EXCEPTION 'invalid shift accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  UPDATE public.schedule_blocks SET status='canceled' WHERE print_unit_id=v_unit;
  RAISE EXCEPTION 'generic cancellation bypass accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  DELETE FROM public.schedule_blocks WHERE print_unit_id=v_unit;
  RAISE EXCEPTION 'physical delete accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  UPDATE public.schedule_blocks SET shift_category='night' WHERE print_unit_id=v_unit;
  RAISE EXCEPTION 'invalid shift change accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  v_result:=public.manage_manual_print_job('create',v_unassigned,NULL,'{"kind":"束見本","name":"TEST ONLY sample"}');
 -- Drag/unassign uses existing authenticated block update.
 UPDATE public.schedule_blocks SET machine_id=v_machine,scheduled_date='2026-12-14',shift_category='day',status='assigned'
 WHERE print_unit_id IN (SELECT id FROM public.print_units WHERE print_item_id=v_unassigned);
 IF NOT EXISTS(SELECT 1 FROM public.vw_schedule_blocks_with_details WHERE print_item_id=v_unassigned AND block_status='assigned') THEN RAISE EXCEPTION 'existing assignment failed'; END IF;
 UPDATE public.schedule_blocks SET machine_id=NULL,scheduled_date=NULL,shift_category=NULL,status='unassigned'
 WHERE print_unit_id IN (SELECT id FROM public.print_units WHERE print_item_id=v_unassigned);
 IF (SELECT count(*) FROM public.vw_schedule_blocks_with_details WHERE print_item_id=v_unassigned AND block_status='unassigned' AND machine_id IS NULL)<>1 THEN RAISE EXCEPTION 'unassigned creation failed'; END IF;
 BEGIN
  PERFORM public.manage_manual_print_job('edit','5e969257-0e85-45f5-a021-4746261039a1',now(),'{"kind":"色校","name":"forbidden"}');
  RAISE EXCEPTION 'normal job edit accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 BEGIN
  PERFORM public.manage_manual_print_job('edit',v_id,v_updated-interval '1 second','{"kind":"色校","name":"stale"}');
  RAISE EXCEPTION 'stale edit accepted';
 EXCEPTION WHEN serialization_failure THEN NULL; END;
 v_result:=public.manage_manual_print_job('edit',v_id,v_updated,'{"kind":"色校","name":"TEST ONLY paid","count":12,"paid":true}');
 v_updated:=(v_result->>'updated_at')::timestamptz;
 IF (SELECT count(*) FROM public.vw_schedule_blocks_with_details WHERE print_item_id=v_id AND product_name='TEST ONLY paid' AND planned_print_count=12 AND machine_id=v_machine AND block_status='assigned')<>1 THEN RAISE EXCEPTION 'edit failed or changed assignment'; END IF;
 PERFORM public.set_schedule_mq_manual('item:'||v_id::text,500);
 IF (SELECT count(*) FROM public.vw_schedule_unit_mq WHERE print_unit_id=v_unit AND mq_amount=500 AND mq_is_first)<>1 THEN RAISE EXCEPTION 'paid MQ missing'; END IF;
 v_result:=public.manage_manual_print_job('edit',v_id,v_updated,'{"kind":"色校","name":"TEST ONLY linked","paid":true,"linked_order":"99999999999901"}');
 v_updated:=(v_result->>'updated_at')::timestamptz;
 IF EXISTS (SELECT 1 FROM public.vw_schedule_unit_mq WHERE print_unit_id=v_unit) OR EXISTS(SELECT 1 FROM public.print_schedule_mq WHERE mq_key='item:'||v_id::text AND manual_amount IS NOT NULL) THEN RAISE EXCEPTION 'linked MQ duplicated'; END IF;
 BEGIN
  PERFORM public.set_schedule_mq_manual('item:'||v_id::text,100);
  RAISE EXCEPTION 'linked MQ write accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 -- Completed manual work can be linked without editing its work history.
 UPDATE public.print_units SET printing_completed=true WHERE print_item_id=v_unassigned;
 PERFORM public.manage_manual_print_job('link',v_unassigned,(SELECT updated_at FROM public.print_items WHERE id=v_unassigned),'{"linked_order":"99999999999901"}');
 IF NOT EXISTS(SELECT 1 FROM public.print_items WHERE id=v_unassigned AND manual_linked_order_number='99999999999901' AND NOT manual_mq_enabled) THEN RAISE EXCEPTION 'completed link failed'; END IF;
 BEGIN
  PERFORM public.manage_manual_print_job('cancel',v_unassigned,(SELECT updated_at FROM public.print_items WHERE id=v_unassigned),'{}');
  RAISE EXCEPTION 'completed cancellation accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
 PERFORM public.manage_manual_print_job('cancel',v_id,v_updated,'{}');
 IF EXISTS(SELECT 1 FROM public.vw_schedule_blocks_with_details WHERE print_item_id=v_id) OR NOT EXISTS(SELECT 1 FROM public.print_items WHERE id=v_id AND manual_cancelled_at IS NOT NULL) THEN RAISE EXCEPTION 'cancel visibility or audit failed'; END IF;
 BEGIN
  UPDATE public.schedule_blocks SET status='assigned' WHERE print_unit_id=v_unit;
  RAISE EXCEPTION 'canceled job reactivation accepted';
 EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
RESET ROLE;
SELECT 'MANUAL_JOBS_SQL_REHEARSAL_PASS' AS result,'synthetic JWT claims; no live HTTP authentication' AS scope;
ROLLBACK;