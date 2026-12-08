begin;

create table public.technestus_reservation_payments (
  id bigint primary key check (id between 1 and 9007199254740991),
  reservation_id bigint not null references public.technestus_reservations(id),
  kind text not null check (kind in ('deposit','refund','balance')),
  amount numeric(14,2) not null check (amount>0),
  method text not null check (method in ('cash','mpesa','bank')),
  reference text not null check (length(reference) between 1 and 120),
  received_on date not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now()
);
alter table public.technestus_reservation_payments enable row level security;
revoke all on public.technestus_reservation_payments from public,anon,authenticated;
create index technestus_reservation_payments_by_booking on public.technestus_reservation_payments(reservation_id,received_on,id);
create unique index technestus_reservation_payment_ref on public.technestus_reservation_payments(reservation_id,method,lower(reference));
create unique index technestus_reservation_external_ref on public.technestus_reservation_payments(lower(reference))
  where method in ('mpesa','bank');

create function public.technestus_reservation_payment_totals(p_id bigint)
returns table(deposits numeric,later numeric,last_date date)
language sql stable security definer set search_path=''
as $$
 select coalesce(sum(case kind when 'deposit' then amount when 'refund' then -amount else 0 end),0),
        coalesce(sum(amount) filter(where kind='balance'),0),max(received_on)
 from public.technestus_reservation_payments where reservation_id=p_id;
$$;

create function public.technestus_add_reservation_journal(
  p_id bigint,p_booking bigint,p_tag text,p_date date,p_ref text,p_credit text,p_debit text,p_amount numeric
) returns void language plpgsql security definer set search_path=''
as $$
declare entry jsonb;
begin
  entry:=jsonb_build_object('id',p_id,'reservationPaymentKind',p_tag,'reservationPaymentBooking',p_booking::text,
    'date',p_date,'description',case p_tag when 'deposit' then 'Customer deposit' when 'refund' then 'Customer deposit refunded'
      when 'balance' then 'Customer balance payment' else 'Deposit applied at pickup' end||' · Reservation '||p_booking::text,
    'reference',p_ref,'lines',jsonb_build_array(
      jsonb_build_object('account',p_debit,'debit',p_amount,'credit',0),
      jsonb_build_object('account',p_credit,'debit',0,'credit',p_amount)));
  insert into public.app_records(module,record_id,payload,deleted,version,updated_by)
    values('journals',p_id::text,entry,false,1,auth.uid());
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
    values(auth.uid(),'journals',p_id::text,'create',null,entry);
end;
$$;

