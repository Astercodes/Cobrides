-- Reject whitespace-only required financial descriptions; preserve all existing pledges, receipts and support.
begin;
create or replace function public.cb_save_contribution(p_project uuid,p_id uuid,p_revision bigint,p_client uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare c public.cb_shared_contributions;prev public.cb_contribution_writes;payload jsonb;result jsonb;amount numeric;recipient uuid;k text;got numeric;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not coalesce(public.cb_project_access(p_project,'finance') and public.cb_project_access(p_project,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','pledge','project',p_project,'id',p_id,'revision',p_revision,'data',p_data);
 if p_client is null then raise exception 'Save request ID required';end if;
 select * into prev from public.cb_contribution_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>10000 or p_data-array['title','sponsor','contributor','currency','amount','kind','due','notes','status']::text[]<>'{}' then raise exception 'Check contribution fields';end if;
 foreach k in array array['title','sponsor','contributor','currency','kind','due','notes','status'] loop if p_data ? k and jsonb_typeof(p_data->k)<>'string' then raise exception 'Contribution text fields must be text';end if;end loop;
 if length(btrim(coalesce(p_data->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 200 or length(btrim(coalesce(p_data->>'sponsor',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 200 or length(coalesce(p_data->>'notes',''))>4000 or coalesce(p_data->>'currency','') !~ '^[A-Z]{3}$' or coalesce(p_data->>'kind','') not in ('Cash','In-kind','Item sponsorship') or coalesce(p_data->>'status','Active') not in ('Active','Cancelled') then raise exception 'Check the pledge name, sponsor, currency and type';end if;
 if jsonb_typeof(p_data->'amount') is distinct from 'number' then raise exception 'Enter a contribution amount';end if;amount=(p_data->>'amount')::numeric;
 if amount<=0 or amount>1000000000000 or amount<>round(amount,2) then raise exception 'Enter a positive amount with at most two decimals';end if;
 if coalesce(p_data->>'due','')<>'' and p_data->>'due' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose a valid deadline';end if;
 recipient=nullif(p_data->>'contributor','')::uuid;if recipient is not null and not public.cb_collab_user_access(recipient,p_project,'read') then raise exception 'Choose an accepted contributor from this wedding';end if;
 if p_id is null then
  insert into public.cb_shared_contributions(project_id,title,sponsor,contributor,currency,amount,kind,due,notes,status,created_by) values(p_project,btrim(p_data->>'title',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),btrim(p_data->>'sponsor',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),recipient,p_data->>'currency',amount,p_data->>'kind',nullif(p_data->>'due','')::date,coalesce(p_data->>'notes',''),coalesce(p_data->>'status','Active'),auth.uid()) returning * into c;
 else
  select * into c from public.cb_shared_contributions where id=p_id and project_id=p_project;
  if not found then raise exception 'Contribution unavailable' using errcode='42501';end if;
  if c.revision is distinct from p_revision then raise exception 'Contribution changed. Refresh before editing.' using errcode='PT409';end if;
  select coalesce(sum(r.amount),0) into got from public.cb_contribution_receipts r where r.contribution_id=c.id and r.voided_at is null;
  if amount<got then raise exception 'Pledge cannot be below recorded receipts';end if;
  if exists(select 1 from public.cb_contribution_receipts where contribution_id=c.id) and (c.currency<>p_data->>'currency' or c.kind<>p_data->>'kind' or c.contributor is distinct from recipient) then raise exception 'Keep the currency, type and contributor of recorded receipts';end if;
  update public.cb_shared_contributions set title=btrim(p_data->>'title',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),sponsor=btrim(p_data->>'sponsor',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),contributor=recipient,currency=p_data->>'currency',amount=(p_data->>'amount')::numeric,kind=p_data->>'kind',due=nullif(p_data->>'due','')::date,notes=coalesce(p_data->>'notes',''),status=coalesce(p_data->>'status','Active'),revision=revision+1,updated_at=now() where id=c.id returning * into c;
 end if;
 result=to_jsonb(c);insert into public.cb_contribution_versions values(c.id,c.revision,auth.uid(),result,now());insert into public.cb_contribution_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(p_project,auth.uid(),'Shared contribution updated',array['finance']);return result;
end;$$;
create or replace function public.cb_void_contribution_receipt(p_receipt uuid,p_revision bigint,p_client uuid,p_reason text) returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.cb_contribution_receipts;c public.cb_shared_contributions;pid uuid;prev public.cb_contribution_writes;payload jsonb;result jsonb;
begin
 select c2.project_id into pid from public.cb_contribution_receipts r2 join public.cb_shared_contributions c2 on c2.id=r2.contribution_id where r2.id=p_receipt;perform 1 from public.cb_projects where id=pid for update;
 if not coalesce(public.cb_project_access(pid,'finance') and public.cb_project_access(pid,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','void','receipt',p_receipt,'revision',p_revision,'reason',p_reason);
 if p_client is null then raise exception 'Save request ID required';end if;select * into prev from public.cb_contribution_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 select * into r from public.cb_contribution_receipts where id=p_receipt;select * into c from public.cb_shared_contributions where id=r.contribution_id;
 if c.revision is distinct from p_revision then raise exception 'Contribution changed. Refresh before correcting a receipt.' using errcode='PT409';end if;
 if r.voided_at is not null then raise exception 'This receipt is already voided';end if;
 if length(btrim(coalesce(p_reason,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 4000 then raise exception 'Add a reason for correcting this receipt';end if;
 update public.cb_contribution_receipts set voided_at=now(),voided_by=auth.uid(),void_reason=btrim(p_reason,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)) where id=r.id;
 update public.cb_shared_contributions set revision=revision+1,updated_at=now() where id=c.id returning * into c;
 insert into public.cb_contribution_versions values(c.id,c.revision,auth.uid(),to_jsonb(c),now());result=jsonb_build_object('revision',c.revision);insert into public.cb_contribution_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Shared contribution receipt corrected',array['finance']);return result;
end;$$;
create or replace function public.cb_save_support_allocation(p_project uuid,p_id uuid,p_revision bigint,p_client uuid,p_contribution uuid,p_expense uuid,p_amount numeric,p_note text,p_release boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.cb_support_allocations;c public.cb_shared_contributions;e public.cb_shared_expenses;prev public.cb_support_allocation_writes;payload jsonb;result jsonb;received numeric;assigned numeric;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not coalesce(public.cb_project_access(p_project,'finance') and public.cb_project_access(p_project,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('project',p_project,'id',p_id,'revision',p_revision,'source',p_contribution,'expense',p_expense,'amount',p_amount,'note',p_note,'release',p_release);
 if p_client is null then raise exception 'Save request ID required';end if;select * into prev from public.cb_support_allocation_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 if p_amount is null or p_amount::text in ('NaN','Infinity','-Infinity') or p_amount<=0 or p_amount>1000000000000 or p_amount<>round(p_amount,2) or p_release is null or length(btrim(coalesce(p_note,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 4000 then raise exception 'Enter a positive amount, review note and valid action';end if;
 select * into c from public.cb_shared_contributions where id=p_contribution and project_id=p_project;select * into e from public.cb_shared_expenses where id=p_expense and project_id=p_project;
 if c.id is null or e.id is null then raise exception 'Choose a contribution and expense from this wedding';end if;
 if c.currency<>e.currency then raise exception 'Contribution and expense currencies must match';end if;
 if p_id is not null then
  select * into a from public.cb_support_allocations where id=p_id and project_id=p_project;
  if not found then raise exception 'Support assignment unavailable' using errcode='42501';end if;
  if a.revision is distinct from p_revision then raise exception 'Support assignment changed. Refresh before editing.' using errcode='PT409';end if;
  if a.status='Released' then raise exception 'Released assignments are preserved. Create a new assignment.';end if;
  if a.contribution_id<>c.id or a.expense_id<>e.id then raise exception 'Release this assignment before choosing a different source or expense';end if;
 elsif p_release then raise exception 'Choose an existing assignment to release';end if;
 if not p_release then
  if exists(select 1 from public.cb_vendor_bookings where id=e.booking_id and status='Cancelled') then raise exception 'Cancelled bookings cannot receive new support assignments';end if;
  select coalesce(sum(r.amount),0) into received from public.cb_contribution_receipts r where r.contribution_id=c.id and r.voided_at is null;
  select coalesce(sum(x.amount),0) into assigned from public.cb_support_allocations x where x.contribution_id=c.id and x.status='Active' and x.id is distinct from p_id;
  if assigned+p_amount>received then raise exception 'Assignment exceeds received support. Record receipt or release other assignments first.';end if;
  select coalesce(sum(x.amount),0) into assigned from public.cb_support_allocations x where x.expense_id=e.id and x.status='Active' and x.id is distinct from p_id;
  if assigned+p_amount>coalesce(e.settlement_total,e.agreed_total) then raise exception 'Assigned support exceeds this expense commitment';end if;
 end if;
 if p_id is null then insert into public.cb_support_allocations(project_id,contribution_id,expense_id,amount,note,created_by) values(p_project,c.id,e.id,p_amount,btrim(p_note,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),auth.uid()) returning * into a;
 else update public.cb_support_allocations set amount=case when p_release then amount else p_amount end,note=btrim(p_note,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),status=case when p_release then 'Released' else 'Active' end,revision=revision+1,updated_at=now() where id=a.id returning * into a;end if;
 result=to_jsonb(a);insert into public.cb_support_allocation_versions values(a.id,a.revision,auth.uid(),result,now());insert into public.cb_support_allocation_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(p_project,auth.uid(),'Shared support assignment reviewed',array['finance']);return result;
end;$$;
notify pgrst,'reload schema';
commit;
