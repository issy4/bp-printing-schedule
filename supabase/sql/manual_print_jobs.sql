-- Draft: manual print jobs. Apply only after TEST rehearsal and explicit production approval.
-- No grant of direct print_items/print_units writes; no changes to legacy import, source sync or machine master.
BEGIN;
SET LOCAL lock_timeout = '3s';
SET LOCAL statement_timeout = '60s';

ALTER TABLE public.print_items
  ADD COLUMN manual_kind text,
  ADD COLUMN manual_requester text,
  ADD COLUMN manual_estimated_minutes integer,
  ADD COLUMN manual_mq_enabled boolean NOT NULL DEFAULT false,
  ADD COLUMN manual_linked_order_number text,
  ADD COLUMN manual_created_by uuid,
  ADD COLUMN manual_updated_by uuid,
  ADD COLUMN manual_cancelled_at timestamptz,
  ADD COLUMN manual_cancelled_by uuid,
  ADD CONSTRAINT chk_manual_print_job_kind CHECK (manual_kind IS NULL OR manual_kind IN ('色校','束見本','試し刷り','サンプル制作','社内作業','その他')),
  ADD CONSTRAINT chk_manual_print_job_minutes CHECK (manual_estimated_minutes IS NULL OR manual_estimated_minutes BETWEEN 1 AND 10080),
  ADD CONSTRAINT chk_manual_print_job_isolated CHECK (manual_kind IS NULL OR (
    order_entry_id IS NULL AND source_file_id IS NULL AND legacy_print_uuid IS NULL
    AND legacy_parent_print_uuid IS NULL AND legacy_order_uuid IS NULL AND legacy_project_uuid IS NULL
    AND legacy_order_number IS NULL AND legacy_order_id IS NULL AND legacy_parent_id IS NULL
    AND legacy_project_code IS NULL AND legacy_job_no IS NULL AND legacy_delivery_date IS NULL
    AND manual_created_by IS NOT NULL AND press_count=1
    AND (manual_linked_order_number IS NULL OR NOT manual_mq_enabled)
  ));

-- Keep the current columns, legacy deletion predicates, and invoker RLS; append only manual metadata.
CREATE OR REPLACE VIEW public.vw_schedule_blocks_with_details WITH (security_invoker=true) AS
 SELECT sb.id AS block_id,
    sb.print_unit_id,
    sb.block_no,
    sb.scheduled_date,
    sb.machine_id,
    sb.shift_category,
        CASE
            WHEN sb.shift_category = 'day'::text THEN '日勤'::text
            WHEN sb.shift_category = 'night'::text THEN '夜勤'::text
            ELSE ''::text
        END AS shift_label,
        CASE
            WHEN sb.shift_category = 'day'::text THEN 1
            WHEN sb.shift_category = 'night'::text THEN 2
            ELSE 99
        END AS shift_sort_order,
    sb.sequence_no,
    sb.planned_print_count,
    sb.note AS block_note,
    sb.status AS block_status,
    sb.created_at AS block_created_at,
    sb.updated_at AS block_updated_at,
    m.machine_name,
    m.manufacturer,
    m.machine_type,
    m.sheet_group,
    m.perfecting_type,
    m.display_order,
    m.is_active AS machine_is_active,
        CASE
            WHEN m.machine_name IS NOT NULL AND sb.shift_category = 'day'::text THEN m.machine_name || ' 日勤'::text
            WHEN m.machine_name IS NOT NULL AND sb.shift_category = 'night'::text THEN m.machine_name || ' 夜勤'::text
            WHEN m.machine_name IS NOT NULL THEN m.machine_name
            ELSE ''::text
        END AS machine_shift_name,
    pu.id AS print_unit_id_ref,
    pu.print_item_id,
    pu.unit_no,
    pu.unit_name,
    pu.assigned_machine_id,
    pu.status AS unit_status,
    pu.created_at AS unit_created_at,
    pu.updated_at AS unit_updated_at,
    COALESCE(pu.printing_completed, false) AS printing_completed,
    pi.id AS print_item_id_ref,
    pi.order_entry_id,
    pi.source_file_id,
    pi.part_name,
    pi.default_machine_id,
    pi.plate_size,
    pi.color_front,
    pi.color_back,
    pi.color_note,
    pi.print_count,
    pi.press_count,
    pi.imposition,
    pi.page_count,
    pi.fold_count,
    pi.note AS print_item_note,
    pi.created_at AS print_item_created_at,
    pi.updated_at AS print_item_updated_at,
    COALESCE(pid.dtp_completed, false) AS dtp_completed,
    COALESCE(pid.paper_stacked, false) AS paper_stacked,
    COALESCE(pid.plate_completed, false) AS plate_completed,
    COALESCE(pid.pp_processed, false) AS pp_processed,
    pi.legacy_order_number AS order_number,
    pi.customer_code,
    pi.customer_name,
    pi.product_name,
    NULL::text AS sales_user_code,
    NULL::text AS order_date,
    NULL::text AS source_file_name,
    NULL::text AS source_file_url,
    NULL::text AS source_file_type,
    NULL::boolean AS source_file_is_instruction,
    NULL::text AS source_file_parsed_status,
    NULL::integer AS source_file_version_no,
    NULL::boolean AS source_file_is_latest,
    COALESCE(pid.has_special_color, false) AS has_special_color,
    sb.actual_start_at,
    sb.actual_end_at,
    sb.actual_work_minutes,
    pi.legacy_delivery_date,
    pi.manual_kind,
    pi.manual_requester,
    pi.manual_estimated_minutes,
    pi.manual_mq_enabled,
    pi.manual_linked_order_number,
    pi.manual_cancelled_at
   FROM public.schedule_blocks sb
     JOIN public.print_units pu ON pu.id = sb.print_unit_id
     JOIN public.print_items pi ON pi.id = pu.print_item_id
     LEFT JOIN public.print_item_details pid ON pid.print_item_id = pi.id
     LEFT JOIN public.machines m ON m.id = sb.machine_id
  WHERE (pi.manual_kind IS NULL OR (pi.manual_cancelled_at IS NULL AND sb.status <> 'canceled'))
    AND (pi.legacy_print_uuid IS NULL OR (EXISTS ( SELECT 1
           FROM public.prints_legacy active_child
          WHERE active_child.row_uuid = pi.legacy_print_uuid AND active_child.source_deleted_at IS NULL AND (active_child.parent_id IS NULL OR (EXISTS ( SELECT 1
                   FROM public.prints_legacy active_parent
                  WHERE active_parent.print_id = active_child.parent_id AND active_parent.source_deleted_at IS NULL))))));
