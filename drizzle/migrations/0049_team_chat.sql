-- Migration 0049: Team Chat & Call Logs
-- Stores persistent group/direct messages, GPS location shares, and call log entries scoped by owner_id.

CREATE TABLE IF NOT EXISTS public.team_messages (
  id text PRIMARY KEY DEFAULT ('msg-' || substr(md5(random()::text), 1, 10)),
  owner_id uuid NOT NULL,
  room_id text NOT NULL,
  sender_id text NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL CHECK (sender_role IN ('admin', 'employee')),
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'location', 'call_log')),
  body text NOT NULL,
  metadata jsonb DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_team_messages_owner_room_created
  ON public.team_messages(owner_id, room_id, created_at DESC);

ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "team_messages_owner_select" ON public.team_messages;
DROP POLICY IF EXISTS "team_messages_owner_all" ON public.team_messages;

CREATE POLICY "team_messages_owner_select" ON public.team_messages
  FOR SELECT TO authenticated
  USING (owner_id = auth.uid());

CREATE POLICY "team_messages_owner_all" ON public.team_messages
  FOR ALL TO authenticated
  USING (owner_id = auth.uid())
  WITH CHECK (owner_id = auth.uid());

NOTIFY pgrst, 'reload schema';
