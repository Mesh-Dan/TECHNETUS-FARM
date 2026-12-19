BEGIN;
CREATE SCHEMA IF NOT EXISTS technestus_alerts_private;
REVOKE ALL ON SCHEMA technestus_alerts_private FROM PUBLIC, anon, authenticated;

CREATE TABLE technestus_alerts_private.layer_targets(
 flock_id bigint PRIMARY KEY REFERENCES public.technestus_layer_flocks(id),
 targets jsonb NOT NULL,
 revision bigint NOT NULL DEFAULT 1 CHECK(revision > 0),
 changed_at timestamptz NOT NULL DEFAULT now(),
 changed_by uuid NOT NULL REFERENCES auth.users(id)
);
ALTER TABLE technestus_alerts_private.layer_targets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON technestus_alerts_private.layer_targets FROM PUBLIC,anon,authenticated;

CREATE INDEX technestus_alert_feed_history_idx ON technestus_feed_private.moves(feed_key,day);
CREATE INDEX technestus_alert_feed_usage_idx ON technestus_feed_private.moves(day,feed_key)
 WHERE kind='issue';

-- One row per flock, revision-checked so one staff member cannot silently overwrite another.
-- An empty array clears the targets and retains a new revision.
CREATE FUNCTION public.technestus_set_layer_alert_targets(p_flock bigint,p_revision bigint,p_targets jsonb) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE t jsonb; v_age int; v_pct numeric; v_last int:=-1; v_revision bigint;
BEGIN
 IF auth.uid() IS NULL OR public.can_module('birds',true) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Farm edit required' USING ERRCODE='42501';
 END IF;
 IF p_revision IS NULL OR p_revision<0 OR p_targets IS NULL OR jsonb_typeof(p_targets)<>'array' THEN
  RAISE EXCEPTION 'Check the target rows.' USING ERRCODE='22023';
 END IF;
 IF jsonb_array_length(p_targets)>20 THEN RAISE EXCEPTION 'Use at most 20 target rows.' USING ERRCODE='22023'; END IF;
 FOR t IN SELECT value FROM jsonb_array_elements(p_targets) LOOP
  IF jsonb_typeof(t)<>'object' OR jsonb_typeof(t->'age') IS DISTINCT FROM 'number'
    OR jsonb_typeof(t->'pct') IS DISTINCT FROM 'number'
    OR (t-'age'-'pct')<>'{}'::jsonb
    OR (t->>'age') !~ '^[0-9]{1,4}$' OR (t->>'pct') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' THEN
   RAISE EXCEPTION 'Use whole age days and a valid percentage.' USING ERRCODE='22023';
  END IF;
  v_age:=(t->>'age')::int; v_pct:=(t->>'pct')::numeric;
  IF v_age<=v_last OR v_age>3650 OR v_pct>100 THEN
   RAISE EXCEPTION 'Use increasing age days (0–3650) and a rate from 0 to 100.' USING ERRCODE='22023';
  END IF;
  v_last:=v_age;
 END LOOP;
 IF NOT EXISTS(SELECT FROM public.technestus_layer_flocks WHERE id=p_flock) THEN
  RAISE EXCEPTION 'Layer flock not found.' USING ERRCODE='22023';
 END IF;

 IF p_revision=0 THEN
  INSERT INTO technestus_alerts_private.layer_targets(flock_id,targets,changed_by)
  VALUES(p_flock,p_targets,auth.uid()) ON CONFLICT(flock_id) DO NOTHING RETURNING revision INTO v_revision;
 ELSE
  UPDATE technestus_alerts_private.layer_targets
  SET targets=p_targets, revision=revision+1,changed_at=now(),changed_by=auth.uid()
  WHERE flock_id=p_flock AND revision=p_revision RETURNING revision INTO v_revision;
 END IF;
 IF v_revision IS NULL THEN
  RAISE EXCEPTION 'Targets changed on another device. Refresh before saving.' USING ERRCODE='40001';
 END IF;
 RETURN v_revision;
END; $$;

CREATE FUNCTION public.technestus_farm_alerts_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE v_today date:=(now() AT TIME ZONE 'Africa/Nairobi')::date;
 v_layers boolean; v_feed boolean; v_forecast boolean; v_flocks jsonb; v_feeds jsonb;