CREATE OR REPLACE VIEW public.vw_schedule_unit_mq WITH (security_invoker=true) AS
 WITH ranked_units AS (
         SELECT pu.id AS print_unit_id,
                CASE
                    WHEN pi.legacy_parent_id IS NOT NULL THEN 'legacy:'::text || pi.legacy_parent_id
                    ELSE 'item:'::text || pi.id::text
                END AS mq_key,
            row_number() OVER (PARTITION BY (
                CASE
                    WHEN pi.legacy_parent_id IS NOT NULL THEN 'legacy:'::text || pi.legacy_parent_id
                    ELSE 'item:'::text || pi.id::text
                END) ORDER BY (
                CASE
                    WHEN btrim(pi.legacy_job_no) ~ '^[0-9]+$'::text THEN btrim(pi.legacy_job_no)::numeric
                    ELSE NULL::numeric
                END), pi.legacy_job_no, pi.id, pu.unit_no, pu.id) AS row_rank
           FROM public.print_units pu
             JOIN public.print_items pi ON pi.id = pu.print_item_id
          WHERE (pi.manual_kind IS NULL OR (pi.manual_mq_enabled AND pi.manual_linked_order_number IS NULL AND pi.manual_cancelled_at IS NULL))
            AND (pi.legacy_print_uuid IS NULL OR (EXISTS ( SELECT 1
                   FROM public.prints_legacy active_child
                  WHERE active_child.row_uuid = pi.legacy_print_uuid AND active_child.source_deleted_at IS NULL AND (active_child.parent_id IS NULL OR (EXISTS ( SELECT 1
                           FROM public.prints_legacy active_parent
                          WHERE active_parent.print_id = active_child.parent_id AND active_parent.source_deleted_at IS NULL))))))
        )
 SELECT ranked_units.print_unit_id,
    ranked_units.mq_key,
    ranked_units.row_rank = 1 AS mq_is_first,
        CASE
            WHEN ranked_units.row_rank = 1 THEN COALESCE(m.manual_amount, m.source_amount)
            ELSE NULL::bigint
        END AS mq_amount,
        CASE
            WHEN ranked_units.row_rank <> 1 THEN 'not_first'::text
            WHEN m.manual_amount IS NOT NULL THEN 'manual'::text
            WHEN m.source_amount IS NOT NULL THEN 'source'::text
            ELSE 'missing'::text
        END AS mq_origin
   FROM ranked_units
     LEFT JOIN public.print_schedule_mq m ON m.mq_key = ranked_units.mq_key;

