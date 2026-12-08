BEGIN;

CREATE TABLE public.technestus_customer_portal_links (
  reservation_id bigint PRIMARY KEY REFERENCES public.technestus_reservations(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE CHECK(octet_length(token_hash)=32),
  issued_by uuid NOT NULL REFERENCES auth.users(id),
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  pickup_note text NOT NULL DEFAULT '' CHECK(length(pickup_note)<=300),
  ready boolean NOT NULL DEFAULT false,
  ready_version integer,
  changed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.technestus_customer_portal_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.technestus_customer_portal_links FROM PUBLIC,anon,authenticated;

-- Only staff with Sales View and Edit manage links. Issuance/rotation returns the
-- secret once; later reads never return either the token or its hash.
CREATE FUNCTION public.technestus_manage_customer_link(
  p_booking bigint,p_action text,p_days integer DEFAULT 14,
  p_note text DEFAULT NULL,p_ready boolean DEFAULT false
) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE actor uuid:=auth.uid(); order_row public.technestus_reservations%ROWTYPE;
  link_row public.technestus_customer_portal_links%ROWTYPE; secret text;
  note_text text:=btrim(coalesce(p_note,'')); ready_value boolean;
BEGIN
  IF actor IS NULL OR public.can_module('sales',false) IS DISTINCT FROM true
     OR public.can_module('sales',true) IS DISTINCT FROM true THEN
     RAISE EXCEPTION 'Sales edit access required' USING ERRCODE='42501';
  END IF;
  IF p_action IS NULL OR p_action NOT IN ('status','issue','update','revoke') THEN
     RAISE EXCEPTION 'Unsupported link action' USING ERRCODE='22023';
  END IF;
  SELECT * INTO order_row FROM public.technestus_reservations WHERE id=p_booking FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Reservation not available' USING ERRCODE='22023'; END IF;
  IF p_action IN ('issue','update') AND (order_row.stage='cancelled' OR length(note_text)>300) THEN
     RAISE EXCEPTION 'Check the reservation and pickup instructions' USING ERRCODE='22023';
  END IF;
  ready_value:=coalesce(p_ready,false) AND order_row.stage='open';
  IF p_action='issue' THEN
    IF p_days IS NULL OR p_days NOT BETWEEN 1 AND 30 THEN RAISE EXCEPTION 'Link must expire within 30 days' USING ERRCODE='22023'; END IF;
    secret:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
    INSERT INTO public.technestus_customer_portal_links(reservation_id,token_hash,issued_by,expires_at,pickup_note,ready,ready_version)
    VALUES(p_booking,sha256(convert_to(secret,'UTF8')),actor,now()+make_interval(days=>p_days),note_text,ready_value,
      CASE WHEN ready_value THEN order_row.version END)
    ON CONFLICT(reservation_id) DO UPDATE SET token_hash=excluded.token_hash,issued_by=excluded.issued_by,
      expires_at=excluded.expires_at,revoked_at=NULL,pickup_note=excluded.pickup_note,ready=excluded.ready,
      ready_version=excluded.ready_version,changed_at=now();
  ELSIF p_action='update' THEN
    UPDATE public.technestus_customer_portal_links SET pickup_note=note_text,ready=ready_value,
      ready_version=CASE WHEN ready_value THEN order_row.version END,changed_at=now()
    WHERE reservation_id=p_booking AND revoked_at IS NULL AND expires_at>now();
    IF NOT FOUND THEN RAISE EXCEPTION 'Create an active link first' USING ERRCODE='22023'; END IF;
  ELSIF p_action='revoke' THEN
    UPDATE public.technestus_customer_portal_links SET revoked_at=now(),changed_at=now()
      WHERE reservation_id=p_booking AND revoked_at IS NULL;
  END IF;
  SELECT * INTO link_row FROM public.technestus_customer_portal_links WHERE reservation_id=p_booking;
  RETURN jsonb_build_object('active',coalesce(link_row.revoked_at IS NULL AND link_row.expires_at>now() AND order_row.stage<>'cancelled',false),
    'expires',link_row.expires_at,'note',coalesce(link_row.pickup_note,''),
    'ready',coalesce(link_row.ready AND link_row.ready_version=order_row.version AND order_row.stage='open',false))
    || CASE WHEN secret IS NOT NULL THEN jsonb_build_object('token',secret) ELSE '{}'::jsonb END;
END;
$$;

-- Customer endpoint: requires a random bearer token and returns a fixed allowlist
-- for one order. Never returns contact details, staff, costs or payment references.
CREATE FUNCTION public.technestus_customer_order(p_token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE r public.technestus_reservations%ROWTYPE; l public.technestus_customer_portal_links%ROWTYPE;
  total numeric; deposit numeric; later numeric; pickup numeric:=0; items jsonb; as_paid numeric;
BEGIN
  IF p_token IS NULL OR octet_length(p_token)<>64 OR p_token !~ '^[0-9a-f]{64}$' THEN RETURN NULL; END IF;
  SELECT * INTO l FROM public.technestus_customer_portal_links
    WHERE token_hash=sha256(convert_to(p_token,'UTF8')) AND revoked_at IS NULL AND expires_at>now();
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.technestus_reservations WHERE id=l.reservation_id AND stage IN('open','closed');
  IF NOT FOUND THEN RETURN NULL; END IF;
  total:=round((r.payload->>'quantity')::numeric*(r.payload->>'price')::numeric,2);
  SELECT t.deposits,t.later INTO deposit,later FROM public.technestus_reservation_payment_totals(r.id) t;
  IF r.stage='closed' THEN pickup:=coalesce((r.payload->>'pickupCash')::numeric,0); END IF;
  as_paid:=coalesce(deposit,0)+coalesce(later,0)+pickup;
  SELECT coalesce(jsonb_agg(jsonb_build_object('receipt','TNP-'||p.id,'kind',p.kind,
        'amount',p.amount,'date',p.received_on,'method',p.method) ORDER BY p.received_on,p.id),'[]'::jsonb)
    INTO items FROM (
      SELECT id,kind,amount,received_on,method FROM public.technestus_reservation_payments
      WHERE reservation_id=r.id ORDER BY received_on DESC,id DESC LIMIT 100
    ) p;
  IF pickup>0 THEN items:=items||jsonb_build_array(jsonb_build_object('receipt','TNP-P-'||r.id,
    'kind','pickup','amount',pickup,'date',r.pickup_date,'method',r.payload->>'paymentMethod')); END IF;
  RETURN jsonb_build_object('order','TN-'||r.id,
    'status',CASE WHEN r.stage='closed' THEN 'collected' WHEN l.ready AND l.ready_version=r.version THEN 'ready' ELSE 'booked' END,
    'pickupDate',coalesce(r.pickup_date::text,r.payload->>'date'),
    'pickupInstructions',CASE WHEN r.stage='open' THEN l.pickup_note ELSE '' END,
    'quantity',(r.payload->>'quantity')::integer,'total',total,'deposit',deposit,'received',as_paid,
    'balance',greatest(0,total-as_paid),'receipts',items,'expires',l.expires_at);
END;
$$;

REVOKE ALL ON FUNCTION public.technestus_manage_customer_link(bigint,text,integer,text,boolean),
 public.technestus_customer_order(text) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_manage_customer_link(bigint,text,integer,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.technestus_customer_order(text) TO anon,authenticated;
COMMIT;
