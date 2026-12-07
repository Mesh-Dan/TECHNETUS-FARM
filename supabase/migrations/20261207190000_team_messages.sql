BEGIN;
-- Run in Supabase SQL Editor. Requires existing public.profiles(id, role, active).
-- This table is separate from app_records and does not modify farm data.
CREATE TABLE IF NOT EXISTS public.team_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sender_id uuid NOT NULL REFERENCES auth.users(id),
  recipient_id uuid REFERENCES auth.users(id),
  channel text NOT NULL DEFAULT 'general',
  sender_name text NOT NULL DEFAULT 'Team member',
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT team_messages_message_length CHECK (char_length(btrim(message)) BETWEEN 1 AND 3000),
  CONSTRAINT team_messages_channel_allowed CHECK (channel IN ('general','hatchery','brooding','sales','announcements'))
);
-- Support the case where team_messages was created previously with fewer columns.
ALTER TABLE public.team_messages ADD COLUMN IF NOT EXISTS channel text NOT NULL DEFAULT 'general';
ALTER TABLE public.team_messages ADD COLUMN IF NOT EXISTS sender_name text NOT NULL DEFAULT 'Team member';
CREATE INDEX IF NOT EXISTS team_messages_channel_created_idx
  ON public.team_messages (channel, created_at DESC);
ALTER TABLE public.team_messages ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Read team messages" ON public.team_messages;
DROP POLICY IF EXISTS "Send team messages" ON public.team_messages;
DROP POLICY IF EXISTS "Technestus active staff read channels" ON public.team_messages;
DROP POLICY IF EXISTS "Technestus active staff send channels" ON public.team_messages;
-- The app UI uses shared channels only. Private messages are excluded from this read policy.
CREATE POLICY "Technestus active staff read channels"
ON public.team_messages FOR SELECT TO authenticated
USING (
  recipient_id IS NULL
  AND EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = (SELECT auth.uid()) AND p.active = true)
);
CREATE POLICY "Technestus active staff send channels"
ON public.team_messages FOR INSERT TO authenticated
WITH CHECK (
  sender_id = (SELECT auth.uid())
  AND recipient_id IS NULL
  AND channel IN ('general','hatchery','brooding','sales','announcements')
  AND char_length(btrim(message)) BETWEEN 1 AND 3000
  AND EXISTS (
    SELECT 1 FROM public.profiles p
    WHERE p.id = (SELECT auth.uid()) AND p.active = true
      AND (channel <> 'announcements' OR lower(replace(p.role, ' ', '_')) IN ('admin','super_admin','superadmin','owner'))
  )
);
-- Only signed-in users can read or insert, and the policies above check active profiles.
REVOKE ALL ON public.team_messages FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.team_messages TO authenticated;
-- Fail closed if unfamiliar policies would remain; review them in Supabase first.
DO $policy_check$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_policies WHERE schemaname='public' AND tablename='team_messages'
    AND policyname NOT IN ('Technestus active staff read channels','Technestus active staff send channels')
  ) THEN RAISE EXCEPTION 'Unexpected team_messages policy; review before proceeding'; END IF;
END $policy_check$;
-- Optional: enable Supabase Realtime for immediate updates. Polling every 15s also works.
DO $$ BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.team_messages;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;
COMMIT;
