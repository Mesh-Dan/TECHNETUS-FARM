begin;
create schema technestus_hatch_correction;
revoke all on schema technestus_hatch_correction from public,anon,authenticated;
create table technestus_hatch_correction.permit(
 transaction_id bigint not null,module text not null,record_id text not null,old_payload jsonb not null,new_payload jsonb not null,
 primary key(transaction_id,module,record_id)
);
alter table technestus_hatch_correction.permit enable row level security;
revoke all on technestus_hatch_correction.permit from public,anon,authenticated;
create or replace function public.technestus_protect_batch_chain()
returns trigger language plpgsql security definer set search_path=''
as $$
declare original integer; transferred bigint;
begin
  if tg_op='UPDATE' and not old.deleted and not new.deleted and old.module=new.module and old.record_id=new.record_id and
     exists(select 1 from technestus_hatch_correction.permit p where p.transaction_id=txid_current() and p.module=old.module
          and p.record_id=old.record_id and p.old_payload=old.payload and p.new_payload=new.payload) then
     delete from technestus_hatch_correction.permit p where p.transaction_id=txid_current() and p.module=old.module and p.record_id=old.record_id;
     return new;
  end if;
  if tg_op in('UPDATE','DELETE') then
    if old.module='hatches' and exists(select 1 from public.technestus_hatch_cost_basis where hatch_id=old.record_id) then
       if tg_op='DELETE' or new.deleted or (new.payload- 'notes') is distinct from (old.payload- 'notes') then
         raise exception 'A hatch with linked chick movements cannot be deleted or rewritten';
       end if;
    end if;
    if old.module in('brooding','birds') and old.payload ? 'chainMovementId' then
      if tg_op='DELETE' or new.deleted or new.module is distinct from old.module or new.record_id is distinct from old.record_id
        or (new.payload - array['current','feedCost','medCost','otherCost','location']) is distinct from
           (old.payload - array['current','feedCost','medCost','otherCost','location']) and old.module='brooding'
        or (new.payload - array['quantity','location']) is distinct from
           (old.payload - array['quantity','location']) and old.module='birds'
       then raise exception 'Linked batch identity and cost cannot be overwritten or deleted'; end if;
       select quantity into original from public.technestus_batch_movements where id::text=old.record_id;
       if old.module='brooding' then
         select coalesce(sum(quantity),0) into transferred from public.technestus_batch_movements
           where from_module='brooding' and from_id=old.record_id;
         if coalesce(new.payload->>'current','') !~ '^[0-9]{1,7}$' or (new.payload->>'current')::integer>original-transferred
          then raise exception 'Live brooding count is above the birds remaining from this movement'; end if;
       elsif coalesce(new.payload->>'quantity','') !~ '^[0-9]{1,7}$' or (new.payload->>'quantity')::integer>original then
         raise exception 'Bird stock count is above the original movement';
       end if;
    end if;
  end if;
  if tg_op in('INSERT','UPDATE') then
    if new.module in('brooding','birds') and new.payload ? 'chainMovementId' and not exists(
      select 1 from public.technestus_batch_movements where id::text=new.record_id and to_module=new.module
      and hatch_id=new.payload->>'chainHatchId' and id::text=new.payload->>'chainMovementId'
    ) then raise exception 'Linked batches must be created from a chick movement'; end if;
    return new;
  end if;
  return old;
end;
$$;
create function technestus_hatch_correction.apply(p_id text,p_version bigint,p_count integer,p_reason text,p_sync boolean)
returns jsonb language plpgsql volatile security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); h public.app_records%rowtype; b public.app_records%rowtype;
 basis public.technestus_hatch_cost_basis%rowtype; mv public.technestus_batch_movements%rowtype;
 actual date; cutoff date; old_count integer; set_count integer; reason text; batch_moves bigint;
 hnext jsonb; bnext jsonb; stock_synced boolean:=false;
