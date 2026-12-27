-- Required review descriptions must contain visible text. Existing journals and agreements are preserved.
begin;
create or replace function public.cb_adjust_expense_settlement(p_expense uuid,p_revision bigint,p_client uuid,p_total numeric,p_reason text,p_confirm boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.cb_shared_expenses;pid uuid;prev public.cb_shared_ledger_writes;payload jsonb;result jsonb;net numeric;
begin
 select project_id into pid from public.cb_shared_expenses where id=p_expense;perform 1 from public.cb_projects where id=pid for update;
 if not coalesce(public.cb_project_access(pid,'finance') and public.cb_project_access(pid,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','settlement','expense',p_expense,'revision',p_revision,'total',p_total,'reason',p_reason,'confirm',p_confirm);
 if p_client is null then raise exception 'Save request ID required';end if;
 select * into prev from public.cb_shared_ledger_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 select * into e from public.cb_shared_expenses where id=p_expense;
 if e.revision is distinct from p_revision then raise exception 'Expense changed. Refresh before adjusting the settlement.' using errcode='PT409';end if;
 if e.reconciled then raise exception 'Reopen reconciliation before adjusting the settlement';end if;
 if p_confirm is distinct from true then raise exception 'Confirm the revised agreement with the vendor';end if;
 if p_total is null or p_total::text in ('NaN','Infinity','-Infinity') or p_total<0 or p_total>1000000000000 or p_total<>round(p_total,2) then raise exception 'Enter a nonnegative total with at most two decimals';end if;
 if length(btrim(coalesce(p_reason,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 4000 then raise exception 'Add the reason for the revised settlement';end if;
 if p_total=coalesce(e.settlement_total,e.agreed_total) then raise exception 'The settlement amount has not changed';end if;
 select coalesce(sum(case when p.kind='Payment' then p.amount else -p.amount end),0) into net from public.cb_active_shared_payments p where p.expense_id=e.id;
 if p_total<net then raise exception 'Record the received refund first; settlement cannot be lower than net payments';end if;
 insert into public.cb_expense_settlements(expense_id,previous_total,new_total,reason,revision,created_by) values(e.id,coalesce(e.settlement_total,e.agreed_total),p_total,btrim(p_reason,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),e.revision+1,auth.uid());
 update public.cb_shared_expenses set settlement_total=p_total,revision=revision+1,updated_at=now() where id=e.id returning * into e;
 insert into public.cb_shared_ledger_versions values(e.id,e.revision,auth.uid(),to_jsonb(e),now());result=to_jsonb(e);insert into public.cb_shared_ledger_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Shared expense settlement updated',array['finance']);return result;
end;$$;

create or replace function public.cb_reconcile_shared_expense(p_expense uuid,p_revision bigint,p_client uuid,p_reconciled boolean,p_note text) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.cb_shared_expenses;pid uuid;prev public.cb_shared_ledger_writes;payload jsonb;result jsonb;net numeric;
begin
 select project_id into pid from public.cb_shared_expenses where id=p_expense;perform 1 from public.cb_projects where id=pid for update;
 if not coalesce(public.cb_project_access(pid,'finance') and public.cb_project_access(pid,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','reconcile','expense',p_expense,'revision',p_revision,'reconciled',p_reconciled,'note',p_note);
 if p_client is null then raise exception 'Save request ID required';end if;
 select * into prev from public.cb_shared_ledger_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 select * into e from public.cb_shared_expenses where id=p_expense;
 if e.revision is distinct from p_revision then raise exception 'Expense changed. Refresh before reconciling.' using errcode='PT409';end if;
 if p_reconciled is null or length(btrim(coalesce(p_note,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 4000 then raise exception 'Add a reconciliation or reopening note';end if;
 select coalesce(sum(case when kind='Payment' then amount else -amount end),0) into net from public.cb_active_shared_payments where expense_id=e.id;
 if p_reconciled and net<>coalesce(e.settlement_total,e.agreed_total) then raise exception 'Only a fully settled expense can be reconciled';end if;
 update public.cb_shared_expenses set reconciled=p_reconciled,reconciliation_note=btrim(p_note,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),revision=revision+1,updated_at=now() where id=e.id returning * into e;
 insert into public.cb_shared_ledger_versions values(e.id,e.revision,auth.uid(),to_jsonb(e),now());result=to_jsonb(e);insert into public.cb_shared_ledger_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Shared expense reconciliation updated',array['finance']);return result;
end;$$;

create or replace function public.cb_replace_expense_schedule(p_expense uuid,p_revision bigint,p_client uuid,p_schedule jsonb,p_reason text,p_confirm boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare e public.cb_shared_expenses;pid uuid;prev public.cb_shared_ledger_writes;payload jsonb;result jsonb;m jsonb;total numeric:=0;ids text[]:=array[]::text[];amount numeric;
begin
 select project_id into pid from public.cb_shared_expenses where id=p_expense;perform 1 from public.cb_projects where id=pid for update;
 if not coalesce(public.cb_project_access(pid,'finance') and public.cb_project_access(pid,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','schedule','expense',p_expense,'revision',p_revision,'schedule',p_schedule,'reason',p_reason,'confirm',p_confirm);
 if p_client is null then raise exception 'Save request ID required';end if;
 select * into prev from public.cb_shared_ledger_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 select * into e from public.cb_shared_expenses where id=p_expense;
 if e.revision is distinct from p_revision then raise exception 'Expense changed. Refresh before reviewing the schedule.' using errcode='PT409';end if;
 if e.reconciled then raise exception 'Reopen reconciliation before reviewing the schedule';end if;
 if exists(select 1 from public.cb_vendor_bookings where id=e.booking_id and status='Cancelled') then raise exception 'Cancelled bookings do not generate payment reminders';end if;
 if p_confirm is distinct from true then raise exception 'Confirm the revised payment dates with the vendor';end if;
 if length(btrim(coalesce(p_reason,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 4000 then raise exception 'Add a reason for the schedule review';end if;
 if jsonb_typeof(p_schedule) is distinct from 'array' or octet_length(p_schedule::text)>20000 then raise exception 'Enter a valid payment schedule';end if;
 if jsonb_array_length(p_schedule)>12 then raise exception 'Use up to twelve payment deadlines';end if;
 for m in select value from jsonb_array_elements(p_schedule) loop
  if jsonb_typeof(m) is distinct from 'object' or m-array['id','title','amount','due']::text[]<>'{}' or jsonb_typeof(m->'id') is distinct from 'string' or coalesce(m->>'id','') !~ '^[A-Za-z0-9_-]{1,80}$' or m->>'id'=any(ids) then raise exception 'Each deadline needs a unique valid ID';end if;
  if jsonb_typeof(m->'title') is distinct from 'string' or length(btrim(coalesce(m->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 120 or jsonb_typeof(m->'amount') is distinct from 'number' or jsonb_typeof(m->'due') is distinct from 'string' or coalesce(m->>'due','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Each deadline needs a name, amount and date';end if;
  perform (m->>'due')::date;amount=(m->>'amount')::numeric;
  if amount<=0 or amount>1000000000000 or amount<>round(amount,2) then raise exception 'Deadline amounts must be positive with at most two decimals';end if;
  total=total+amount;ids=array_append(ids,m->>'id');
 end loop;
 if jsonb_array_length(p_schedule)>0 and total<>coalesce(e.settlement_total,e.agreed_total) then raise exception 'Payment deadlines must total the current commitment, including payments already made';end if;
 insert into public.cb_expense_schedule_changes(expense_id,previous_schedule,new_schedule,commitment_total,reason,revision,created_by) values(e.id,e.schedule,p_schedule,coalesce(e.settlement_total,e.agreed_total),btrim(p_reason,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),e.revision+1,auth.uid());
 update public.cb_shared_expenses set schedule=p_schedule,schedule_total=coalesce(settlement_total,agreed_total),revision=revision+1,updated_at=now() where id=e.id returning * into e;
 insert into public.cb_shared_ledger_versions values(e.id,e.revision,auth.uid(),to_jsonb(e),now());result=to_jsonb(e);insert into public.cb_shared_ledger_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Shared payment schedule reviewed',array['finance']);return result;
end;$$;
notify pgrst,'reload schema';
commit;
