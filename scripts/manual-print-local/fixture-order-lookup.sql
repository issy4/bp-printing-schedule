-- Local fixture only, never apply to hosted environments.
BEGIN;
CREATE TABLE public.customers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), customer_code text NOT NULL, customer_name text NOT NULL);
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customers FROM PUBLIC,anon,authenticated;
GRANT SELECT ON public.customers TO authenticated;
CREATE POLICY local_customer_read ON public.customers FOR SELECT TO authenticated USING (public.check_printing_schedule_access());
INSERT INTO public.customers(customer_code,customer_name) VALUES('TEST','TEST ONLY customer');
UPDATE public.projects_legacy SET customer_id=(SELECT id FROM public.customers WHERE customer_code='TEST') WHERE project_code='TEST-LOCAL-MANUAL';
INSERT INTO public.projects_legacy(project_code,project_id,customer_code,customer_id,project_name,project_status,create_user_code,order_code)
SELECT v.code,v.code,'TEST',c.id,v.name,'5','TEST','99999999999902'
FROM public.customers c CROSS JOIN (VALUES('TEST-LOCAL-MANUAL-A','TEST ONLY candidate A'),('TEST-LOCAL-MANUAL-B','TEST ONLY candidate B')) v(code,name) WHERE c.customer_code='TEST';
COMMIT;