-- Existing setter: block MQ edits to unpaid, linked or canceled manual jobs.
CREATE OR REPLACE FUNCTION public.set_schedule_mq_manual(p_mq_key text, p_amount bigint)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_result public.print_schedule_mq%ROWTYPE;
  v_exists boolean;
BEGIN
  IF auth.uid() IS NULL
     OR NOT COALESCE(public.check_printing_schedule_access(), false) THEN
    RAISE EXCEPTION 'ERP印刷スケジュールの利用権限がありません'
      USING ERRCODE = '42501';
  END IF;

  IF p_mq_key IS NULL
     OR p_mq_key !~ '^(legacy:[0-9]+|item:[0-9a-fA-F-]{36})$' THEN
    RAISE EXCEPTION 'MQ対象キーが不正です' USING ERRCODE = '22023';
  END IF;

  IF p_amount IS NOT NULL AND (p_amount < 0 OR p_amount > 999999999999) THEN
    RAISE EXCEPTION 'MQは0～999999999999の整数で入力してください'
      USING ERRCODE = '22023';
  END IF;

  IF p_mq_key LIKE 'legacy:%' THEN
    SELECT EXISTS(
      SELECT 1 FROM public.print_items pi
      WHERE pi.legacy_parent_id = substring(p_mq_key FROM 8)
    ) INTO v_exists;
  ELSE
    -- Serialize item MQ changes with manual job edit/cancel. Existing non-manual items keep their behavior.
    PERFORM 1 FROM public.print_items pi
      WHERE pi.id = substring(p_mq_key FROM 6)::uuid
        AND pi.legacy_parent_id IS NULL
        AND (pi.manual_kind IS NULL OR (
          pi.manual_mq_enabled AND pi.manual_linked_order_number IS NULL AND pi.manual_cancelled_at IS NULL
          AND EXISTS (SELECT 1 FROM public.print_units pu JOIN public.schedule_blocks sb ON sb.print_unit_id=pu.id
                      WHERE pu.print_item_id=pi.id AND sb.status <> 'canceled')
        ))
      FOR UPDATE OF pi;
    v_exists := FOUND;
  END IF;

  IF NOT v_exists THEN
    RAISE EXCEPTION 'MQの対象となる印刷指示が存在しません'
      USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.print_schedule_mq (
    mq_key, manual_amount, manual_updated_by, manual_updated_at, updated_at
  ) VALUES (
    p_mq_key, p_amount, auth.uid(), now(), now()
  )
  ON CONFLICT (mq_key) DO UPDATE
    SET manual_amount = EXCLUDED.manual_amount,
        manual_updated_by = EXCLUDED.manual_updated_by,
        manual_updated_at = EXCLUDED.manual_updated_at,
        updated_at = now()
  RETURNING * INTO v_result;

  RETURN jsonb_build_object(
    'mq_key', v_result.mq_key,
    'amount', COALESCE(v_result.manual_amount, v_result.source_amount),
    'origin', CASE
      WHEN v_result.manual_amount IS NOT NULL THEN 'manual'
      WHEN v_result.source_amount IS NOT NULL THEN 'source'
      ELSE 'missing'
    END
  );
END;
$function$;
REVOKE ALL ON FUNCTION public.set_schedule_mq_manual(text,bigint) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_schedule_mq_manual(text,bigint) TO authenticated;

