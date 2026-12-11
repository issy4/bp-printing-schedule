-- LOCAL FIXTURE ONLY: schema subset from bp-erp-pro-test; no cloud data.
-- Never execute on a hosted Supabase instance.
-- The runner checks loopback URLs, a dedicated Docker container and a fresh local schema.
BEGIN;
SET LOCAL search_path=public,extensions;
DO $guard$ BEGIN
 IF EXISTS(SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace AND relname IN ('users','machines','print_items','schedule_blocks','print_units')) THEN
   RAISE EXCEPTION 'Not an empty local fixture database';
 END IF;
END $guard$;
CREATE SCHEMA schedule_security;
-- Minimal empty FK targets only; unrelated ERP behavior is not simulated.
CREATE TABLE public.departments(id uuid PRIMARY KEY);
CREATE TABLE public.positions(id uuid PRIMARY KEY);
CREATE TABLE public.order_entries(id uuid PRIMARY KEY);
CREATE TABLE public.order_entry_files(id uuid PRIMARY KEY);

CREATE TABLE public."users" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "name" character varying NOT NULL,
  "email" text,
  "employee_number" character varying,
  "department_id" uuid,
  "position_id" uuid,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "role" character varying DEFAULT 'user'::character varying NOT NULL,
  "can_use_anything_analysis" boolean DEFAULT true,
  "auth_user_id" uuid,
  "start_date" date,
  "end_date" date,
  "user_code" text,
  "is_active" boolean DEFAULT true,
  "name_kana" text,
  "notification_enabled" boolean DEFAULT false NOT NULL,
  "is_sales_user" boolean DEFAULT false NOT NULL,
  CONSTRAINT "users_auth_user_id_uniq" UNIQUE (auth_user_id),
  CONSTRAINT "users_email_unique" UNIQUE (email),
  CONSTRAINT "users_pkey" PRIMARY KEY (id),
  CONSTRAINT "users_user_code_unique" UNIQUE (user_code)
);

CREATE TABLE public."machines" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "machine_name" text NOT NULL,
  "manufacturer" text,
  "standard_speed" integer,
  "is_active" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now(),
  "updated_at" timestamp with time zone DEFAULT now(),
  "machine_type" text,
  "sheet_group" text,
  "perfecting_type" text,
  "display_order" integer DEFAULT 0 NOT NULL,
  "day_shift_enabled" boolean DEFAULT true NOT NULL,
  "night_shift_enabled" boolean DEFAULT true NOT NULL,
  "legacy_printer_name" text,
  "max_colors_front" integer,
  "max_colors_back" integer,
  "max_sheet_width_mm" numeric,
  "max_sheet_height_mm" numeric,
  "min_sheet_width_mm" numeric,
  "min_sheet_height_mm" numeric,
  "model" text,
  CONSTRAINT "chk_machine_type" CHECK ((machine_type = ANY (ARRAY['sheetfed'::text, 'web'::text, 'digital'::text]))),
  CONSTRAINT "chk_perfecting_type" CHECK (((perfecting_type IS NULL) OR (perfecting_type = ANY (ARRAY['normal'::text, 'reverse'::text, 'duplex'::text])))),
  CONSTRAINT "chk_sheet_group" CHECK (((sheet_group = ANY (ARRAY['A全'::text, 'A半'::text, '菊全'::text, '菊半'::text, '四六全'::text, '四六半'::text, 'A輪転'::text, 'B輪転'::text, 'B全'::text, 'B半'::text])) OR (sheet_group IS NULL))),
  CONSTRAINT "machines_pkey" PRIMARY KEY (id)
);

