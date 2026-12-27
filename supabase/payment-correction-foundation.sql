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