-- Internal privileged helper: exposed only through an invoker RPC; check real ERP session in DB.
CREATE FUNCTION schedule_security.manage_manual_print_job(
  p_action text, p_item_id uuid, p_expected_updated_at timestamptz, p_payload jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=''
AS $fn$
DECLARE
  v_actor uuid := auth.uid();
  v_item public.print_items%ROWTYPE;
  v_unit public.print_units%ROWTYPE;
  v_block public.schedule_blocks%ROWTYPE;
  v_kind text; v_name text; v_customer text; v_requester text;
  v_size text; v_note text; v_link text;
  v_front integer; v_back integer; v_count integer; v_minutes integer;
  v_paid boolean; v_machine uuid; v_date date; v_shift text;
  v_status text;
BEGIN
  IF v_actor IS NULL OR public.check_printing_schedule_access() IS NOT TRUE THEN
    RAISE EXCEPTION 'ERP印刷スケジュールの利用権限がありません' USING ERRCODE='42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('create','edit','cancel','link') OR p_item_id IS NULL
     OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION '入力形式が不正です' USING ERRCODE='22023';
  END IF;
  -- Serialize retries on the same client-generated UUID, including before insertion.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_item_id::text,17));
  SELECT * INTO v_item FROM public.print_items WHERE id=p_item_id FOR UPDATE;
  IF FOUND THEN
    IF v_item.manual_kind IS NULL OR v_item.legacy_print_uuid IS NOT NULL OR v_item.order_entry_id IS NOT NULL THEN
      RAISE EXCEPTION '手動案件ではありません' USING ERRCODE='22023';
    END IF;
    IF p_action='create' THEN
      IF v_item.manual_created_by IS DISTINCT FROM v_actor OR v_item.manual_cancelled_at IS NOT NULL THEN
        RAISE EXCEPTION '登録IDが既に使用されています' USING ERRCODE='22023';
      END IF;
      RETURN jsonb_build_object('item_id',v_item.id,'updated_at',v_item.updated_at,'replayed',true);
    END IF;
    IF v_item.manual_cancelled_at IS NOT NULL OR v_item.updated_at IS DISTINCT FROM p_expected_updated_at THEN
      RAISE EXCEPTION '案件が変更されています。画面を再読み込みしてください' USING ERRCODE='40001';
    END IF;
    SELECT * INTO STRICT v_unit FROM public.print_units WHERE print_item_id=p_item_id AND unit_no=1 FOR UPDATE;
    SELECT * INTO STRICT v_block FROM public.schedule_blocks WHERE print_unit_id=v_unit.id AND block_no=1 FOR UPDATE;
    IF v_block.status='canceled' OR (p_action<>'link' AND (
       v_unit.printing_completed OR v_unit.status='completed' OR v_block.status='completed'
       OR v_block.actual_start_at IS NOT NULL OR v_block.actual_end_at IS NOT NULL
       OR COALESCE(v_block.actual_work_minutes,0)>0)) THEN
      RAISE EXCEPTION '作業開始済み・完了済み・取消済みの案件は編集や取消ができません' USING ERRCODE='22023';
    END IF;
  ELSIF p_action<>'create' THEN
    RAISE EXCEPTION '手動案件が見つかりません' USING ERRCODE='22023';
  END IF;

  -- A completed proof may later become part of a formal order. Link only, without changing its work record.
  IF p_action='link' THEN
    IF NOT (p_payload ? 'linked_order') OR (p_payload - 'linked_order') <> '{}'::jsonb
       OR jsonb_typeof(p_payload->'linked_order') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION '関連受注番号を指定してください' USING ERRCODE='22023';
    END IF;
    v_link:=nullif(btrim(p_payload->>'linked_order'),'');
    IF v_link IS NULL OR v_link !~ '^[0-9]{1,20}
    IF p_payload <> '{}'::jsonb THEN RAISE EXCEPTION '取消入力が不正です' USING ERRCODE='22023'; END IF;
    UPDATE public.print_items SET manual_cancelled_at=now(),manual_cancelled_by=v_actor,manual_updated_by=v_actor
      WHERE id=p_item_id RETURNING * INTO v_item;
    -- Preserve previous date/machine in the canceled block for audit; view hides canceled manual jobs.
    UPDATE public.schedule_blocks SET status='canceled',updated_at=now() WHERE id=v_block.id;
    RETURN jsonb_build_object('item_id',p_item_id,'updated_at',v_item.updated_at,'canceled',true);
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_payload) k(key) WHERE k.key NOT IN
       ('kind','name','customer','requester','size','note','front','back','count','minutes','paid','linked_order','machine_id','date','shift'))
     OR EXISTS (SELECT 1 FROM jsonb_each(p_payload) kv(key,value)
       WHERE kv.value <> 'null'::jsonb AND CASE
         WHEN kv.key IN ('front','back','count','minutes') THEN jsonb_typeof(kv.value)<>'number' OR kv.value::text !~ '^[0-9]+$'
         WHEN kv.key='paid' THEN jsonb_typeof(kv.value)<>'boolean'
         ELSE jsonb_typeof(kv.value)<>'string' END)
     OR (p_action='edit' AND p_payload ?| ARRAY['machine_id','date','shift']) THEN
    RAISE EXCEPTION '入力項目が不正です' USING ERRCODE='22023';
  END IF;
  v_kind:=nullif(btrim(p_payload->>'kind'),'');
  v_name:=nullif(btrim(p_payload->>'name'),'');
  v_customer:=nullif(btrim(p_payload->>'customer'),'');
  v_requester:=nullif(btrim(p_payload->>'requester'),'');
  v_size:=nullif(btrim(p_payload->>'size'),'');
  v_note:=nullif(btrim(p_payload->>'note'),'');
  v_link:=nullif(btrim(p_payload->>'linked_order'),'');
  v_front:=(p_payload->>'front')::integer; v_back:=(p_payload->>'back')::integer;
  v_count:=(p_payload->>'count')::integer; v_minutes:=(p_payload->>'minutes')::integer;
  v_paid:=COALESCE((p_payload->>'paid')::boolean,false);
  IF v_kind IS NULL OR v_kind NOT IN ('色校','束見本','試し刷り','サンプル制作','社内作業','その他')
     OR v_name IS NULL OR length(v_name)>200 OR length(v_customer)>120 OR length(v_requester)>100
     OR length(v_size)>100 OR length(v_note)>1000
     OR v_front NOT BETWEEN 0 AND 20 OR v_back NOT BETWEEN 0 AND 20
     OR v_count NOT BETWEEN 1 AND 100000000 OR v_minutes NOT BETWEEN 1 AND 10080 THEN
    RAISE EXCEPTION '作業区分・品名・数値・文字数を確認してください' USING ERRCODE='22023';
  END IF;
  IF v_link IS NOT NULL THEN
    IF v_link !~ '^[0-9]{1,20}$' OR NOT EXISTS (SELECT 1 FROM public.projects_legacy WHERE order_code=v_link) THEN
      RAISE EXCEPTION '関連受注番号が見つかりません' USING ERRCODE='22023';
    END IF;
    -- A manual job linked to the formal order is never counted twice.
    v_paid:=false;
  END IF;

  IF p_action='create' THEN
    v_machine:=nullif(p_payload->>'machine_id','')::uuid;
    IF nullif(p_payload->>'date','') IS NOT NULL AND (p_payload->>'date') !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION '予定日が不正です' USING ERRCODE='22023';
    END IF;
    v_date:=nullif(p_payload->>'date','')::date; v_shift:=nullif(p_payload->>'shift','');
    IF (v_machine IS NULL) <> (v_date IS NULL) OR (v_machine IS NULL AND v_shift IS NOT NULL)
       OR (v_machine IS NOT NULL AND (v_shift IS NULL OR v_shift NOT IN ('day','night'))) THEN
      RAISE EXCEPTION '機械・予定日・勤務区分を一緒に指定してください' USING ERRCODE='22023';
    END IF;
    IF v_machine IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.machines m WHERE m.id=v_machine AND m.is_active
       AND ((v_shift='day' AND m.day_shift_enabled) OR (v_shift='night' AND m.night_shift_enabled))) THEN
      RAISE EXCEPTION '指定した印刷機・勤務区分を利用できません' USING ERRCODE='22023';
    END IF;
    v_status:=CASE WHEN v_machine IS NULL THEN 'unassigned' ELSE 'assigned' END;
    INSERT INTO public.print_items(id,part_name,product_name,customer_name,plate_size,color_front,color_back,print_count,press_count,note,
      manual_kind,manual_requester,manual_estimated_minutes,manual_mq_enabled,manual_linked_order_number,manual_created_by,manual_updated_by)
    VALUES(p_item_id,v_kind,v_name,v_customer,v_size,v_front,v_back,v_count,1,v_note,
      v_kind,v_requester,v_minutes,v_paid,v_link,v_actor,v_actor) RETURNING * INTO v_item;
    -- Existing triggers create exactly one unit and block; do not duplicate them.
    INSERT INTO public.print_item_details(print_item_id,dtp_completed,paper_stacked,plate_completed,pp_processed,printing_completed)
      VALUES(p_item_id,false,false,false,false,false);
    SELECT * INTO STRICT v_unit FROM public.print_units WHERE print_item_id=p_item_id AND unit_no=1 FOR UPDATE;
    SELECT * INTO STRICT v_block FROM public.schedule_blocks WHERE print_unit_id=v_unit.id AND block_no=1 FOR UPDATE;
    UPDATE public.print_units SET assigned_machine_id=v_machine,status=v_status WHERE id=v_unit.id;
    UPDATE public.schedule_blocks SET machine_id=v_machine,scheduled_date=v_date,shift_category=v_shift,
      status=v_status,planned_print_count=v_count,note=v_note,updated_at=now() WHERE id=v_block.id;
  ELSE
    UPDATE public.print_items SET part_name=v_kind,product_name=v_name,customer_name=v_customer,plate_size=v_size,
      color_front=v_front,color_back=v_back,print_count=v_count,note=v_note,manual_kind=v_kind,manual_requester=v_requester,
      manual_estimated_minutes=v_minutes,manual_mq_enabled=v_paid,manual_linked_order_number=v_link,manual_updated_by=v_actor
      WHERE id=p_item_id RETURNING * INTO v_item;
    UPDATE public.print_units SET unit_name=v_kind||'-1' WHERE id=v_unit.id;
    UPDATE public.schedule_blocks SET planned_print_count=v_count,note=v_note,updated_at=now() WHERE id=v_block.id;
    IF NOT v_paid THEN
      UPDATE public.print_schedule_mq SET manual_amount=NULL,manual_updated_by=v_actor,manual_updated_at=now(),updated_at=now()
        WHERE mq_key='item:'||p_item_id::text AND manual_amount IS NOT NULL;
    END IF;
  END IF;
  RETURN jsonb_build_object('item_id',p_item_id,'updated_at',v_item.updated_at,'block_id',v_block.id,'replayed',false);