CREATE TABLE public."prints_legacy" (
  "row_uuid" uuid DEFAULT gen_random_uuid() NOT NULL,
  "print_id" text,
  "order_id" text,
  "order_uuid" uuid,
  "job_no" text,
  "sequence" text,
  "parts" text,
  "printer" text,
  "plate_type" text,
  "color_cnt1" text,
  "color_cnt2" text,
  "color_design" text,
  "page_cnt" text,
  "page_fold" text,
  "pagination" text,
  "total_cnt" text,
  "unit_cnt" text,
  "scheduled_start_date" text,
  "scheduled_end_date" text,
  "create_id" text,
  "create_date" text,
  "update_id" text,
  "update_date" text,
  "printer_type" text,
  "feature" text,
  "parent_id" text,
  "parent_uuid" uuid,
  "parts_master_uuid" uuid,
  "plate_type_master_uuid" uuid,
  "parts_wideuse_uuid" uuid,
  "source_deleted_at" timestamp with time zone,
  CONSTRAINT "prints_legacy_pkey" PRIMARY KEY (row_uuid)
);

CREATE TABLE public."projects_legacy" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "project_code" text NOT NULL,
  "customer_code" text NOT NULL,
  "customer_id" uuid,
  "sales_user_code" text,
  "sales_user_id" uuid,
  "estimate_id" text,
  "estimate_code" text,
  "order_id" text,
  "order_code" text,
  "project_name" text NOT NULL,
  "project_status" text NOT NULL,
  "classification_id" text,
  "section_code_id" text,
  "product_class_id" text,
  "create_date" timestamp with time zone DEFAULT now() NOT NULL,
  "create_user_id" uuid,
  "create_user_code" text NOT NULL,
  "update_date" timestamp with time zone DEFAULT now() NOT NULL,
  "update_user_id" uuid,
  "update_user_code" text,
  "project_id" text,
  "updated_at" timestamp with time zone,
  "amount" bigint,
  "subamount" bigint,
  "total_cost" bigint,
  "delivery_date" date,
  "quantity" text,
  "attachment_url" text,
  "attachment_urls" jsonb,
  CONSTRAINT "projects_legacy_project_id_key" UNIQUE (project_id),
  CONSTRAINT "projects_pkey" PRIMARY KEY (id),
  CONSTRAINT "projects_project_code_key" UNIQUE (project_code)
);

CREATE TABLE public."print_items" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "order_entry_id" uuid,
  "source_file_id" uuid,
  "part_name" text NOT NULL,
  "default_machine_id" uuid,
  "plate_size" text,
  "color_front" integer,
  "color_back" integer,
  "color_note" text,
  "print_count" integer,
  "press_count" integer DEFAULT 1 NOT NULL,
  "imposition" text,
  "page_count" integer,
  "fold_count" integer,
  "note" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "legacy_print_uuid" uuid,
  "legacy_parent_print_uuid" uuid,
  "legacy_order_uuid" uuid,
  "legacy_project_uuid" uuid,
  "legacy_order_number" text,
  "legacy_project_code" text,
  "product_name" text,
  "customer_code" text,
  "legacy_order_id" text,
  "customer_name" text,
  "legacy_job_no" text,
  "legacy_parent_id" text,
  "legacy_delivery_date" timestamp with time zone,
  CONSTRAINT "chk_print_items_color_back" CHECK (((color_back IS NULL) OR (color_back >= 0))),
  CONSTRAINT "chk_print_items_color_front" CHECK (((color_front IS NULL) OR (color_front >= 0))),
  CONSTRAINT "chk_print_items_fold_count" CHECK (((fold_count IS NULL) OR (fold_count >= 0))),
  CONSTRAINT "chk_print_items_page_count" CHECK (((page_count IS NULL) OR (page_count >= 0))),
  CONSTRAINT "chk_print_items_press_count" CHECK ((press_count >= 1)),
  CONSTRAINT "chk_print_items_print_count" CHECK (((print_count IS NULL) OR (print_count >= 0))),
  CONSTRAINT "print_items_pkey" PRIMARY KEY (id)
);

