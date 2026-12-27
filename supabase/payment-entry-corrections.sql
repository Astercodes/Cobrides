-- Run after the existing shared-ledger and finance migrations. No money is transferred.
begin;
-- Private, append-only corrections. Original payment and refund rows are never changed.
create table if not exists public.cb_payment_entry_corrections(
 id uuid primary key default gen_random_uuid(),expense_id uuid not null references public.cb_shared_expenses on delete restrict,
 payment_id uuid not null unique references public.cb_shared_payments on delete restrict,
 reason text not null,created_by uuid not null references auth.users,created_at timestamptz not null default now()
);
create table if not exists public.cb_payment_correction_replacements(
 correction_id uuid primary key references public.cb_payment_entry_corrections on delete restrict,
 payment_id uuid not null unique references public.cb_shared_payments on delete restrict
);
alter table public.cb_payment_entry_corrections enable row level security;
alter table public.cb_payment_correction_replacements enable row level security;
revoke all on public.cb_payment_entry_corrections,public.cb_payment_correction_replacements from public,anon,authenticated;
create or replace view public.cb_active_shared_payments as
 select p.* from public.cb_shared_payments p where not exists(select 1 from public.cb_payment_entry_corrections c where c.payment_id=p.id);
revoke all on public.cb_active_shared_payments from public,anon,authenticated;
create or replace function public.cb_payment_journal(p_expense uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare pid uuid;result jsonb;
begin
 select project_id into pid from public.cb_shared_expenses where id=p_expense;
 if not coalesce(public.cb_project_access(pid,'read') and public.cb_project_access(pid,'finance'),false) then raise exception 'Financial access required' using errcode='42501';end if;
 select coalesce(jsonb_agg(to_jsonb(p)||jsonb_build_object(
  'voided_at',c.created_at,'void_reason',c.reason,'voided_by',c.created_by,
  'voided_by_name',case when c.id is not null then coalesce(pr.full_name,'Wedding team member') end,'correction_id',c.id,'replacement_id',r.payment_id,
  'correction_of',previous.payment_id,'correction_reason',previous.reason
 ) order by p.created_at,p.id),'[]') into result
 from public.cb_shared_payments p
 left join public.cb_payment_entry_corrections c on c.payment_id=p.id
 left join public.cb_payment_correction_replacements r on r.correction_id=c.id
 left join public.cb_profiles pr on pr.user_id=c.created_by
 left join public.cb_payment_correction_replacements replacement on replacement.payment_id=p.id
 left join public.cb_payment_entry_corrections previous on previous.id=replacement.correction_id
 where p.expense_id=p_expense;
 return result;
end;$$;
revoke all on function public.cb_payment_journal(uuid) from public,anon,authenticated;

-- Update installed projections without replacing optional retail, travel, home or document features.
do $patch$
declare f record;definition text;
begin
 for f in select p.oid,p.proname from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and p.proname like 'cb_%' and p.proname not in ('cb_payment_journal','cb_correct_shared_payment','cb_document_catalog','cb_document_action') loop
  definition=pg_get_functiondef(f.oid);
  if position('public.cb_shared_payments' in definition)=0 then continue;end if;
  definition=replace(definition,$old$select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at,p.id),'[]') from public.cb_shared_payments p where p.expense_id=e.id$old$,'select public.cb_payment_journal(e.id)');
  definition=regexp_replace(definition,'\m(from|join)\s+public\.cb_shared_payments\M','\1 public.cb_active_shared_payments','gi');
  if f.proname='cb_shared_ledger' then
   definition=replace(definition,$old$'editable',public.cb_project_access(p_project,'write'),$old$,$new$'editable',public.cb_project_access(p_project,'write'),'corrections_enabled',true,$new$);
  end if;
  if f.proname='cb_shared_financial_report' then
   definition=replace(definition,$old$select p.id,p.expense_id,e.title as expense,e.vendor,e.currency,p.kind,p.amount,p.paid_on,p.method,p.reference,p.note,p.original_id,p.created_at from public.cb_active_shared_payments p join expenses e on e.id=p.expense_id$old$,$new$select p.*,e.title as expense,e.vendor,e.currency from expenses e cross join lateral jsonb_to_recordset(public.cb_payment_journal(e.id)) as p(id uuid,expense_id uuid,kind text,amount numeric,paid_on date,method text,reference text,note text,original_id uuid,created_at timestamptz,voided_at timestamptz,void_reason text,voided_by uuid,voided_by_name text,replacement_id uuid,correction_of uuid,correction_reason text)$new$);
  end if;
  execute definition;
 end loop;