END;
$fn$;

REVOKE ALL ON FUNCTION schedule_security.manage_manual_print_job(text,uuid,timestamptz,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION schedule_security.manage_manual_print_job(text,uuid,timestamptz,jsonb) TO authenticated;
CREATE FUNCTION public.manage_manual_print_job(p_action text,p_item_id uuid,p_expected_updated_at timestamptz,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $rpc$ SELECT schedule_security.manage_manual_print_job(p_action,p_item_id,p_expected_updated_at,p_payload); $rpc$;
REVOKE ALL ON FUNCTION public.manage_manual_print_job(text,uuid,timestamptz,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_manual_print_job(text,uuid,timestamptz,jsonb) TO authenticated;

COMMIT;
 OR NOT EXISTS (SELECT 1 FROM public.projects_legacy WHERE order_code=v_link) THEN
      RAISE EXCEPTION '関連受注番号が見つかりません' USING ERRCODE='22023';
    END IF;
    UPDATE public.print_items SET manual_linked_order_number=v_link,manual_mq_enabled=false,manual_updated_by=v_actor
      WHERE id=p_item_id RETURNING * INTO v_item;
    UPDATE public.print_schedule_mq SET manual_amount=NULL,manual_updated_by=v_actor,manual_updated_at=now(),updated_at=now()
      WHERE mq_key='item:'||p_item_id::text AND manual_amount IS NOT NULL;
    RETURN jsonb_build_object('item_id',p_item_id,'updated_at',v_item.updated_at,'linked_order',v_link);
  END IF;

  IF p_action='cancel' THEN
    IF p_payload <> '{}'::jsonb THEN RAISE EXCEPTION '取消入力が不正です' USING ERRCODE='22023'; END IF;
    UPDATE public.print_items SET manual_cancelled_at=now(),manual_cancelled_by=v_actor,manual_updated_by=v_actor
      WHERE id=p_item_id RETURNING * INTO v_item;
    -- Preserve previous date/machine in the canceled block for audit; view hides canceled manual jobs.
    UPDATE public.schedule_blocks SET status='canceled',updated_at=now() WHERE id=v_block.id;
    RETURN jsonb_build_object('item_id',p_item_id,'updated_at',v_item.updated_at,'canceled',true);
  END IF;

  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_payload) k(key) WHERE k.key NOT IN
       ('kind','name','customer','requester','size','note','front','back','count','minutes','paid','linked_order','machine_id','date','shift'))
     OR EXISTS (SELECT 1 FROM jsonb_each(p_payload) kv(key,value)
       WHERE kv.value <> 'null'::jsonb AND CASE
         WHEN kv.key IN ('front','back','count','minutes') THEN jsonb_typeof(kv.value)<>'number' OR kv.value::text !~ '^[0-9]+$'
         WHEN kv.key='paid' THEN jsonb_typeof(kv.value)<>'boolean'
         ELSE jsonb_typeof(kv.value)<>'string' END)
     OR (p_action='edit' AND p_payload ?| ARRAY['machine_id','date','shift']) THEN
    RAISE EXCEPTION '入力項目が不正です' USING ERRCODE='22023';
  END IF;
  v_kind:=nullif(btrim(p_payload->>'kind'),'');
  v_name:=nullif(btrim(p_payload->>'name'),'');
  v_customer:=nullif(btrim(p_payload->>'customer'),'');
  v_requester:=nullif(btrim(p_payload->>'requester'),'');
  v_size:=nullif(btrim(p_payload->>'size'),'');
  v_note:=nullif(btrim(p_payload->>'note'),'');
  v_link:=nullif(btrim(p_payload->>'linked_order'),'');
  v_front:=(p_payload->>'front')::integer; v_back:=(p_payload->>'back')::integer;
  v_count:=(p_payload->>'count')::integer; v_minutes:=(p_payload->>'minutes')::integer;
  v_paid:=COALESCE((p_payload->>'paid')::boolean,false);
  IF v_kind IS NULL OR v_kind NOT IN ('色校','束見本','試し刷り','サンプル制作','社内作業','その他')
     OR v_name IS NULL OR length(v_name)>200 OR length(v_customer)>120 OR length(v_requester)>100
     OR length(v_size)>100 OR length(v_note)>1000
     OR v_front NOT BETWEEN 0 AND 20 OR v_back NOT BETWEEN 0 AND 20
     OR v_count NOT BETWEEN 1 AND 100000000 OR v_minutes NOT BETWEEN 1 AND 10080 THEN
    RAISE EXCEPTION '作業区分・品名・数値・文字数を確認してください' USING ERRCODE='22023';
  END IF;
  IF v_link IS NOT NULL THEN
    IF v_link !~ '^[0-9]{1,20}$' OR NOT EXISTS (SELECT 1 FROM public.projects_legacy WHERE order_code=v_link) THEN
      RAISE EXCEPTION '関連受注番号が見つかりません' USING ERRCODE='22023';
    END IF;
    -- A manual job linked to the formal order is never counted twice.
    v_paid:=false;
  END IF;

  IF p_action='create' THEN
    v_machine:=nullif(p_payload->>'machine_id','')::uuid;
    IF nullif(p_payload->>'date','') IS NOT NULL AND (p_payload->>'date') !~ '^\d{4}-\d{2}-\d{2}$' THEN
      RAISE EXCEPTION '予定日が不正です' USING ERRCODE='22023';
    END IF;
    v_date:=nullif(p_payload->>'date','')::date; v_shift:=nullif(p_payload->>'shift','');
    IF (v_machine IS NULL) <> (v_date IS NULL) OR (v_machine IS NULL AND v_shift IS NOT NULL)
       OR (v_machine IS NOT NULL AND (v_shift IS NULL OR v_shift NOT IN ('day','night'))) THEN
      RAISE EXCEPTION '機械・予定日・勤務区分を一緒に指定してください' USING ERRCODE='22023';
    END IF;
    IF v_machine IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.machines m WHERE m.id=v_machine AND m.is_active
       AND ((v_shift='day' AND m.day_shift_enabled) OR (v_shift='night' AND m.night_shift_enabled))) THEN
      RAISE EXCEPTION '指定した印刷機・勤務区分を利用できません' USING ERRCODE='22023';
    END IF;
    v_status:=CASE WHEN v_machine IS NULL THEN 'unassigned' ELSE 'assigned' END;
    INSERT INTO public.print_items(id,part_name,product_name,customer_name,plate_size,color_front,color_back,print_count,press_count,note,
      manual_kind,manual_requester,manual_estimated_minutes,manual_mq_enabled,manual_linked_order_number,manual_created_by,manual_updated_by)
    VALUES(p_item_id,v_kind,v_name,v_customer,v_size,v_front,v_back,v_count,1,v_note,
      v_kind,v_requester,v_minutes,v_paid,v_link,v_actor,v_actor) RETURNING * INTO v_item;
    -- Existing triggers create exactly one unit and block; do not duplicate them.
    INSERT INTO public.print_item_details(print_item_id,dtp_completed,paper_stacked,plate_completed,pp_processed,printing_completed)
      VALUES(p_item_id,false,false,false,false,false);
    SELECT * INTO STRICT v_unit FROM public.print_units WHERE print_item_id=p_item_id AND unit_no=1 FOR UPDATE;
    SELECT * INTO STRICT v_block FROM public.schedule_blocks WHERE print_unit_id=v_unit.id AND block_no=1 FOR UPDATE;
    UPDATE public.print_units SET assigned_machine_id=v_machine,status=v_status WHERE id=v_unit.id;
    UPDATE public.schedule_blocks SET machine_id=v_machine,scheduled_date=v_date,shift_category=v_shift,
      status=v_status,planned_print_count=v_count,note=v_note,updated_at=now() WHERE id=v_block.id;
  ELSE
    UPDATE public.print_items SET part_name=v_kind,product_name=v_name,customer_name=v_customer,plate_size=v_size,
      color_front=v_front,color_back=v_back,print_count=v_count,note=v_note,manual_kind=v_kind,manual_requester=v_requester,
      manual_estimated_minutes=v_minutes,manual_mq_enabled=v_paid,manual_linked_order_number=v_link,manual_updated_by=v_actor
      WHERE id=p_item_id RETURNING * INTO v_item;
    UPDATE public.print_units SET unit_name=v_kind||'-1' WHERE id=v_unit.id;
    UPDATE public.schedule_blocks SET planned_print_count=v_count,note=v_note,updated_at=now() WHERE id=v_block.id;
    IF NOT v_paid THEN
      UPDATE public.print_schedule_mq SET manual_amount=NULL,manual_updated_by=v_actor,manual_updated_at=now(),updated_at=now()
        WHERE mq_key='item:'||p_item_id::text AND manual_amount IS NOT NULL;
    END IF;
  END IF;
  RETURN jsonb_build_object('item_id',p_item_id,'updated_at',v_item.updated_at,'block_id',v_block.id,'replayed',false);