-- Preserve the existing sale lock. Permit only a mathematically reconciled update
-- of payment summary fields, and do not allow generated payment journals to be edited.
create or replace function public.technestus_reservation_protect_sale()
returns trigger language plpgsql security definer set search_path=''
as $$
declare pickup numeric; received numeric; face numeric;
begin
  if tg_op in ('UPDATE','DELETE') then
    if old.module='journals' and old.payload ? 'reservationPaymentKind' then
      raise exception 'Manage this payment using Reservations; the posted journal is locked';
    end if;
    if old.module='sales' and old.payload ? 'reservation_id' then
      if tg_op<>'UPDATE' then raise exception 'Manage this posted sale from Reservations'; end if;
      pickup:=coalesce((old.payload->>'pickupPayment')::numeric,(old.payload->>'paid')::numeric,0);
      face:=(old.payload->>'total')::numeric;
      select pickup+t.deposits+t.later into received from public.technestus_reservation_payment_totals(old.record_id::bigint) t;
      if new.module is distinct from old.module or new.record_id is distinct from old.record_id
        or new.deleted is distinct from old.deleted or received>face
        or (new.payload->>'pickupPayment')::numeric is distinct from pickup
        or (new.payload->>'paid')::numeric is distinct from received
        or (new.payload->>'balance')::numeric is distinct from face-received
        or (new.payload - array['pickupPayment','paid','balance']) is distinct from
           (old.payload - array['pickupPayment','paid','balance'])
        then raise exception 'Manage this posted sale from Reservations'; end if;
      return new;
    end if;
  end if;
  if tg_op in ('INSERT','UPDATE') then
    if new.module='sales' and new.payload ? 'reservation_id'
      and (tg_op<>'INSERT' or new.record_id is distinct from new.payload->>'reservation_id' or not exists(
        select 1 from public.technestus_reservations where sale_id=new.record_id and stage='closed'))
      then raise exception 'Reservation sales can only be posted from pickup'; end if;
    if new.module='journals' and new.payload ? 'reservationPaymentKind' then
      if tg_op<>'INSERT' or
         (new.payload->>'reservationPaymentKind'='settlement' and not exists(
           select 1 from public.technestus_reservations
            where sale_id=new.record_id and stage='closed' and id::text=new.payload->>'reservationPaymentBooking'))
         or (new.payload->>'reservationPaymentKind'<>'settlement' and not exists(
           select 1 from public.technestus_reservation_payments
            where id::text=new.record_id and reservation_id::text=new.payload->>'reservationPaymentBooking' and
              kind=new.payload->>'reservationPaymentKind'))
        then raise exception 'Payment journals must come from Reservations'; end if;
    end if;
    return new;
  end if;
  return old;
end;
$$;

create function public.technestus_reconcile_reservation_sale(p_id bigint)
returns void language plpgsql security definer set search_path=''
as $$
declare row_before public.app_records%rowtype; row_after jsonb; received numeric; pickup numeric;
begin
  select * into strict row_before from public.app_records where module='sales' and record_id=p_id::text and not deleted for update;
  pickup:=coalesce((row_before.payload->>'pickupPayment')::numeric,(row_before.payload->>'paid')::numeric,0);
  select pickup+t.deposits+t.later into received from public.technestus_reservation_payment_totals(p_id) t;
  row_after:=row_before.payload || jsonb_build_object('pickupPayment',pickup,'paid',received,'balance',(row_before.payload->>'total')::numeric-received);
  if row_after is distinct from row_before.payload then
    update public.app_records set payload=row_after,version=row_before.version+1,updated_at=now(),updated_by=auth.uid()
      where module='sales' and record_id=p_id::text;
    insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
      values(auth.uid(),'sales',p_id::text,'update',row_before.payload,row_after);
  end if;
end;
$$;

alter function public.technestus_reservation_change(text,bigint,integer,jsonb,date) rename to technestus_reservation_change_without_deposits;
revoke all on function public.technestus_reservation_change_without_deposits(text,bigint,integer,jsonb,date) from public,anon,authenticated;

create function public.technestus_reservation_change(
  p_action text,p_id bigint,p_version integer default null,p_details jsonb default null,p_pickup date default null
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare booking public.technestus_reservations%rowtype; t record; result jsonb; face numeric;
begin
  if auth.uid() is null or not public.can_module('sales',false) or not public.can_module('sales',true) then raise exception 'Not authorized'; end if;
  if p_action='create' then return public.technestus_reservation_change_without_deposits(p_action,p_id,p_version,p_details,p_pickup); end if;
  perform pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_id::text,0));
  select * into booking from public.technestus_reservations where id=p_id for update;
  select * into t from public.technestus_reservation_payment_totals(p_id);
  if booking.stage='open' and booking.version=p_version then
    if p_action='cancel' and t.deposits>0 then raise exception 'Record the deposit refund before cancelling this booking'; end if;
    if p_action='edit' and t.deposits>0 and t.deposits>round((p_details->>'quantity')::numeric*(p_details->>'price')::numeric,2)
      then raise exception 'The revised order amount is below the deposit already held'; end if;
    if p_action='close' and t.last_date is not null then
      face:=round((booking.payload->>'quantity')::numeric*(booking.payload->>'price')::numeric,2);
      if p_pickup<t.last_date then raise exception 'Pickup cannot be dated before the last deposit or refund'; end if;
      if coalesce((p_details->>'pickupCash')::numeric,0)+t.deposits>face then
        raise exception 'Pickup payment plus deposits cannot exceed the amount of the order';
      end if;
    end if;
  end if;
  result:=public.technestus_reservation_change_without_deposits(p_action,p_id,p_version,p_details,p_pickup);
  if p_action='close' and booking.stage='open' and result->>'status'='ok' and t.deposits>0 then
    perform public.technestus_add_reservation_journal(p_id,p_id,'settlement',p_pickup,'PICKUP-'||p_id::text,'1100','2160',t.deposits);
    perform public.technestus_reconcile_reservation_sale(p_id);
  end if;
  return result;
