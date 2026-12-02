-- Migration 0048: QR Attendance Logs for Employees & Members
-- Tracks daily IN / OUT scans with attendance place (Office, Club, Farm) and remarks.

CREATE TABLE IF NOT EXISTS public.attendance_logs (
  id text PRIMARY KEY DEFAULT ('att-' || substr(md5(random()::text), 1, 10)),
  owner_id uuid NOT NULL,
  date_bs text NOT NULL,
  person_type text NOT NULL CHECK (person_type IN ('employee', 'member')),
  person_id text NOT NULL,
  person_name text NOT NULL,
  designation text DEFAULT '',
  action text NOT NULL CHECK (action IN ('in', 'out')),
  place text NOT NULL DEFAULT 'Office',
  remarks text DEFAULT '',
  scanned_at timestamptz NOT NULL DEFAULT now(),
  recorded_by text DEFAULT '',
  created_at timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_attendance_logs_owner_date
  ON public.attendance_logs(owner_id, date_bs, scanned_at DESC);

CREATE INDEX IF NOT EXISTS idx_attendance_logs_owner_person_date
  ON public.attendance_logs(owner_id, person_id, date_bs, scanned_at DESC);

ALTER TABLE public.attendance_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "attendance_logs_owner_select" ON public.attendance_logs;
DROP POLICY IF EXISTS "attendance_logs_owner_all" ON public.attendance_logs;

CREATE POLICY "attendance_logs_owner_select" ON public.attendance_logs
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "attendance_logs_owner_all" ON public.attendance_logs
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

NOTIFY pgrst, 'reload schema';
