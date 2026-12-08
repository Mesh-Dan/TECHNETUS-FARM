BEGIN;

ALTER TABLE public.team_messages ADD COLUMN reply_to uuid REFERENCES public.team_messages(id);
CREATE INDEX team_messages_reply_to_idx ON public.team_messages(reply_to) WHERE reply_to IS NOT NULL;
CREATE INDEX team_messages_channel_history_idx ON public.team_messages(channel,created_at DESC,id DESC) WHERE recipient_id IS NULL;

CREATE TABLE public.team_chat_avatars (
  profile_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE,
  revision uuid NOT NULL DEFAULT gen_random_uuid(),
  jpeg text NOT NULL CHECK (
    length(jpeg) BETWEEN 24 AND 96000
    AND jpeg ~ '^/9j/[A-Za-z0-9+/]*={0,2}$'
    AND length(jpeg) % 4 = 0
  )
);
CREATE TABLE public.team_chat_deliveries (
  message_id uuid PRIMARY KEY REFERENCES public.team_messages(id) ON DELETE CASCADE,
  delivered_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.team_chat_avatars ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_chat_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_chat_avatars, public.team_chat_deliveries FROM PUBLIC, anon, authenticated;

-- Protect cached pre-upgrade clients too. Keep their existing insert permission
-- and existing row policies; the database, not the form, chooses the sender name.
CREATE FUNCTION public.team_chat_stamp_message() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE staff public.profiles%ROWTYPE;
BEGIN
  SELECT * INTO staff FROM public.profiles p WHERE p.id=NEW.sender_id AND p.active IS TRUE;
  IF NOT FOUND OR NEW.sender_id IS DISTINCT FROM auth.uid()
     OR NEW.recipient_id IS NOT NULL
     OR (NEW.channel='announcements' AND lower(replace(staff.role,' ','_')) NOT IN ('admin','super_admin','superadmin','owner')) THEN
    RAISE EXCEPTION 'Chat posting is not allowed' USING ERRCODE='42501';
  END IF;
  NEW.sender_name := left(nullif(btrim(staff.full_name),''),120);
  IF NEW.sender_name IS NULL THEN
    RAISE EXCEPTION 'Set your full name in your chat profile before sending' USING ERRCODE='22023';
  END IF;
  IF NEW.reply_to IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.team_messages m WHERE m.id=NEW.reply_to AND m.channel=NEW.channel AND m.recipient_id IS NULL
  ) THEN
    RAISE EXCEPTION 'You can only reply within this chat' USING ERRCODE='22023';
  END IF;
  NEW.created_at := now();
  RETURN NEW;
END;
$$;
CREATE TRIGGER team_chat_stamp_message BEFORE INSERT ON public.team_messages
FOR EACH ROW EXECUTE FUNCTION public.team_chat_stamp_message();

CREATE FUNCTION public.team_chat_history(p_channel text)
RETURNS TABLE(id uuid, sender_id uuid, sender_name text, message text, created_at timestamptz,
  reply_to uuid, reply_name text, reply_message text, avatar_revision uuid, delivered_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.active IS TRUE) THEN
    RAISE EXCEPTION 'Chat access is not allowed' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT m.id, m.sender_id,
    coalesce(left(nullif(btrim(p.full_name),''),120),nullif(btrim(m.sender_name),''),'Name unavailable'),
    m.message, m.created_at, q.id,
    coalesce(left(nullif(btrim(qp.full_name),''),120),nullif(btrim(q.sender_name),''),'Name unavailable'),
    left(q.message,140), a.revision, CASE WHEN m.sender_id=auth.uid() THEN d.delivered_at END
  FROM (
    SELECT t.* FROM public.team_messages t WHERE t.channel=p_channel AND t.recipient_id IS NULL
    ORDER BY t.created_at DESC,t.id DESC LIMIT 100
  ) m
  LEFT JOIN public.profiles p ON p.id=m.sender_id
  LEFT JOIN public.team_chat_avatars a ON p.active IS TRUE AND a.profile_id=m.sender_id
  LEFT JOIN public.team_chat_deliveries d ON d.message_id=m.id AND m.sender_id=auth.uid()
  LEFT JOIN public.team_messages q ON q.id=m.reply_to AND q.channel=m.channel AND q.recipient_id IS NULL
  LEFT JOIN public.profiles qp ON qp.id=q.sender_id
  ORDER BY m.created_at,m.id;
END;
$$;