end;$patch$;
create or replace function public.cb_correct_shared_payment(p_payment uuid,p_revision bigint,p_client uuid,p_reason text,p_replacement jsonb,p_confirm boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare original public.cb_shared_payments;e public.cb_shared_expenses;pid uuid;prior public.cb_shared_ledger_writes;payload jsonb;result jsonb;correction uuid;replacement uuid;written jsonb;net numeric;reason text;
begin
 select e0.project_id into pid from public.cb_shared_payments p join public.cb_shared_expenses e0 on e0.id=p.expense_id where p.id=p_payment;
 perform 1 from public.cb_projects where id=pid for update;
 if not coalesce(public.cb_project_access(pid,'read') and public.cb_project_access(pid,'finance') and public.cb_project_access(pid,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','payment-entry-correction','payment',p_payment,'revision',p_revision,'reason',p_reason,'replacement',p_replacement,'confirm',p_confirm);
 if p_client is null then raise exception 'Save request ID required';end if;
 select * into prior from public.cb_shared_ledger_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prior.payload is distinct from payload then raise exception 'Correction changed during retry' using errcode='PT409';end if;return prior.response;end if;
 select * into original from public.cb_shared_payments where id=p_payment;
 select * into e from public.cb_shared_expenses where id=original.expense_id;
 if e.revision is distinct from p_revision then raise exception 'Expense changed. Refresh before correcting this entry.' using errcode='PT409';end if;
 if e.reconciled then raise exception 'Reopen reconciliation before correcting a journal entry';end if;
 if exists(select 1 from public.cb_payment_entry_corrections where payment_id=p_payment) then raise exception 'This entry was already corrected. Open the current journal.' using errcode='PT409';end if;
 if p_confirm is distinct from true then raise exception 'Confirm this is a recording correction, not money returned or transferred';end if;
 reason=btrim(coalesce(p_reason,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279));
 if length(reason) not between 1 and 4000 or octet_length(coalesce(p_reason,''))>16000 then raise exception 'Add a meaningful correction reason';end if;
 if original.kind='Payment' and exists(select 1 from public.cb_active_shared_payments where original_id=p_payment) then raise exception 'Correct the linked refund entries first, then correct this payment';end if;
 if p_replacement is not null then
  if jsonb_typeof(p_replacement) is distinct from 'object' or p_replacement->>'kind' is distinct from original.kind then raise exception 'The replacement must keep the original entry type';end if;
  if original.kind='Refund' and p_replacement->>'originalId' is distinct from original.original_id::text then raise exception 'A corrected refund must keep its original payment link';end if;
 end if;
 insert into public.cb_payment_entry_corrections(expense_id,payment_id,reason,created_by) values(e.id,original.id,reason,auth.uid()) returning id into correction;
 if p_replacement is not null then
  written=public.cb_record_shared_payment(e.id,e.revision,gen_random_uuid(),p_replacement);replacement=(written->>'payment')::uuid;
  insert into public.cb_payment_correction_replacements(correction_id,payment_id) values(correction,replacement);
  select * into e from public.cb_shared_expenses where id=e.id;
 else
  update public.cb_shared_expenses set revision=revision+1,updated_at=now() where id=e.id returning * into e;
  insert into public.cb_shared_ledger_versions values(e.id,e.revision,auth.uid(),to_jsonb(e),now());
 end if;
 select coalesce(sum(case when p.kind='Payment' then p.amount else -p.amount end),0) into net from public.cb_active_shared_payments p where p.expense_id=e.id;
 if net<0 or net>coalesce(e.settlement_total,e.agreed_total) then raise exception 'Correction would put net payments outside the current commitment. Review the settlement first.';end if;
 result=jsonb_build_object('expense',e.id,'revision',e.revision,'correction',correction,'original',original.id,'replacement',replacement,'net_paid',net);
 insert into public.cb_shared_ledger_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Shared payment entry corrected',array['finance']);
 return result;
end;$$;
revoke all on function public.cb_correct_shared_payment(uuid,bigint,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.cb_correct_shared_payment(uuid,bigint,uuid,text,jsonb,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