CREATE TABLE public."print_item_details" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "print_item_id" uuid NOT NULL,
  "dtp_completed" boolean DEFAULT false NOT NULL,
  "paper_stacked" boolean DEFAULT false NOT NULL,
  "plate_completed" boolean DEFAULT false NOT NULL,
  "pp_processed" boolean DEFAULT false NOT NULL,
  "printing_completed" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "has_special_color" boolean DEFAULT false NOT NULL,
  CONSTRAINT "print_item_details_pkey" PRIMARY KEY (id),
  CONSTRAINT "print_item_details_print_item_id_key" UNIQUE (print_item_id)
);

CREATE TABLE public."print_units" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "print_item_id" uuid NOT NULL,
  "unit_no" integer NOT NULL,
  "unit_name" text NOT NULL,
  "assigned_machine_id" uuid,
  "status" text DEFAULT 'unassigned'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "printing_completed" boolean DEFAULT false NOT NULL,
  CONSTRAINT "chk_print_units_unit_no" CHECK ((unit_no >= 1)),
  CONSTRAINT "print_units_pkey" PRIMARY KEY (id),
  CONSTRAINT "print_units_print_item_id_unit_name_key" UNIQUE (print_item_id, unit_name),
  CONSTRAINT "print_units_print_item_id_unit_no_key" UNIQUE (print_item_id, unit_no),
  CONSTRAINT "print_units_status_check" CHECK ((status = ANY (ARRAY['unassigned'::text, 'assigned'::text, 'confirmed'::text, 'completed'::text])))
);

CREATE TABLE public."schedule_blocks" (
  "id" uuid DEFAULT gen_random_uuid() NOT NULL,
  "print_unit_id" uuid NOT NULL,
  "block_no" integer DEFAULT 1 NOT NULL,
  "scheduled_date" date,
  "machine_id" uuid,
  "shift_category" text,
  "sequence_no" integer,
  "planned_print_count" integer,
  "note" text,
  "status" text DEFAULT 'unassigned'::text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "actual_start_at" timestamp with time zone,
  "actual_end_at" timestamp with time zone,
  "actual_work_minutes" integer,
  CONSTRAINT "chk_schedule_blocks_block_no" CHECK ((block_no >= 1)),
  CONSTRAINT "chk_schedule_blocks_planned_print_count" CHECK (((planned_print_count IS NULL) OR (planned_print_count >= 0))),
  CONSTRAINT "chk_schedule_blocks_sequence_no" CHECK (((sequence_no IS NULL) OR (sequence_no >= 1))),
  CONSTRAINT "chk_schedule_blocks_shift_category" CHECK (((shift_category = ANY (ARRAY['day'::text, 'night'::text])) OR (shift_category IS NULL))),
  CONSTRAINT "schedule_blocks_pkey" PRIMARY KEY (id),
  CONSTRAINT "schedule_blocks_print_unit_id_block_no_key" UNIQUE (print_unit_id, block_no),
  CONSTRAINT "schedule_blocks_status_check" CHECK ((status = ANY (ARRAY['unassigned'::text, 'tentative'::text, 'assigned'::text, 'confirmed'::text, 'completed'::text, 'canceled'::text])))
);

