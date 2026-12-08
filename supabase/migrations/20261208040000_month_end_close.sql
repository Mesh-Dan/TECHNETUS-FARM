begin;

create table public.technestus_month_end_events (
  id bigint generated always as identity primary key,
  event_kind text not null check (event_kind in ('close','reopen')),
  month_end date not null,
  related_id bigint references public.technestus_month_end_events(id),
  actor uuid not null references auth.users(id),
  note text not null,
  evidence jsonb,
  occurred_at timestamptz not null default now()
);
create table public.technestus_month_end_state (
  singleton boolean primary key default true check(singleton),
  active_close_id bigint references public.technestus_month_end_events(id),
  closed_through date,
  check ((active_close_id is null) = (closed_through is null))
);
insert into public.technestus_month_end_state(singleton) values(true);
alter table public.technestus_month_end_events enable row level security;
alter table public.technestus_month_end_state enable row level security;
revoke all on public.technestus_month_end_events,public.technestus_month_end_state from public,anon,authenticated;

create function public.technestus_period_date(v text)
returns date language plpgsql immutable set search_path=''
as $$
declare t date;
begin
  if v is null or v !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return null;end if;
  t:=v::date;
  if to_char(t,'YYYY-MM-DD')=v then return t;end if;
  return null;
exception when datetime_field_overflow or invalid_datetime_format then return null;
end;
$$;

create function public.technestus_period_value(v text)
returns numeric language sql immutable set search_path=''
as $$
  select case when v ~ '^-?[0-9]+(\.[0-9]+)?$' then v::numeric else 0 end;
$$;

create function public.technestus_period_module_date(m text,p jsonb)
returns date language sql immutable set search_path=''
as $$
  select public.technestus_period_date(case when m='investments' then p->>'receivedDate' else p->>'date' end);
$$;

create function public.technestus_month_end_cash(p_end date)
returns jsonb language sql stable security definer set search_path=''
as $$
  with docs as (
    select module,payload p,public.technestus_period_module_date(module,payload) dt
    from public.app_records where not deleted and module in ('sales','expenses','investments','repayments','journals','invoices','receipts','payables')
  ), bill_payments as (
    select q.p, public.technestus_period_date(q.p->>'date') dt
    from docs d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.p->'payments')='array'
      then d.p->'payments' else '[]'::jsonb end) q(p) where d.module='payables'
  ), cash_flow as (
    select dt,case when p ? 'reservation_id' and p->>'collectionMethod'='cash' then '1000' else '1010' end acct,
      greatest(0,public.technestus_period_value(case when p ? 'reservation_id' then coalesce(p->>'pickupPayment',p->>'paid') else p->>'paid' end)) amt
      from docs where module='sales'
    union all select dt,'1010',-greatest(0,public.technestus_period_value(p->>'amount')) from docs where module='expenses'
    union all select dt,'1010',greatest(0,public.technestus_period_value(p->>'principal')) from docs where module='investments'
    union all select dt,'1010',-greatest(0,public.technestus_period_value(p->>'principalPaid'))-greatest(0,public.technestus_period_value(p->>'interestPaid')) from docs where module='repayments'
    union all select dt,p->>'account',greatest(0,public.technestus_period_value(p->>'amount')) from docs where module='payables' and p->>'account' in ('1000','1010')
    union all select dt,'1010',-greatest(0,public.technestus_period_value(p->>'amount')) from bill_payments
    union all select r.dt,'1010',greatest(0,public.technestus_period_value(r.p->>'amount')) from docs r
      where r.module='receipts' and nullif(r.p->>'invoice','') is not null
      and exists(select 1 from docs i where i.module='invoices' and i.p->>'number'=r.p->>'invoice')
      and not exists(select 1 from docs s where s.module='sales' and s.p->>'invoice'=r.p->>'invoice')
    union all
    select d.dt,l.p->>'account',public.technestus_period_value(l.p->>'debit')-public.technestus_period_value(l.p->>'credit')
    from docs d cross join lateral jsonb_array_elements(case when jsonb_typeof(d.p->'lines')='array'
      then d.p->'lines' else '[]'::jsonb end) l(p)
    where d.module='journals' and l.p->>'account' in ('1000','1010')
      and (public.technestus_period_value(l.p->>'debit')>0 or public.technestus_period_value(l.p->>'credit')>0)
  )
  select jsonb_build_object(
   'cash',round(coalesce(sum(amt) filter(where dt<=p_end and acct='1000'),0),2),
   'bankMobile',round(coalesce(sum(amt) filter(where dt<=p_end and acct='1010'),0),2),
   'undated',(select count(*) from docs where dt is null)+(select count(*) from bill_payments where dt is null))
  from cash_flow;