CREATE FUNCTION public.team_chat_send(p_id uuid,p_channel text,p_message text,p_reply_to uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.active IS TRUE) THEN
    RAISE EXCEPTION 'Chat posting is not allowed' USING ERRCODE='42501';
  END IF;
  IF p_id IS NULL OR p_channel IS NULL OR p_channel NOT IN ('general','hatchery','brooding','sales','announcements')
     OR coalesce(char_length(btrim(p_message)),0) NOT BETWEEN 1 AND 3000 THEN
    RAISE EXCEPTION 'Invalid chat message' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.team_messages(id,channel,sender_id,message,reply_to)
    VALUES (p_id,p_channel,actor,btrim(p_message),p_reply_to)
    ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM public.team_messages m WHERE m.id=p_id AND m.sender_id=actor AND m.channel=p_channel
      AND m.message=btrim(p_message) AND m.reply_to IS NOT DISTINCT FROM p_reply_to AND m.recipient_id IS NULL
  ) THEN RAISE EXCEPTION 'Message ID conflict' USING ERRCODE='22023'; END IF;
  RETURN p_id;
END;
$$;

CREATE FUNCTION public.team_chat_receive(p_channel text,p_ids uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=auth.uid();
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=actor AND p.active IS TRUE) THEN
    RAISE EXCEPTION 'Chat access is not allowed' USING ERRCODE='42501';
  END IF;
  IF coalesce(cardinality(p_ids),0)>100 THEN
    RAISE EXCEPTION 'Too many message IDs' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.team_chat_deliveries(message_id)
    SELECT m.id FROM public.team_messages m
    WHERE m.id=ANY(p_ids) AND m.sender_id<>actor AND m.channel=p_channel AND m.recipient_id IS NULL
  ON CONFLICT (message_id) DO NOTHING;
END;
$$;

CREATE FUNCTION public.team_chat_photos(p_ids uuid[]) RETURNS TABLE(profile_id uuid,revision uuid,jpeg text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id=auth.uid() AND p.active IS TRUE) THEN
    RAISE EXCEPTION 'Chat access is not allowed' USING ERRCODE='42501';
  END IF;
  IF coalesce(cardinality(p_ids),0)>100 THEN
    RAISE EXCEPTION 'Too many profile IDs' USING ERRCODE='22023';
  END IF;
  RETURN QUERY SELECT a.profile_id,a.revision,a.jpeg FROM public.team_chat_avatars a
    JOIN public.profiles p ON p.id=a.profile_id AND p.active IS TRUE WHERE a.profile_id=ANY(p_ids);
END;
$$;

CREATE FUNCTION public.team_chat_profile(p_name text,p_change_photo boolean,p_jpeg text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE actor uuid:=auth.uid(); existing_name text;
BEGIN
  SELECT nullif(btrim(p.full_name),'') INTO existing_name FROM public.profiles p
    WHERE p.id=actor AND p.active IS TRUE FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Chat access is not allowed' USING ERRCODE='42501'; END IF;
  IF p_name IS NOT NULL THEN
    IF existing_name IS NOT NULL THEN RAISE EXCEPTION 'Ask the Super Admin to correct your account name' USING ERRCODE='22023'; END IF;
    IF char_length(btrim(p_name)) NOT BETWEEN 2 AND 120 OR p_name ~ '[[:cntrl:]]' THEN
      RAISE EXCEPTION 'Enter a full name' USING ERRCODE='22023';
    END IF;
    existing_name := btrim(p_name);
    UPDATE public.profiles SET full_name=existing_name WHERE id=actor;
  END IF;
  IF p_change_photo THEN
    IF p_jpeg IS NULL THEN DELETE FROM public.team_chat_avatars WHERE profile_id=actor;
    ELSE INSERT INTO public.team_chat_avatars(profile_id,jpeg) VALUES(actor,p_jpeg)
      ON CONFLICT (profile_id) DO UPDATE SET jpeg=excluded.jpeg, revision=gen_random_uuid();
    END IF;
  END IF;
  RETURN existing_name;
END;
$$;

REVOKE ALL ON FUNCTION public.team_chat_stamp_message(),public.team_chat_history(text),
  public.team_chat_send(uuid,text,text,uuid), public.team_chat_receive(text,uuid[]),
  public.team_chat_photos(uuid[]), public.team_chat_profile(text,boolean,text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.team_chat_history(text),public.team_chat_send(uuid,text,text,uuid),
  public.team_chat_receive(text,uuid[]),public.team_chat_photos(uuid[]),public.team_chat_profile(text,boolean,text) TO authenticated;
COMMIT;
