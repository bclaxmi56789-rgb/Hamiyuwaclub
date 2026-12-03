-- Migration 0050: Custom Team Chat Groups
-- Stores custom chat groups with explicit member_ids for privacy.

CREATE TABLE IF NOT EXISTS public.team_groups (
  id text PRIMARY KEY DEFAULT ('grp-' || substr(md5(random()::text), 1, 10)),
  owner_id uuid NOT NULL,
  name text NOT NULL,
  member_ids jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_groups_owner_created
  ON public.team_groups(owner_id, created_at DESC);

ALTER TABLE public.team_groups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "team_groups_owner_select" ON public.team_groups;
DROP POLICY IF EXISTS "team_groups_owner_all" ON public.team_groups;

CREATE POLICY "team_groups_owner_select" ON public.team_groups
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "team_groups_owner_all" ON public.team_groups
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

NOTIFY pgrst, 'reload schema';