$$;

-- Serialize all relevant posting changes against the month-end cutoff.
create function public.technestus_enforce_month_end()
returns trigger language plpgsql security definer set search_path=''
as $$
declare m text; cutoff date; before_row jsonb;after_row jsonb; old_active boolean:=false;new_active boolean:=false;
  before_date date;after_date date; refs text[]; a text;b text; old_locked jsonb; new_locked jsonb;
  finance_modules constant text[]:=array['sales','expenses','investments','repayments','journals','invoices','receipts','payables'];
begin
  if tg_table_name='technestus_batch_movements' then
    perform pg_advisory_xact_lock_shared(hashtextextended('technestus_month_end_cutoff',0));
    select closed_through into cutoff from public.technestus_month_end_state where singleton;
    if cutoff is not null and new.moved_on<=cutoff then
       raise exception 'This month is closed. Record the movement in an open period or ask the owner to reopen it.';
    end if;
    return new;
  end if;
  if tg_op<>'INSERT' then
    before_row:=old.payload;old_active:=not old.deleted; m:=old.module;
  end if;
  if tg_op<>'DELETE' then
    after_row:=new.payload;new_active:=not new.deleted; m:=coalesce(m,new.module);
  end if;
  if not (m=any(finance_modules) or (tg_op<>'DELETE' and new.module=any(finance_modules))) then
    if tg_op='DELETE' then return old;end if;return new;
  end if;
  perform pg_advisory_xact_lock_shared(hashtextextended('technestus_month_end_cutoff',0));
  select closed_through into cutoff from public.technestus_month_end_state where singleton;
  if cutoff is null then if tg_op='DELETE' then return old;end if;return new;end if;
  if tg_op='UPDATE' and new.module is distinct from old.module then raise exception 'Posting sections cannot be changed while a period is closed';end if;
  if old_active then before_date:=public.technestus_period_module_date(m,before_row);end if;
  if new_active then after_date:=public.technestus_period_module_date(m,after_row);end if;
  if (old_active and before_date is null) or (new_active and after_date is null) then
    if old_active and before_date is null and new_active and after_date>cutoff then null;
    else raise exception 'Use a valid posting date or ask the owner to review the closed period';end if;
  end if;

  -- A later collection can refresh a linked sale's paid/balance display without
  -- moving its original pickup cash or changing the closed-period entry.
  if m='sales' and tg_op='UPDATE' and old_active and new_active
    and before_row ? 'reservation_id' and before_row ? 'paid'
    and (after_row - array['pickupPayment','paid','balance']) is not distinct from
        (before_row - array['pickupPayment','paid','balance'])
    and public.technestus_period_value(after_row->>'pickupPayment')=
        public.technestus_period_value(coalesce(before_row->>'pickupPayment',before_row->>'paid'))
    then return new;end if;

  -- An old supplier bill can be paid in a new period; its original amount and
  -- prior payments stay frozen. The dated payment list is the source for the ledger.
  if m='payables' and tg_op='UPDATE' and old_active and new_active
    and (after_row - array['payments','paid']) is not distinct from (before_row - array['payments','paid'])
    then
      select coalesce(jsonb_agg(x.v order by x.v::text),'[]'::jsonb) into old_locked
        from jsonb_array_elements(coalesce(before_row->'payments','[]'::jsonb)) x(v)
        where public.technestus_period_date(x.v->>'date')<=cutoff or public.technestus_period_date(x.v->>'date') is null;
      select coalesce(jsonb_agg(x.v order by x.v::text),'[]'::jsonb) into new_locked
        from jsonb_array_elements(coalesce(after_row->'payments','[]'::jsonb)) x(v)
        where public.technestus_period_date(x.v->>'date')<=cutoff or public.technestus_period_date(x.v->>'date') is null;
      if old_locked=new_locked then return new;end if;
      raise exception 'A supplier payment in a closed month cannot be changed; add an open-period correction';
  end if;
  if m='payables' and (
    exists(select 1 from jsonb_array_elements(coalesce(before_row->'payments','[]'::jsonb)) x(v)
      where old_active and (public.technestus_period_date(x.v->>'date') is null or public.technestus_period_date(x.v->>'date')<=cutoff))
    or exists(select 1 from jsonb_array_elements(coalesce(after_row->'payments','[]'::jsonb)) x(v)
      where new_active and (public.technestus_period_date(x.v->>'date') is null or public.technestus_period_date(x.v->>'date')<=cutoff))
   ) then raise exception 'This supplier bill includes a payment in a closed period';end if;

  if (before_date<=cutoff) or (after_date<=cutoff) then
    raise exception 'This month is closed. Post an open-period correction or ask the owner to reopen it.';
  end if;

  if m in('sales','invoices') then
    a:=case when old_active then nullif(before_row->>(case when m='sales' then 'invoice' else 'number' end),'') end;
    b:=case when new_active then nullif(after_row->>(case when m='sales' then 'invoice' else 'number' end),'') end;
    if a is distinct from b then
      refs:=array[a,b];
      if exists(select 1 from public.app_records r where not r.deleted and
       ((r.module='receipts' and r.payload->>'invoice'=any(refs)) or
        (m='sales' and r.module='invoices' and r.payload->>'number'=any(refs)))
       and public.technestus_period_module_date(r.module,r.payload)<=cutoff) then
        raise exception 'This invoice link would change a closed-period posting';
      end if;
    end if;
  end if;
  if tg_op='DELETE' then return old;end if;
  return new;
