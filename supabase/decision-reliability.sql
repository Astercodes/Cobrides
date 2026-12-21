-- Run after shared-decisions.sql. Preserves proposals, approvals and history.
begin;
create or replace function public.cb_save_decision(p_project uuid,p_id uuid,p_client uuid,p_revision bigint,p_title text,p_notes text,p_options jsonb,p_approvers uuid[],p_currency text,p_due date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result public.cb_decisions; option jsonb; allowed uuid;
begin
 p_title:=btrim(coalesce(p_title,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279));
 if length(p_title) not between 1 and 200 then raise exception 'Enter a decision title up to 200 characters';end if;
 perform 1 from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'write') then raise exception 'Decision editing access denied' using errcode='42501';end if;
 if p_options is null or jsonb_typeof(p_options)<>'array' or jsonb_array_length(p_options) not between 2 and 8 or octet_length(p_options::text)>24000 then raise exception 'Add between two and eight options';end if;
 for option in select jsonb_array_elements(p_options) loop
 if option-array['id','title','detail','amount']::text[]<>'{}'::jsonb or jsonb_typeof(option)<>'object' or coalesce(option->>'id','') !~ '^[a-zA-Z0-9_-]{1,80}$' or jsonb_typeof(option->'id') is distinct from 'string' or jsonb_typeof(option->'title') is distinct from 'string' or (option ? 'detail' and jsonb_typeof(option->'detail') is distinct from 'string') or length(btrim(coalesce(option->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 160 or length(coalesce(option->>'detail',''))>1500 then raise exception 'Add a name and valid ID for each option';end if;
 if option ? 'amount' and (jsonb_typeof(option->'amount')<>'number' or (option->>'amount')::numeric<0 or (option->>'amount')::numeric>1000000000000) then raise exception 'Use non-negative option prices';end if;
 end loop;
 if (select count(distinct x->>'id') from jsonb_array_elements(p_options) x)<>jsonb_array_length(p_options) then raise exception 'Options need unique IDs';end if;
 if p_approvers is null or cardinality(p_approvers) not between 1 and 20 or array_position(p_approvers,null) is not null or cardinality(p_approvers)<>(select count(distinct x) from unnest(p_approvers) x) then raise exception 'Choose between one and twenty approvers';end if;
 foreach allowed in array p_approvers loop if not public.cb_collab_user_access(allowed,p_project,'read') then raise exception 'Choose active accepted wedding teammates';end if;end loop;
 if p_id is null then
  select * into result from public.cb_decisions where project_id=p_project and client_id=p_client;
  if found then
   if result.created_by<>auth.uid() or result.title<>btrim(p_title) or result.notes is distinct from p_notes or result.options is distinct from p_options or result.approvers is distinct from p_approvers or result.currency is distinct from p_currency or result.due_date is distinct from p_due then raise exception 'Decision changed during retry' using errcode='PT409';end if;
   return public.cb_decision_summary(result.id);
  end if;
  insert into public.cb_decisions(project_id,client_id,created_by,title,notes,options,approvers,currency,due_date) values(p_project,p_client,auth.uid(),btrim(p_title),p_notes,p_options,p_approvers,p_currency,p_due) returning * into result;
 else
  update public.cb_decisions set title=btrim(p_title),notes=p_notes,options=p_options,approvers=p_approvers,currency=p_currency,due_date=p_due,revision=revision+1,updated_at=now() where id=p_id and project_id=p_project and revision=p_revision returning * into result;
  if not found then raise exception 'Proposal changed. Reload before saving.' using errcode='PT409';end if;
 end if;
 insert into public.cb_decision_versions(decision_id,revision,snapshot,actor_id) values(result.id,result.revision,to_jsonb(result),auth.uid());
 insert into public.cb_project_activity(project_id,actor_id,action) values(p_project,auth.uid(),'Shared decision proposal saved');
 return public.cb_decision_summary(result.id);
end; $$;

-- Update the deepest existing detail implementation, keeping chat-source wrappers intact.
do $migration$
declare target text;
begin
 target:=case
 when to_regprocedure('public.cb_decision_detail_before_actions(uuid,bigint)') is not null then 'cb_decision_detail_before_actions'
 when to_regprocedure('public.cb_decision_detail_before_record_links(uuid,bigint)') is not null then 'cb_decision_detail_before_record_links'
 else 'cb_decision_detail' end;
 execute replace($definition$create or replace function public.cb_decision_detail(p_id uuid,p_before bigint default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if not public.cb_decision_access(p_id) then raise exception 'Decision access denied' using errcode='42501';end if;
 select public.cb_decision_summary(p_id)||jsonb_build_object('responses',(select coalesce(jsonb_agg(jsonb_build_object('user_id',r.user_id,'option_id',r.option_id,'approved',r.approved,'at',r.at)),'[]') from public.cb_decision_responses r where r.decision_id=d.id and r.revision=d.revision),
 'people',(select coalesce(jsonb_agg(jsonb_build_object('id',u.id,'name',coalesce(p.full_name,'Wedding teammate'))),'[]') from auth.users u left join public.cb_profiles p on p.user_id=u.id where u.id=any(d.approvers)),
 'comments',(select coalesce(jsonb_agg(row order by id),'[]') from (select c.id,jsonb_build_object('id',c.id::text,'body',c.body,'author_id',c.author_id,'name',coalesce(p.full_name,'Wedding teammate'),'at',c.created_at) row from public.cb_decision_comments c left join public.cb_profiles p on p.user_id=c.author_id where c.decision_id=d.id and (p_before is null or c.id<p_before) order by c.id desc limit 50) batch),
 'history',(select coalesce(jsonb_agg(jsonb_build_object('revision',v.revision,'title',v.snapshot->>'title','options',v.snapshot->'options','currency',v.snapshot->>'currency','notes',v.snapshot->>'notes','due_date',v.snapshot->>'due_date','approvers',v.snapshot->'approvers','at',v.at,'responses',(select coalesce(jsonb_agg(jsonb_build_object('name',coalesce(p.full_name,'Wedding teammate'),'option_id',r.option_id,'approved',r.approved,'at',r.at)),'[]') from public.cb_decision_response_log r left join public.cb_profiles p on p.user_id=r.user_id where r.decision_id=v.decision_id and r.revision=v.revision),'approvals',(select count(*) from public.cb_decision_responses r where r.decision_id=v.decision_id and r.revision=v.revision and r.approved)) order by v.revision desc),'[]') from (select * from public.cb_decision_versions where decision_id=d.id order by revision desc limit 20) v),
 'editable',public.cb_project_access(d.project_id,'write'),'archived',exists(select 1 from public.cb_projects p where p.id=d.project_id and p.archived_at is not null)) into result from public.cb_decisions d where d.id=p_id;
 return result;
end; $$;$definition$,'public.cb_decision_detail(', 'public.'||target||'(');
end;
$migration$;

create or replace function public.cb_comment_decision(p_id uuid,p_client uuid,p_body text) returns void language plpgsql security definer set search_path='' as $$
declare d public.cb_decisions;previous text;
begin
 if p_body is null or length(p_body)>3000 or length(btrim(p_body,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)))=0 then raise exception 'Enter a comment up to 3000 characters';end if;
 select * into d from public.cb_decisions where id=p_id for update;
 if not found or not public.cb_decision_access(p_id) or exists(select 1 from public.cb_projects where id=d.project_id and archived_at is not null) then raise exception 'Decision discussion access denied' using errcode='42501';end if;
 select body into previous from public.cb_decision_comments where decision_id=p_id and author_id=auth.uid() and client_id=p_client;
 if found then if previous<>p_body then raise exception 'Comment changed during retry' using errcode='PT409';end if;return;end if;
 insert into public.cb_decision_comments(decision_id,author_id,client_id,body) values(p_id,auth.uid(),p_client,p_body);
end; $$;
commit;