END;
$fn$;

REVOKE ALL ON FUNCTION schedule_security.manage_manual_print_job(text,uuid,timestamptz,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION schedule_security.manage_manual_print_job(text,uuid,timestamptz,jsonb) TO authenticated;
CREATE FUNCTION public.manage_manual_print_job(p_action text,p_item_id uuid,p_expected_updated_at timestamptz,p_payload jsonb)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path=''
AS $rpc$ SELECT schedule_security.manage_manual_print_job(p_action,p_item_id,p_expected_updated_at,p_payload); $rpc$;
REVOKE ALL ON FUNCTION public.manage_manual_print_job(text,uuid,timestamptz,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.manage_manual_print_job(text,uuid,timestamptz,jsonb) TO authenticated;

-- Protect the manual cancellation record and single-block invariant even via the existing generic block APIs.
CREATE FUNCTION schedule_security.guard_manual_print_block()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=''
AS $guard$
DECLARE
  v_old_item public.print_items%ROWTYPE;
  v_new_item public.print_items%ROWTYPE;
BEGIN
  IF TG_OP<>'INSERT' THEN
    SELECT pi.* INTO v_old_item FROM public.print_items pi JOIN public.print_units pu ON pu.print_item_id=pi.id WHERE pu.id=OLD.print_unit_id;
    IF v_old_item.manual_kind IS NOT NULL THEN
      IF TG_OP='DELETE' THEN RAISE EXCEPTION '手動案件は専用の取消処理を使用してください' USING ERRCODE='22023'; END IF;
      IF NEW.print_unit_id IS DISTINCT FROM OLD.print_unit_id OR NEW.block_no IS DISTINCT FROM OLD.block_no
         OR OLD.status='canceled' THEN
        RAISE EXCEPTION '手動案件の識別子・取消済み予定は変更できません' USING ERRCODE='22023';
      END IF;
    END IF;
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  SELECT pi.* INTO v_new_item FROM public.print_items pi JOIN public.print_units pu ON pu.print_item_id=pi.id WHERE pu.id=NEW.print_unit_id;
  IF v_new_item.manual_kind IS NULL THEN RETURN NEW; END IF;
  IF NEW.block_no<>1 OR (TG_OP='UPDATE' AND OLD.print_unit_id IS DISTINCT FROM NEW.print_unit_id) THEN
    RAISE EXCEPTION '手動案件は1件1印刷予定です' USING ERRCODE='22023';
  END IF;
  IF NEW.status='canceled' THEN
    IF v_new_item.manual_cancelled_at IS NULL THEN RAISE EXCEPTION '手動案件は専用の取消処理を使用してください' USING ERRCODE='22023'; END IF;
    RETURN NEW;
  END IF;
  IF v_new_item.manual_cancelled_at IS NOT NULL THEN RAISE EXCEPTION '取消済み手動案件です' USING ERRCODE='22023'; END IF;
  IF NEW.machine_id IS NOT NULL AND (NEW.scheduled_date IS NULL OR NEW.shift_category IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.machines m WHERE m.id=NEW.machine_id AND m.is_active
      AND ((NEW.shift_category='day' AND m.day_shift_enabled) OR (NEW.shift_category='night' AND m.night_shift_enabled)))) THEN
    RAISE EXCEPTION '手動案件の割当先が不正です' USING ERRCODE='22023';
  END IF;
  IF NEW.machine_id IS NULL AND (NEW.scheduled_date IS NOT NULL OR NEW.shift_category IS NOT NULL) THEN
    RAISE EXCEPTION '機械・予定日・勤務区分を一緒に指定してください' USING ERRCODE='22023';
  END IF;
  RETURN NEW;
END;
$guard$;
REVOKE ALL ON FUNCTION schedule_security.guard_manual_print_block() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER trg_guard_manual_print_block BEFORE INSERT OR UPDATE OR DELETE ON public.schedule_blocks
FOR EACH ROW EXECUTE FUNCTION schedule_security.guard_manual_print_block();

COMMIT;
