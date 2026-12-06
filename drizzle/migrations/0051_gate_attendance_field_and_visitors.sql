-- Migration 0051: Gate QR Attendance, Field Visit Completion (Driver/Collector), and Visitor Logs

ALTER TABLE public.attendance_logs
  ADD COLUMN IF NOT EXISTS out_type text DEFAULT '',
  ADD COLUMN IF NOT EXISTS field_visit_done boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS field_done_at timestamptz,
  ADD COLUMN IF NOT EXISTS field_role text DEFAULT '',
  ADD COLUMN IF NOT EXISTS vehicle_number text DEFAULT '',
  ADD COLUMN IF NOT EXISTS distance_km numeric,
  ADD COLUMN IF NOT EXISTS tole_visited text DEFAULT '',
  ADD COLUMN IF NOT EXISTS last_theli_no text DEFAULT '',
  ADD COLUMN IF NOT EXISTS scan_source text DEFAULT 'kiosk';

CREATE TABLE IF NOT EXISTS public.visitor_logs (
  id text PRIMARY KEY DEFAULT ('vis-' || substr(md5(random()::text), 1, 10)),
  owner_id uuid NOT NULL,
  date_bs text NOT NULL,
  visitor_name text NOT NULL,
  purpose text NOT NULL,
  num_people integer NOT NULL DEFAULT 1,
  has_vehicle boolean NOT NULL DEFAULT false,
  vehicle_type text DEFAULT '',
  vehicle_number text DEFAULT '',
  place text NOT NULL DEFAULT 'Office',
  visited_at timestamptz NOT NULL DEFAULT now(),
  out_at timestamptz,
  recorded_by text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE public.visitor_logs
  ADD COLUMN IF NOT EXISTS place text NOT NULL DEFAULT 'Office';

CREATE INDEX IF NOT EXISTS idx_visitor_logs_owner_date
  ON public.visitor_logs(owner_id, date_bs, visited_at DESC);

ALTER TABLE public.visitor_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "visitor_logs_owner_select" ON public.visitor_logs;
DROP POLICY IF EXISTS "visitor_logs_owner_all" ON public.visitor_logs;
DROP POLICY IF EXISTS "visitor_logs_public_insert" ON public.visitor_logs;

CREATE POLICY "visitor_logs_owner_select" ON public.visitor_logs
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "visitor_logs_owner_all" ON public.visitor_logs
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

CREATE POLICY "visitor_logs_public_insert" ON public.visitor_logs
  FOR INSERT TO anon
  WITH CHECK (owner_id IS NOT NULL);

NOTIFY pgrst, 'reload schema';