end;
$$;
create trigger technestus_month_end_record_guard before insert or update or delete on public.app_records
  for each row execute function public.technestus_enforce_month_end();
create trigger technestus_month_end_movement_guard before insert on public.technestus_batch_movements
  for each row execute function public.technestus_enforce_month_end();

create function public.technestus_month_end_read(p_end date default null)
returns jsonb language plpgsql stable security definer set search_path=''
as $$
declare cfg public.technestus_month_end_state%rowtype; recent jsonb;
begin
  if not public.is_super_admin() then raise exception 'Only the Super Admin can review month-end closing';end if;
  select * into cfg from public.technestus_month_end_state where singleton;
  select coalesce(jsonb_agg(to_jsonb(e) order by e.id desc),'[]'::jsonb) into recent from (
    select v.id::text id,v.event_kind,v.month_end,v.note,v.evidence,v.occurred_at,
     coalesce(nullif(p.full_name,''),'Super Admin') as actor_name
    from public.technestus_month_end_events v left join public.profiles p on p.id=v.actor order by v.id desc limit 24
  ) e;
  return jsonb_build_object('cutoff',cfg.closed_through,'activeCloseId',cfg.active_close_id::text,'history',recent,
    'cashCheck',case when p_end is not null then public.technestus_month_end_cash(p_end) else null end,
    'lastFinishedMonthEnd',(date_trunc('month',now() at time zone 'Africa/Nairobi')::date-1));
end;
$$;

create function public.technestus_month_end_change(
 p_action text,p_end date,p_expected date,p_actual_cash numeric default null,p_actual_bank numeric default null,
 p_record_birds integer default null,p_counted_birds integer default null,p_reference text default null,
 p_note text default null,p_reviewed boolean default false
)
returns jsonb language plpgsql security definer set search_path=''
as $$
declare cfg public.technestus_month_end_state%rowtype; selected public.technestus_month_end_events%rowtype;
  check_cash jsonb; evidence jsonb; act_id bigint; last_cutoff date; detail text:=btrim(p_note); ref text:=btrim(p_reference);