CREATE TABLE public."schedule_cell_memos" (
  "machine_id" uuid NOT NULL,
  "scheduled_date" date NOT NULL,
  "shift_category" text NOT NULL,
  "memo" text DEFAULT ''::text NOT NULL,
  "updated_by" uuid,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "schedule_cell_memos_memo_check" CHECK ((char_length(memo) <= 2000)),
  CONSTRAINT "schedule_cell_memos_pkey" PRIMARY KEY (machine_id, scheduled_date, shift_category),
  CONSTRAINT "schedule_cell_memos_shift_category_check" CHECK ((shift_category = ANY (ARRAY['day'::text, 'night'::text])))
);
ALTER TABLE public."users" ADD CONSTRAINT "users_department_id_fkey" FOREIGN KEY (department_id) REFERENCES departments(id) ON DELETE SET NULL;
ALTER TABLE public."users" ADD CONSTRAINT "users_position_id_fkey" FOREIGN KEY (position_id) REFERENCES positions(id) ON DELETE SET NULL;
CREATE INDEX idx_users_user_code ON public.users USING btree (user_code);
CREATE UNIQUE INDEX users_email_unique_ci ON public.users USING btree (lower(email));
CREATE INDEX idx_prints_legacy_job_no ON public.prints_legacy USING btree (job_no);
CREATE INDEX idx_prints_legacy_order_id ON public.prints_legacy USING btree (order_id);
CREATE INDEX idx_prints_legacy_order_uuid ON public.prints_legacy USING btree (order_uuid);
CREATE INDEX idx_prints_legacy_parent_id ON public.prints_legacy USING btree (parent_id);
CREATE INDEX idx_prints_legacy_parent_uuid ON public.prints_legacy USING btree (parent_uuid);
CREATE INDEX idx_prints_legacy_print_id ON public.prints_legacy USING btree (print_id);
CREATE INDEX idx_prints_legacy_source_deleted_at ON public.prints_legacy USING btree (source_deleted_at) WHERE (source_deleted_at IS NOT NULL);
CREATE UNIQUE INDEX prints_legacy_print_id_key ON public.prints_legacy USING btree (print_id);
CREATE INDEX idx_projects_legacy_create_date ON public.projects_legacy USING btree (create_date);
CREATE INDEX idx_projects_legacy_order_code ON public.projects_legacy USING btree (order_code);
ALTER TABLE public."print_items" ADD CONSTRAINT "print_items_default_machine_id_fkey" FOREIGN KEY (default_machine_id) REFERENCES machines(id) ON DELETE SET NULL;
ALTER TABLE public."print_items" ADD CONSTRAINT "print_items_order_entry_id_fkey" FOREIGN KEY (order_entry_id) REFERENCES order_entries(id) ON DELETE CASCADE;
ALTER TABLE public."print_items" ADD CONSTRAINT "print_items_source_file_id_fkey" FOREIGN KEY (source_file_id) REFERENCES order_entry_files(id) ON DELETE SET NULL;
CREATE INDEX idx_print_items_default_machine_id ON public.print_items USING btree (default_machine_id);
CREATE INDEX idx_print_items_legacy_order_number ON public.print_items USING btree (legacy_order_number);
CREATE UNIQUE INDEX idx_print_items_legacy_print_uuid ON public.print_items USING btree (legacy_print_uuid) WHERE (legacy_print_uuid IS NOT NULL);
CREATE INDEX idx_print_items_order_entry_id ON public.print_items USING btree (order_entry_id);
CREATE INDEX idx_print_items_source_file_id ON public.print_items USING btree (source_file_id);
ALTER TABLE public."print_item_details" ADD CONSTRAINT "print_item_details_print_item_id_fkey" FOREIGN KEY (print_item_id) REFERENCES print_items(id) ON DELETE CASCADE;
ALTER TABLE public."print_units" ADD CONSTRAINT "print_units_assigned_machine_id_fkey" FOREIGN KEY (assigned_machine_id) REFERENCES machines(id) ON DELETE SET NULL;
ALTER TABLE public."print_units" ADD CONSTRAINT "print_units_print_item_id_fkey" FOREIGN KEY (print_item_id) REFERENCES print_items(id) ON DELETE CASCADE;
CREATE INDEX idx_print_units_assigned_machine_id ON public.print_units USING btree (assigned_machine_id);
CREATE INDEX idx_print_units_print_item_id ON public.print_units USING btree (print_item_id);
ALTER TABLE public."schedule_blocks" ADD CONSTRAINT "schedule_blocks_machine_id_fkey" FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE SET NULL;
ALTER TABLE public."schedule_blocks" ADD CONSTRAINT "schedule_blocks_print_unit_id_fkey" FOREIGN KEY (print_unit_id) REFERENCES print_units(id) ON DELETE CASCADE;
CREATE INDEX idx_schedule_blocks_machine_id ON public.schedule_blocks USING btree (machine_id);
CREATE INDEX idx_schedule_blocks_print_unit_id ON public.schedule_blocks USING btree (print_unit_id);
CREATE INDEX idx_schedule_blocks_scheduled_date ON public.schedule_blocks USING btree (scheduled_date);
CREATE INDEX idx_schedule_blocks_sequence ON public.schedule_blocks USING btree (scheduled_date, machine_id, sequence_no);
ALTER TABLE public."schedule_cell_memos" ADD CONSTRAINT "schedule_cell_memos_machine_id_fkey" FOREIGN KEY (machine_id) REFERENCES machines(id) ON DELETE CASCADE;
ALTER TABLE public."schedule_cell_memos" ADD CONSTRAINT "schedule_cell_memos_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id) ON DELETE SET NULL;
CREATE INDEX schedule_cell_memos_date_idx ON public.schedule_cell_memos USING btree (scheduled_date);
CREATE OR REPLACE FUNCTION schedule_security.has_valid_employee_session()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
    SELECT
        auth.uid() IS NOT NULL

        AND EXISTS (
            SELECT 1
            FROM auth.sessions s
            WHERE s.user_id = auth.uid()
              AND s.id::text =
                  (auth.jwt() ->> 'session_id')
              AND (
                  s.not_after IS NULL
                  OR s.not_after > now()
              )
        )

        AND EXISTS (
            SELECT 1
            FROM public.users u
            WHERE u.auth_user_id = auth.uid()
              AND u.is_active IS TRUE
        );