begin
 if u is null or not coalesce(public.can_module('hatches',true),false)
   or not coalesce(public.can_module('hatches',false),false)
   or not coalesce(public.can_module('brooding',false),false) then raise exception 'Hatchery edit and Brooding view access are required.';end if;
 if p_id is null or p_id !~ '^[1-9][0-9]{0,15}$' or p_version is null or p_count is null or p_count<0 or p_sync is null
 then raise exception 'Enter a valid hatch count.';end if;
 reason:=btrim(coalesce(p_reason,''));
 if length(reason)<3 or length(reason)>250 then raise exception 'Enter a short reason for the correction.';end if;
 if p_sync and not coalesce(public.can_module('brooding',true),false)
 then raise exception 'Brooding edit access is required to correct its live count.';end if;
 perform pg_advisory_xact_lock(hashtextextended('hatches:'||p_id,0));
 select * into h from public.app_records where module='hatches' and record_id=p_id and not deleted for update;
 if not found then raise exception 'This hatch is no longer available.';end if;
 if h.version is distinct from p_version then raise exception 'The hatch changed on another device. Refresh and try again.';end if;
 actual:=public.technestus_period_date(h.payload->>'actualHatchDate');
 if actual is null or coalesce(h.payload->>'hatched','') !~ '^[0-9]{1,7}$'
   or coalesce(h.payload->>'eggsSet','') !~ '^[1-9][0-9]{0,6}$' then
   raise exception 'Record a valid actual hatch result before correcting its count.';
 end if;
 old_count:=(h.payload->>'hatched')::integer;set_count:=(h.payload->>'eggsSet')::integer;
 if p_count>set_count then raise exception 'Chicks hatched cannot exceed eggs set.';end if;
 if p_count=old_count then raise exception 'Enter a different hatch count to make a correction.';end if;
 perform pg_advisory_xact_lock_shared(hashtextextended('technestus_month_end_cutoff',0));
 select closed_through into cutoff from public.technestus_month_end_state where singleton;
 if cutoff is not null and actual<=cutoff then raise exception 'The hatch is in a closed month. Reopen it before correcting the count.';end if;
 select * into basis from public.technestus_hatch_cost_basis where hatch_id=p_id for update;
 if p_sync then
   -- Only one intact transfer of the whole confirmed hatch is safe to resize.
   select count(*) into batch_moves from public.technestus_batch_movements where hatch_id=p_id;
   if batch_moves<>1 or basis.hatch_id is null or basis.saleable<>old_count or p_count=0 then
      raise exception 'The brooder cannot be adjusted automatically. Use hatch count only if it still covers the verified saleable birds.';
   end if;
   select * into mv from public.technestus_batch_movements where hatch_id=p_id for update;
   if mv.from_module<>'hatches' or mv.from_id<>p_id or mv.to_module<>'brooding' or mv.quantity<>old_count
      or mv.value<>basis.egg_cost+basis.other_cost then
      raise exception 'The brooder cannot be adjusted automatically because this hatch was split or transferred elsewhere.';
   end if;
   if cutoff is not null and mv.moved_on<=cutoff then raise exception 'The brooder transfer is in a closed month.';end if;
   select * into b from public.app_records where module='brooding' and record_id=mv.id::text and not deleted for update;
   if b.module is null or b.payload->>'chainHatchId' is distinct from p_id
      or b.payload->>'current' is distinct from old_count::text or b.payload->>'quantity' is distinct from old_count::text
      or exists(select 1 from public.technestus_batch_movements where from_module='brooding' and from_id=mv.id::text)
      or exists(select 1 from public.app_records where module='sales' and not deleted and payload->>'farmHatchId'=p_id)
      or exists(select 1 from public.app_records where module='mortality' and not deleted and
       ((payload->>'batchSource'='brooding' and payload->>'batchRecordId'=mv.id::text)
        or (payload->>'batchSource'='hatches' and payload->>'batchRecordId'=p_id))) then
       raise exception 'Brooder stock or losses have already changed. No counts were adjusted.';
   end if;
   bnext:=b.payload||jsonb_build_object('quantity',p_count,'current',p_count);
   update public.technestus_hatch_cost_basis set saleable=p_count where hatch_id=p_id;
   update public.technestus_batch_movements set quantity=p_count where id=mv.id;
   insert into technestus_hatch_correction.permit values(txid_current(),'brooding',b.record_id,b.payload,bnext);
   update public.app_records set payload=bnext,version=b.version+1,updated_by=u,updated_at=now()
    where module='brooding' and record_id=b.record_id;
   insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
   values(u,'brooding',b.record_id,'hatch_count_correction',jsonb_build_object('quantity',old_count,'hatchId',p_id),
         jsonb_build_object('quantity',p_count,'hatchId',p_id,'reason',reason)),
         (u,'batch_movements',mv.id::text,'hatch_count_correction',jsonb_build_object('quantity',old_count,'cost',mv.value),
         jsonb_build_object('quantity',p_count,'cost',mv.value,'reason',reason));
   stock_synced:=true;
 elsif basis.hatch_id is not null and p_count<basis.saleable then
   raise exception 'The corrected hatch count is below the verified saleable count. Review the linked batch before changing it.';
 end if;
 hnext:=h.payload||jsonb_build_object('hatched',p_count,'rate',round(p_count::numeric*100/set_count,1));
 insert into technestus_hatch_correction.permit values(txid_current(),'hatches',p_id,h.payload,hnext);
 update public.app_records set payload=hnext,version=h.version+1,updated_by=u,updated_at=now() where module='hatches' and record_id=p_id;
 insert into public.audit_log(actor,module,record_id,action,old_value,new_value)
   values(u,'hatches',p_id,'hatch_count_correction',jsonb_build_object('hatched',old_count,'rate',h.payload->'rate'),
          jsonb_build_object('hatched',p_count,'rate',hnext->'rate','reason',reason,'brooderAdjusted',stock_synced));
 if exists(select 1 from technestus_hatch_correction.permit where transaction_id=txid_current()) then raise exception 'Correction could not be verified.';end if;
 return jsonb_build_object('hatched',p_count,'brooderAdjusted',stock_synced,'brooderId',b.record_id);
end $$;
create function public.technestus_correct_hatch_count(p_id text,p_version bigint,p_count integer,p_reason text,p_sync boolean)
returns jsonb language sql volatile set search_path='' as $$
 select technestus_hatch_correction.apply(p_id,p_version,p_count,p_reason,p_sync)
$$;
revoke execute on function technestus_hatch_correction.apply(text,bigint,integer,text,boolean),
 public.technestus_correct_hatch_count(text,bigint,integer,text,boolean) from public,anon,authenticated;
grant usage on schema technestus_hatch_correction to authenticated;
grant execute on function technestus_hatch_correction.apply(text,bigint,integer,text,boolean),
 public.technestus_correct_hatch_count(text,bigint,integer,text,boolean) to authenticated;
commit;
