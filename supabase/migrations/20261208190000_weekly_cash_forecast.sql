BEGIN;

-- One shared plan; this does not post to the ledger, purchasing, or stock records.
CREATE TABLE public.weekly_cash_plan (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  version bigint NOT NULL CHECK (version > 0),
  body jsonb NOT NULL CHECK (jsonb_typeof(body)='object' AND octet_length(body::text) <= 75000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.weekly_cash_plan ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.weekly_cash_plan FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.technestus_cash_plan_read() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb;
BEGIN
  IF auth.uid() IS NULL OR public.can_module('expenses',false) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Accounting view access required' USING ERRCODE='42501';
  END IF;
  SELECT jsonb_build_object('version',p.version,'body',p.body,'updatedAt',p.updated_at)
    INTO result FROM public.weekly_cash_plan p WHERE p.singleton;
  RETURN coalesce(result,jsonb_build_object('version',0,'body',null));
END;
$$;

CREATE FUNCTION public.technestus_cash_plan_save(p_version bigint,p_body jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE item jsonb; kind text; doc public.weekly_cash_plan%ROWTYPE; k text; value_text text;
  ids text[]:='{}'; sources text[]:='{}'; src text; i text; d date;
BEGIN
  IF auth.uid() IS NULL OR public.can_module('expenses',false) IS DISTINCT FROM true
    OR public.can_module('expenses',true) IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'Accounting edit access required' USING ERRCODE='42501';
  END IF;
  IF p_version IS NULL OR p_version < 0 OR jsonb_typeof(p_body) IS DISTINCT FROM 'object'
    OR octet_length(p_body::text)>75000 OR jsonb_typeof(p_body->'rows') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Invalid forecast plan' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_body->'rows')>240 OR coalesce(p_body->>'start','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Invalid forecast date or too many entries' USING ERRCODE='22023';
  END IF;
  d:=(p_body->>'start')::date;
  IF d>date '2099-11-01' THEN RAISE EXCEPTION 'Invalid opening date' USING ERRCODE='22023'; END IF;
  FOREACH k IN ARRAY ARRAY['cash','mpesa','bank'] LOOP
    value_text:=coalesce(p_body->>k,'');
    IF jsonb_typeof(p_body->k) IS DISTINCT FROM 'number' OR value_text !~ '^(0|[1-9][0-9]{0,11})$' THEN
      RAISE EXCEPTION 'Opening balances must be nonnegative amounts' USING ERRCODE='22023';
    END IF;
  END LOOP;
  FOR item IN SELECT value FROM jsonb_array_elements(p_body->'rows') LOOP
    kind:=coalesce(item->>'kind',''); i:=coalesce(item->>'id',''); src:=coalesce(item->>'source','');
    IF jsonb_typeof(item) IS DISTINCT FROM 'object'
      OR kind NOT IN ('eggs','customer','other_in','feed','utilities','transport','repayment','labour','medicine','outside_chicks','other_out')
      OR i !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' OR i=ANY(ids)
      OR coalesce(item->>'date','') !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$'
      OR length(btrim(coalesce(item->>'label',''))) NOT BETWEEN 1 AND 120
      OR jsonb_typeof(item->'excluded') IS DISTINCT FROM 'boolean'
      OR (src<>'' AND (kind<>'customer' OR src !~ '^invoice:[0-9]{1,16}$' OR src=ANY(sources))) THEN
      RAISE EXCEPTION 'Invalid or duplicate forecast entry' USING ERRCODE='22023';
    END IF;
    ids:=array_append(ids,i);
    IF src<>'' THEN sources:=array_append(sources,src); END IF;
    d:=(item->>'date')::date;
    IF kind='eggs' THEN
      IF coalesce(item->>'eggs','') !~ '^[1-9][0-9]{0,5}$'
        OR coalesce(item->>'unit','') !~ '^[1-9][0-9]{0,7}$'
        OR coalesce(item->>'delivery','') !~ '^(0|[1-9][0-9]{0,9})$' THEN
        RAISE EXCEPTION 'Enter egg quantity, price and delivery cost' USING ERRCODE='22023';
      END IF;
      IF (item->>'eggs')::numeric*(item->>'unit')::numeric+(item->>'delivery')::numeric>=1000000000000 THEN
        RAISE EXCEPTION 'Egg purchase amount is too high' USING ERRCODE='22023';
      END IF;
    ELSIF coalesce(item->>'amount','') !~ '^[1-9][0-9]{0,11}$' THEN
      RAISE EXCEPTION 'Enter a positive payment amount' USING ERRCODE='22023';
    END IF;
  END LOOP;
  IF p_version=0 THEN
    INSERT INTO public.weekly_cash_plan(singleton,version,body) VALUES (true,1,p_body)
    ON CONFLICT (singleton) DO NOTHING RETURNING * INTO doc;
  ELSE
    UPDATE public.weekly_cash_plan SET body=p_body,version=version+1,updated_at=now()
    WHERE singleton AND version=p_version RETURNING * INTO doc;
  END IF;
  IF doc.version IS NULL THEN RETURN jsonb_build_object('status','conflict'); END IF;
  RETURN jsonb_build_object('status','ok','version',doc.version,'body',doc.body,'updatedAt',doc.updated_at);
END;
$$;

REVOKE ALL ON FUNCTION public.technestus_cash_plan_read(),public.technestus_cash_plan_save(bigint,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_cash_plan_read(),public.technestus_cash_plan_save(bigint,jsonb) TO authenticated;
COMMIT;