end;
$$;

create function public.technestus_record_reservation_payment(
  p_booking bigint,p_id bigint,p_kind text,p_amount numeric,p_method text,p_reference text,p_date date,p_version integer
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare booking public.technestus_reservations%rowtype; existing public.technestus_reservation_payments%rowtype;
  t record; v_reference text; booking_total numeric; sales_balance numeric; ca text; new_version integer;
begin
  if auth.uid() is null or not public.can_module('sales',false) or not public.can_module('sales',true) then raise exception 'Not authorized'; end if;
  v_reference:=btrim(p_reference);
  if p_id is null or p_id not between 1 and 9007199254740991 or p_booking is null
    or p_kind is null or p_kind not in ('deposit','refund','balance')
    or p_method is null or p_method not in ('cash','mpesa','bank')
    or p_amount is null or p_amount<=0 or p_amount>999999999999.99 or scale(p_amount)>2
    or p_date is null or p_date>(now() at time zone 'Africa/Nairobi')::date
    or v_reference is null or length(v_reference) not between 1 and 120 then
     raise exception 'Enter a valid amount, date, method and payment reference';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('technestus_reservation:'||p_booking::text,0));
  select * into booking from public.technestus_reservations where id=p_booking for update;
  if booking.id is null then return jsonb_build_object('status','conflict'); end if;
  select * into existing from public.technestus_reservation_payments where id=p_id;
  if existing.id is not null then
    if existing.reservation_id=p_booking and existing.kind=p_kind and existing.amount=p_amount and
      existing.method=p_method and existing.reference=v_reference and existing.received_on=p_date then
      return jsonb_build_object('status','ok','version',booking.version);
    end if;
    return jsonb_build_object('status','conflict');
  end if;
  if booking.version is distinct from p_version then return jsonb_build_object('status','conflict'); end if;
  if booking.stage='cancelled' or (p_kind='balance' and booking.stage<>'closed')
    or (p_kind in ('deposit','refund') and booking.stage<>'open') then raise exception 'This payment does not match the booking status'; end if;
  select * into t from public.technestus_reservation_payment_totals(p_booking);
  if t.last_date is not null and p_date<t.last_date then raise exception 'Payment date cannot be before the last payment or refund on this booking'; end if;
  booking_total:=round((booking.payload->>'quantity')::numeric*(booking.payload->>'price')::numeric,2);
  if p_kind='deposit' and t.deposits+p_amount>booking_total then raise exception 'Deposit would exceed the order amount'; end if;
  if p_kind='refund' and p_amount>t.deposits then raise exception 'Refund would exceed the deposit held'; end if;
  if p_kind='balance' then
    if p_date<booking.pickup_date then raise exception 'Balance payment cannot be dated before pickup'; end if;
    select (payload->>'balance')::numeric into sales_balance from public.app_records
      where module='sales' and record_id=booking.sale_id and not deleted for update;
    if sales_balance is null or p_amount>sales_balance then raise exception 'Payment would exceed the balance due'; end if;
  end if;
  insert into public.technestus_reservation_payments(id,reservation_id,kind,amount,method,reference,received_on,created_by)
    values(p_id,p_booking,p_kind,p_amount,p_method,v_reference,p_date,auth.uid());
  ca:=case when p_method='cash' then '1000' else '1010' end;
  if p_kind='deposit' then
    perform public.technestus_add_reservation_journal(p_id,p_booking,p_kind,p_date,v_reference,'2160',ca,p_amount);
  elsif p_kind='refund' then
    perform public.technestus_add_reservation_journal(p_id,p_booking,p_kind,p_date,v_reference,ca,'2160',p_amount);
  else
    perform public.technestus_add_reservation_journal(p_id,p_booking,p_kind,p_date,v_reference,'1100',ca,p_amount);
    perform public.technestus_reconcile_reservation_sale(p_booking);
  end if;
  new_version:=booking.version+1;
  update public.technestus_reservations set version=new_version,updated_by=auth.uid(),updated_at=now() where id=p_booking;
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
    values(auth.uid(),'reservations',p_booking::text,'update',null,jsonb_build_object(
      'paymentKind',p_kind,'paymentAmount',p_amount,'paymentMethod',p_method,'reference',v_reference,'paymentDate',p_date));
  return jsonb_build_object('status','ok','version',new_version);