BEGIN
 IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Farm view required' USING ERRCODE='42501'; END IF;
 v_layers:=coalesce(public.can_module('birds',false),false);
 v_feed:=technestus_feed_private.allowed('farm','birds',false) OR technestus_feed_private.allowed('farm','brooding',false);
 -- Only staff who may see every issue source should see whole-farm usage projections.
 v_forecast:=technestus_feed_private.allowed('farm','birds',false) AND technestus_feed_private.allowed('farm','brooding',false)
  AND v_layers;
 IF NOT(v_layers OR v_feed) THEN RAISE EXCEPTION 'Farm view required' USING ERRCODE='42501'; END IF;
 IF v_layers THEN
  WITH counts AS (
   SELECT d.flock_id,sum(d.deaths::bigint+d.removed) AS removed
   FROM public.technestus_layer_days d WHERE d.entry_on<=v_today GROUP BY d.flock_id
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
   'id',f.id,'label',f.label,'house',f.house,'born',f.born_on,
   'todayAge',CASE WHEN f.born_on<=v_today THEN v_today-f.born_on END,
   'birds',f.quantity-coalesce(c.removed,0),'latest',last_log.entry_on,
   'age',CASE WHEN f.born_on<=last_log.entry_on THEN last_log.entry_on-f.born_on END,
   'rate',CASE WHEN (last_phase.eggs>0 OR coalesce(nullif(last_phase.phase,''),f.intake_stage)='laying')
     THEN last_log.eggs::numeric*100/nullif(f.quantity-coalesce(c.removed,0)+last_log.deaths+last_log.removed,0) END,
   'phase',CASE WHEN last_phase.eggs>0 THEN 'laying' ELSE coalesce(nullif(last_phase.phase,''),f.intake_stage) END,
   'targets',coalesce(t.targets,'[]'::jsonb),'revision',coalesce(t.revision,0)
  ) ORDER BY f.label,f.id),'[]'::jsonb) INTO v_flocks
  FROM public.technestus_layer_flocks f
  LEFT JOIN counts c ON c.flock_id=f.id
  LEFT JOIN technestus_alerts_private.layer_targets t ON t.flock_id=f.id
  LEFT JOIN LATERAL (
    SELECT d.entry_on,d.eggs,d.deaths,d.removed FROM public.technestus_layer_days d
    WHERE d.flock_id=f.id AND d.entry_on<=v_today ORDER BY d.entry_on DESC LIMIT 1
  ) last_log ON true
  LEFT JOIN LATERAL (
    SELECT d.eggs,d.phase FROM public.technestus_layer_days d
    WHERE d.flock_id=f.id AND d.entry_on<=v_today AND (d.eggs>0 OR d.phase<>'') ORDER BY d.entry_on DESC LIMIT 1
  ) last_phase ON true
  WHERE f.entered_on<=v_today AND f.quantity>coalesce(c.removed,0);
 END IF;
 IF v_feed THEN
  WITH usage_history AS (
   SELECT m.feed_key,sum(m.kg) AS issued,count(DISTINCT m.day) AS issue_days
   FROM technestus_feed_private.moves m WHERE v_forecast AND m.kind='issue'
    AND m.day>=v_today-14 AND m.day<v_today GROUP BY m.feed_key
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
   'feed',s.feed_name,'kg',s.kg,'reorder',s.reorder_kg,
   'issueDays',CASE WHEN v_forecast THEN coalesce(h.issue_days,0) END,
   'issuedKg',CASE WHEN v_forecast THEN coalesce(h.issued,0) END,
   'fullWindow',CASE WHEN v_forecast THEN EXISTS(
    SELECT FROM technestus_feed_private.moves m WHERE m.feed_key=s.feed_key AND m.day<=v_today-14
   ) END
  ) ORDER BY s.feed_name),'[]'::jsonb)
  INTO v_feeds FROM technestus_feed_private.stock s LEFT JOIN usage_history h USING(feed_key);
 END IF;
 RETURN jsonb_build_object('today',v_today,'flocks',v_flocks,'feeds',v_feeds,
    'forecastAllowed',v_forecast,'canEditTargets',v_layers AND public.can_module('birds',true));
END; $$;

REVOKE ALL ON FUNCTION public.technestus_farm_alerts_read(),public.technestus_set_layer_alert_targets(bigint,bigint,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_farm_alerts_read(),public.technestus_set_layer_alert_targets(bigint,bigint,jsonb) TO authenticated;
COMMIT;
