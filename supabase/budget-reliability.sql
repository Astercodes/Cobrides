-- Run after shared-budgets.sql. Preserves financial records and permits an explicit zero target.
begin;
create or replace function public.cb_save_shared_budget(p_project uuid,p_currency text,p_revision bigint,p_client uuid,p_target numeric,p_reserve numeric,p_plan jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare b public.cb_shared_budgets;prev public.cb_budget_writes;payload jsonb;result jsonb;k text;v jsonb;n numeric;allocated numeric:=0;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not coalesce(public.cb_project_access(p_project,'finance') and public.cb_project_access(p_project,'write'),false) then raise exception 'Planning and financial access required' using errcode='42501';end if;
 payload=jsonb_build_object('kind','budget','project',p_project,'currency',p_currency,'revision',p_revision,'target',p_target,'reserve',p_reserve,'plan',p_plan);
 if p_client is null then raise exception 'Save request ID required';end if;select * into prev from public.cb_budget_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prev.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prev.response;end if;
 if coalesce(p_currency,'') !~ '^[A-Z]{3}$' or p_target is null or p_target::text in ('NaN','Infinity','-Infinity') or p_target<0 or p_target>1000000000000 or p_target<>round(p_target,2) or p_reserve is null or p_reserve::text in ('NaN','Infinity','-Infinity') or p_reserve<0 or p_reserve>p_target or p_reserve<>round(p_reserve,2) then raise exception 'Check the currency, nonnegative target and contingency reserve';end if;
 if jsonb_typeof(p_plan) is distinct from 'object' or octet_length(p_plan::text)>6000 then raise exception 'Enter valid category targets and estimates';end if;
 for k,v in select * from jsonb_each(p_plan) loop
  if k<>all(array['venue','catering','photo','fashion','decor','music','transport','stationery','other']) or jsonb_typeof(v)<>'object' or v-array['target','unbooked']::text[]<>'{}' or jsonb_typeof(v->'target') is distinct from 'number' or jsonb_typeof(v->'unbooked') is distinct from 'number' then raise exception 'Choose valid category targets and unbooked estimates';end if;
  n=(v->>'target')::numeric;if n<0 or n>1000000000000 or n<>round(n,2) then raise exception 'Category targets must be nonnegative amounts';end if;allocated=allocated+n;
  n=(v->>'unbooked')::numeric;if n<0 or n>1000000000000 or n<>round(n,2) then raise exception 'Unbooked estimates must be nonnegative amounts';end if;
 end loop;
 if allocated+p_reserve>p_target then raise exception 'Category targets plus reserve exceed the overall budget';end if;
 select * into b from public.cb_shared_budgets where project_id=p_project and currency=p_currency;
 if coalesce(b.revision,0) is distinct from p_revision then raise exception 'Budget changed. Refresh before editing.' using errcode='PT409';end if;
 insert into public.cb_shared_budgets(project_id,currency,target,reserve,plan,updated_by) values(p_project,p_currency,p_target,p_reserve,p_plan,auth.uid()) on conflict(project_id,currency) do update set target=excluded.target,reserve=excluded.reserve,plan=excluded.plan,revision=public.cb_shared_budgets.revision+1,updated_by=auth.uid(),updated_at=now() returning * into b;
 result=to_jsonb(b);insert into public.cb_budget_versions values(p_project,p_currency,b.revision,auth.uid(),result,now());insert into public.cb_budget_writes values(auth.uid(),p_client,payload,result);insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(p_project,auth.uid(),'Shared budget reviewed',array['finance']);return result;
end;$$;
notify pgrst,'reload schema';
commit;