$function$;
CREATE OR REPLACE FUNCTION public.check_printing_schedule_access()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
    SELECT schedule_security.has_valid_employee_session();
$function$;
CREATE OR REPLACE FUNCTION public.create_print_units()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
declare
  i integer;
begin
  for i in 1..new.press_count loop
    insert into public.print_units (
      print_item_id,
      unit_no,
      unit_name,
      assigned_machine_id,
      status
    )
    values (
      new.id,
      i,
      new.part_name || '-' || i,
      new.default_machine_id,
      'unassigned'
    );
  end loop;

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.create_schedule_blocks()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  insert into public.schedule_blocks (
    print_unit_id,
    block_no,
    machine_id,
    status
  )
  values (
    new.id,
    1,
    new.assigned_machine_id,
    'unassigned'
  );

  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.set_updated_at()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
begin
  new.updated_at = now();
  return new;
end;
$function$;
CREATE TRIGGER trg_print_item_details_updated_at BEFORE UPDATE ON public.print_item_details FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_create_print_units AFTER INSERT ON public.print_items FOR EACH ROW EXECUTE FUNCTION create_print_units();
CREATE TRIGGER trg_print_items_updated_at BEFORE UPDATE ON public.print_items FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_create_schedule_blocks AFTER INSERT ON public.print_units FOR EACH ROW EXECUTE FUNCTION create_schedule_blocks();
CREATE TRIGGER trg_print_units_updated_at BEFORE UPDATE ON public.print_units FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_schedule_blocks_updated_at BEFORE UPDATE ON public.schedule_blocks FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE VIEW public.vw_schedule_blocks_with_details WITH (security_invoker=true) AS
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
    pi.legacy_delivery_date
   FROM public.schedule_blocks sb
     JOIN public.print_units pu ON pu.id = sb.print_unit_id
     JOIN public.print_items pi ON pi.id = pu.print_item_id
     LEFT JOIN public.print_item_details pid ON pid.print_item_id = pi.id
     LEFT JOIN public.machines m ON m.id = sb.machine_id
  WHERE pi.legacy_print_uuid IS NULL OR (EXISTS ( SELECT 1
           FROM public.prints_legacy active_child
          WHERE active_child.row_uuid = pi.legacy_print_uuid AND active_child.source_deleted_at IS NULL AND (active_child.parent_id IS NULL OR (EXISTS ( SELECT 1
                   FROM public.prints_legacy active_parent
                  WHERE active_parent.print_id = active_child.parent_id AND active_parent.source_deleted_at IS NULL)))));

