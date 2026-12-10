-- ─────────────────────────────────────────────────────────────
-- Purchase Requisitions (खरिद माग)
-- Staff raise a purchase request; admin reviews it (approve / reject / hold).
-- Run this in Supabase SQL editor (or `supabase db execute`) once.
-- ─────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS public.purchase_requisitions (
  id text PRIMARY KEY,
  owner_id uuid NOT NULL DEFAULT auth.uid(),
  requester_employee_id text NOT NULL DEFAULT '',
  requester_name text NOT NULL DEFAULT '',
  date_bs text NOT NULL,
  title text NOT NULL,
  quantity numeric NOT NULL DEFAULT 0,
  uom text NOT NULL DEFAULT 'nos',
  reason text NOT NULL DEFAULT '',
  place text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  approving_authority text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'on_hold')),
  admin_remarks text NOT NULL DEFAULT '',
  reviewed_by text NOT NULL DEFAULT '',
  reviewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS purchase_requisitions_owner_idx
  ON public.purchase_requisitions (owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS purchase_requisitions_owner_status_idx
  ON public.purchase_requisitions (owner_id, status);

ALTER TABLE public.purchase_requisitions ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_policies
    WHERE tablename = 'purchase_requisitions'
      AND policyname = 'owner_access_purchase_requisitions'
  ) THEN
    CREATE POLICY owner_access_purchase_requisitions
      ON public.purchase_requisitions
      FOR ALL
      TO authenticated
      USING (owner_id = auth.uid())
      WITH CHECK (owner_id = auth.uid());
  END IF;
END $$;