exception when unique_violation then raise exception 'That payment reference was already used, or the transaction ID conflicts; nothing new was recorded';
end;
$$;

alter function public.technestus_reservations_read() rename to technestus_reservations_read_without_deposits;
revoke all on function public.technestus_reservations_read_without_deposits() from public,anon,authenticated;

create function public.technestus_reservations_read()
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare old_result jsonb; expanded jsonb;
begin
  old_result:=public.technestus_reservations_read_without_deposits();
  select coalesce(jsonb_agg(x.b||jsonb_build_object('paymentSummary',jsonb_build_object(
    'deposits',t.deposits,'later',t.later,'pickup',coalesce((x.b->>'pickupCash')::numeric,0),
    'totalPaid',t.deposits+t.later+coalesce((x.b->>'pickupCash')::numeric,0),
    'balance',round((x.b->>'quantity')::numeric*(x.b->>'price')::numeric,2)
      -t.deposits-t.later-coalesce((x.b->>'pickupCash')::numeric,0))) order by x.ord),'[]'::jsonb)
  into expanded from jsonb_array_elements(old_result->'bookings') with ordinality x(b,ord)
    cross join lateral public.technestus_reservation_payment_totals((x.b->>'id')::bigint) t;
  return old_result||jsonb_build_object('bookings',expanded,'paymentsEnabled',true);
end;
$$;

create function public.technestus_reservation_payment_history(p_booking bigint)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
begin
  if not public.can_module('sales',false) then raise exception 'Not authorized'; end if;
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.received_on desc,r.id desc)
    from (select id,kind,amount,method,reference,received_on
      from public.technestus_reservation_payments where reservation_id=p_booking
      order by received_on desc,id desc limit 100) r),'[]'::jsonb);
end;
$$;

revoke all on function public.technestus_reservation_payment_totals(bigint),
  public.technestus_add_reservation_journal(bigint,bigint,text,date,text,text,text,numeric),
  public.technestus_reconcile_reservation_sale(bigint),
  public.technestus_reservation_change(text,bigint,integer,jsonb,date),public.technestus_reservations_read(),
  public.technestus_record_reservation_payment(bigint,bigint,text,numeric,text,text,date,integer),
  public.technestus_reservation_payment_history(bigint) from public,anon,authenticated;
grant execute on function public.technestus_reservation_change(text,bigint,integer,jsonb,date),public.technestus_reservations_read(),
  public.technestus_record_reservation_payment(bigint,bigint,text,numeric,text,text,date,integer),
  public.technestus_reservation_payment_history(bigint) to authenticated;

notify pgrst, 'reload schema';
commit;
