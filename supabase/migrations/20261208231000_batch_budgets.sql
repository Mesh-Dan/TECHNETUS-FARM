BEGIN;

CREATE TABLE public.technestus_batch_budgets (
  kind text NOT NULL CHECK(kind IN ('hatch','outside')),
  batch_id text NOT NULL CHECK(batch_id ~ '^[1-9][0-9]{0,15}$'),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  body jsonb NOT NULL CHECK(jsonb_typeof(body)='object' AND octet_length(body::text)<=2000),
  first_saved_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid NOT NULL REFERENCES auth.users(id),
  PRIMARY KEY(kind,batch_id)
);
ALTER TABLE public.technestus_batch_budgets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technestus_batch_budgets FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.technestus_can_view_batch_budget()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT auth.uid() IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM unnest(ARRAY['eggs','hatches','brooding','birds','sales','expenses']::text[]) AS x(module)
   WHERE public.can_module(x.module,false) IS DISTINCT FROM true
 );
$$;

CREATE FUNCTION public.technestus_batch_budgets_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF NOT public.technestus_can_view_batch_budget() THEN RAISE EXCEPTION 'Farm, Sales and Accounting view required' USING ERRCODE='42501'; END IF;
 RETURN coalesce((
  SELECT jsonb_agg(jsonb_build_object('kind',b.kind,'id',b.batch_id,'version',b.version,'body',b.body,
    'firstSavedAt',b.first_saved_at,'updatedAt',b.updated_at) ORDER BY b.kind,b.batch_id)
  FROM public.technestus_batch_budgets b
 ),'[]'::jsonb);
END;
$$;

CREATE FUNCTION public.technestus_batch_budget_save(p_kind text,p_id text,p_version integer,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE b public.technestus_batch_budgets%ROWTYPE; allowed text[]; k text; stamp uuid:=auth.uid();
BEGIN
 IF NOT public.technestus_can_view_batch_budget() OR public.can_module('expenses',true) IS DISTINCT FROM true THEN
  RAISE EXCEPTION 'Accounting edit and Farm and Sales view are required' USING ERRCODE='42501';
 END IF;
 IF p_kind IS NULL OR p_kind NOT IN ('hatch','outside') OR p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$'
   OR p_version IS NULL OR p_version<0 OR jsonb_typeof(p_body) IS DISTINCT FROM 'object'
   OR octet_length(p_body::text)>2000 THEN RAISE EXCEPTION 'Check batch and budget details' USING ERRCODE='22023'; END IF;
 IF (p_kind='hatch' AND NOT EXISTS(SELECT 1 FROM public.app_records
       WHERE module='hatches' AND record_id=p_id AND NOT deleted))
  OR (p_kind='outside' AND NOT EXISTS(SELECT 1 FROM public.technestus_outside_lots WHERE id=p_id::bigint))
 THEN RAISE EXCEPTION 'Choose an existing hatch setting or supplier lot' USING ERRCODE='22023'; END IF;
 allowed:=CASE p_kind WHEN 'hatch' THEN ARRAY['eggs','hatch','brooding','other','units','note']
  ELSE ARRAY['landed','other','units','note'] END;
 IF EXISTS(SELECT 1 FROM jsonb_object_keys(p_body) AS v(key) WHERE NOT (v.key=ANY(allowed))) THEN
   RAISE EXCEPTION 'Unexpected budget fields' USING ERRCODE='22023';
 END IF;
 FOREACH k IN ARRAY allowed LOOP
  IF NOT (p_body ? k) OR p_body->k='null'::jsonb THEN CONTINUE; END IF;
  IF k='note' THEN
    IF jsonb_typeof(p_body->k)<>'string' OR length(p_body->>k)>400 THEN RAISE EXCEPTION 'Keep the budget note within 400 characters' USING ERRCODE='22023'; END IF;
  ELSIF jsonb_typeof(p_body->k)<>'number' OR (p_body->>k) !~ '^(0|[1-9][0-9]{0,11})$' THEN
    RAISE EXCEPTION 'Enter whole chick counts and nonnegative budget amounts' USING ERRCODE='22023';
  ELSIF k='units' AND ((p_body->>k)::bigint<1 OR (p_body->>k)::bigint>1000000) THEN
    RAISE EXCEPTION 'Enter a planned chick count from 1 to 1,000,000' USING ERRCODE='22023';
  END IF;
 END LOOP;
 IF p_version=0 THEN
   INSERT INTO public.technestus_batch_budgets(kind,batch_id,body,updated_by) VALUES(p_kind,p_id,p_body,stamp)
   ON CONFLICT(kind,batch_id) DO NOTHING RETURNING * INTO b;
 ELSE
   UPDATE public.technestus_batch_budgets SET body=p_body,version=version+1,updated_at=now(),updated_by=stamp
    WHERE kind=p_kind AND batch_id=p_id AND version=p_version RETURNING * INTO b;
 END IF;
 IF b.batch_id IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
 RETURN jsonb_build_object('status','ok','kind',b.kind,'id',b.batch_id,'version',b.version,'body',b.body,
    'firstSavedAt',b.first_saved_at,'updatedAt',b.updated_at);
END;
$$;
REVOKE ALL ON FUNCTION public.technestus_can_view_batch_budget(),public.technestus_batch_budgets_read(),
  public.technestus_batch_budget_save(text,text,integer,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_batch_budgets_read(),public.technestus_batch_budget_save(text,text,integer,jsonb) TO authenticated;
COMMIT;