begin
  if auth.uid() is null or not public.is_super_admin() then raise exception 'Only the Super Admin can close or reopen a month';end if;
  perform pg_advisory_xact_lock(hashtextextended('technestus_month_end_cutoff',0));
  select * into cfg from public.technestus_month_end_state where singleton for update;
  if cfg.closed_through is distinct from p_expected then return jsonb_build_object('status','conflict');end if;
  if p_action='close' then
    if p_end is null or p_end<>(date_trunc('month',p_end::timestamp)+interval '1 month - 1 day')::date
      or p_end>=(date_trunc('month',now() at time zone 'Africa/Nairobi'))::date or (cfg.closed_through is not null and p_end<=cfg.closed_through)
      then raise exception 'Choose a finished month after the current closing cutoff';end if;
    if p_reviewed is distinct from true or ref is null or length(ref) not between 3 and 240
      or detail is null or length(detail) not between 8 and 1000
      or p_actual_cash is null or p_actual_cash not between 0 and 999999999999.99 or scale(p_actual_cash)>2
      or p_actual_bank is null or p_actual_bank not between -999999999999.99 and 999999999999.99 or scale(p_actual_bank)>2
      or p_record_birds is null or p_counted_birds is null or p_record_birds not between 0 and 10000000 or p_counted_birds<>p_record_birds
      then raise exception 'Finish the cash and stock checks, add an evidence reference and explain the close';end if;
    check_cash:=public.technestus_month_end_cash(p_end);
    if (check_cash->>'undated')::integer>0 then raise exception 'Correct undated financial records before closing';end if;
    if (check_cash->>'cash')::numeric<>p_actual_cash or (check_cash->>'bankMobile')::numeric<>p_actual_bank then
      raise exception 'Statement and cash-count totals do not match the ERP. Reconcile before closing.';
    end if;
    evidence:=check_cash||jsonb_build_object('actualCash',p_actual_cash,'actualBankMobile',p_actual_bank,
      'birdsPerRecords',p_record_birds,'physicalBirds',p_counted_birds,'reference',ref,'reviewed',true);
    insert into public.technestus_month_end_events(event_kind,month_end,related_id,actor,note,evidence)
      values('close',p_end,cfg.active_close_id,auth.uid(),detail,evidence) returning id into act_id;
    update public.technestus_month_end_state set active_close_id=act_id,closed_through=p_end where singleton;
    last_cutoff:=p_end;
  elsif p_action='reopen' then
    if cfg.active_close_id is null or p_end is distinct from cfg.closed_through or detail is null or length(detail) not between 8 and 1000 then
      raise exception 'Choose the latest closed period and enter a reason to reopen it';end if;
    select * into strict selected from public.technestus_month_end_events where id=cfg.active_close_id;
    select month_end into last_cutoff from public.technestus_month_end_events where id=selected.related_id;
    insert into public.technestus_month_end_events(event_kind,month_end,related_id,actor,note,evidence)
      values('reopen',p_end,selected.id,auth.uid(),detail,jsonb_build_object('remainingCutoff',last_cutoff)) returning id into act_id;
    update public.technestus_month_end_state set active_close_id=selected.related_id,closed_through=last_cutoff where singleton;
  else raise exception 'Invalid month-end action';end if;
  insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
   values(auth.uid(),'month_end',p_end::text,'create',jsonb_build_object('closedThrough',cfg.closed_through),
    jsonb_build_object('event',p_action,'closedThrough',last_cutoff,'closureEvent',act_id,'reason',detail,'evidence',evidence));
  return jsonb_build_object('status','ok','cutoff',last_cutoff,'eventId',act_id::text);
end;
$$;

revoke all on function public.technestus_period_date(text),public.technestus_period_value(text),
  public.technestus_period_module_date(text,jsonb),public.technestus_month_end_cash(date),public.technestus_enforce_month_end(),
  public.technestus_month_end_read(date),
  public.technestus_month_end_change(text,date,date,numeric,numeric,integer,integer,text,text,boolean)
 from public,anon,authenticated;
grant execute on function public.technestus_month_end_read(date),
  public.technestus_month_end_change(text,date,date,numeric,numeric,integer,integer,text,text,boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