REVOKE ALL ON SCHEMA schedule_security FROM PUBLIC,anon;
GRANT USAGE ON SCHEMA schedule_security TO authenticated;
REVOKE ALL ON FUNCTION schedule_security.has_valid_employee_session(),public.check_printing_schedule_access() FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION schedule_security.has_valid_employee_session(),public.check_printing_schedule_access() TO authenticated;
ALTER TABLE public."users" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."users" FROM PUBLIC,anon,authenticated;
ALTER TABLE public."departments" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."departments" FROM PUBLIC,anon,authenticated;
ALTER TABLE public."positions" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."positions" FROM PUBLIC,anon,authenticated;
ALTER TABLE public."order_entries" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."order_entries" FROM PUBLIC,anon,authenticated;
ALTER TABLE public."order_entry_files" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."order_entry_files" FROM PUBLIC,anon,authenticated;
ALTER TABLE public."machines" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."machines" FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public."machines" TO authenticated;
CREATE POLICY local_erp_employee ON public."machines" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."prints_legacy" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."prints_legacy" FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public."prints_legacy" TO authenticated;
CREATE POLICY local_erp_employee ON public."prints_legacy" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."projects_legacy" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."projects_legacy" FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public."projects_legacy" TO authenticated;
CREATE POLICY local_erp_employee ON public."projects_legacy" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."print_items" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."print_items" FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public."print_items" TO authenticated;
CREATE POLICY local_erp_employee ON public."print_items" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."print_item_details" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."print_item_details" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public."print_item_details" TO authenticated;
CREATE POLICY local_erp_employee ON public."print_item_details" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."print_units" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."print_units" FROM PUBLIC,anon,authenticated;
GRANT SELECT,UPDATE ON public."print_units" TO authenticated;
CREATE POLICY local_erp_employee ON public."print_units" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."schedule_blocks" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."schedule_blocks" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE,DELETE ON public."schedule_blocks" TO authenticated;
CREATE POLICY local_erp_employee ON public."schedule_blocks" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
ALTER TABLE public."schedule_cell_memos" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."schedule_cell_memos" FROM PUBLIC,anon,authenticated;
GRANT SELECT,INSERT,UPDATE ON public."schedule_cell_memos" TO authenticated;
CREATE POLICY local_erp_employee ON public."schedule_cell_memos" FOR ALL TO authenticated USING (public.check_printing_schedule_access()) WITH CHECK (public.check_printing_schedule_access());
REVOKE ALL ON public.vw_schedule_blocks_with_details FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.vw_schedule_blocks_with_details TO authenticated;
-- Local model uses the same machine type constraint extension as the production master.
ALTER TABLE public.machines DROP CONSTRAINT chk_machine_type;
ALTER TABLE public.machines ADD CONSTRAINT chk_machine_type CHECK(machine_type IN ('sheetfed','web','digital','outsourced'));
INSERT INTO public.machines(machine_name,machine_type,display_order,is_active,day_shift_enabled,night_shift_enabled) VALUES
 ('3号機','sheetfed',1,true,true,true),
 ('8号機','sheetfed',2,true,true,true),
 ('7号機','sheetfed',3,true,true,false),
 ('10号機','sheetfed',4,true,true,false),
 ('輪転小森機','web',5,true,true,true),
 ('輪転 L800','web',6,true,true,true),
 ('Jet Press 750S','digital',7,true,true,false),
 ('POD PC1120S','digital',8,true,true,false),
 ('外注印刷','outsourced',9,true,true,false);
INSERT INTO public.projects_legacy(project_code,project_id,customer_code,project_name,project_status,create_user_code,order_code)
VALUES('TEST-LOCAL-MANUAL','TEST-LOCAL-MANUAL','TEST','TEST ONLY formal order','5','TEST','99999999999901');
CREATE TABLE public.manual_print_local_fixture_marker(id boolean PRIMARY KEY CHECK(id),created_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.manual_print_local_fixture_marker(id) VALUES(true);
ALTER TABLE public.manual_print_local_fixture_marker ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.manual_print_local_fixture_marker FROM PUBLIC,anon,authenticated;
COMMIT;
