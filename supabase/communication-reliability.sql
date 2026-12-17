-- Cobridey communication retry reliability. Run after chat-tools.sql.
begin;
create table if not exists public.cb_chat_creation_requests(
 project_id uuid not null references public.cb_projects on delete cascade,
 user_id uuid not null references auth.users,client_id uuid not null,
 title text not null,people uuid[] not null,thread_id uuid not null references public.cb_chat_threads on delete cascade,
 primary key(project_id,user_id,client_id)
);
alter table public.cb_chat_creation_requests enable row level security;
revoke all on public.cb_chat_creation_requests from public,anon,authenticated;
create or replace function public.cb_create_chat_request(p_project uuid,p_client uuid,p_title text,p_people uuid[]) returns uuid
language plpgsql security definer set search_path='' as $$
declare prior public.cb_chat_creation_requests;chosen uuid[];tid uuid;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'read') or exists(select 1 from public.cb_projects where id=p_project and archived_at is not null) then raise exception 'Conversation access denied' using errcode='42501';end if;
 if p_client is null or p_people is null or cardinality(p_people) not between 1 and 50 or array_position(p_people,null) is not null or coalesce(p_title,'') !~ '[^[:space:]]' or length(btrim(coalesce(p_title,''))) not between 1 and 120 then raise exception 'Add a title and choose up to 50 accepted teammates';end if;
 if exists(select 1 from unnest(p_people) person where not public.cb_collab_user_access(person,p_project,'read')) then raise exception 'Choose active accepted wedding teammates';end if;
 select array_agg(person order by person) into chosen from (select distinct unnest(p_people||array[auth.uid()]) person) x;
 select * into prior from public.cb_chat_creation_requests where project_id=p_project and user_id=auth.uid() and client_id=p_client;
 if found then
  if prior.title is distinct from btrim(p_title) or prior.people is distinct from chosen then raise exception 'Conversation changed during retry. Close this form to start a new conversation.' using errcode='PT409';end if;
  if not public.cb_chat_access(prior.thread_id) then raise exception 'Conversation access denied' using errcode='42501';end if;
  return prior.thread_id;
 end if;
 tid=public.cb_create_chat(p_project,p_title,p_people);
 insert into public.cb_chat_creation_requests values(p_project,auth.uid(),p_client,btrim(p_title),chosen,tid);
 return tid;
end; $$;
revoke all on function public.cb_create_chat_request(uuid,uuid,text,uuid[]) from public,anon,authenticated;
grant execute on function public.cb_create_chat_request(uuid,uuid,text,uuid[]) to authenticated;
create or replace function public.cb_send_chat_message(p_thread uuid,p_client uuid,p_body text,p_files jsonb default '[]') returns text
language plpgsql security definer set search_path='' as $$
declare mid bigint;file jsonb;pid uuid;existing public.cb_chat_messages;
begin
 select project_id into pid from public.cb_chat_threads where id=p_thread;
 perform 1 from public.cb_projects where id=pid for update;
 if not public.cb_chat_access(p_thread) or exists(select 1 from public.cb_projects where id=pid and archived_at is not null) then raise exception 'Conversation access denied' using errcode='42501';end if;
 if p_client is null or p_body is null or length(p_body)>3000 or jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files)>3 or (p_body !~ '[^[:space:]]' and jsonb_array_length(p_files)=0) then raise exception 'Add a message or up to three files';end if;
 select * into existing from public.cb_chat_messages where thread_id=p_thread and author_id=auth.uid() and client_id=p_client;
 if found then
  if existing.body<>p_body or coalesce((select jsonb_agg(jsonb_build_object('bucket',f.bucket,'path',f.path,'name',f.name) order by f.bucket,f.path,f.name) from public.cb_chat_files f where f.message_id=existing.id),'[]'::jsonb) is distinct from (select coalesce(jsonb_agg(jsonb_build_object('bucket',value->>'bucket','path',value->>'path','name',value->>'name') order by value->>'bucket',value->>'path',value->>'name'),'[]'::jsonb) from jsonb_array_elements(p_files)) then raise exception 'Message changed during retry. Refresh before sending.';end if;
  return existing.id::text;
 end if;
 perform pg_advisory_xact_lock(hashtextextended('cb-chat-send:'||auth.uid()::text,0));
 if (select count(*) from public.cb_chat_messages where author_id=auth.uid() and created_at>now()-interval '1 minute')>=30 then raise exception 'Please wait a moment before sending more messages';end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||':files',0));
 for file in select value from jsonb_array_elements(p_files) loop
  if file->>'bucket' is distinct from 'cb-documents' or split_part(file->>'path','/',1) is distinct from auth.uid()::text
  or length(coalesce(file->>'name','')) not between 1 and 200 or not exists(select 1 from storage.objects where bucket_id='cb-documents' and name=file->>'path')
  or exists(select 1 from public.cb_file_reservations where bucket='cb-documents' and path=file->>'path' and deleting) then raise exception 'Upload your own file before sharing it';end if;
 end loop;
 insert into public.cb_chat_messages(thread_id,author_id,client_id,body) values(p_thread,auth.uid(),p_client,p_body) returning id into mid;
 for file in select value from jsonb_array_elements(p_files) loop
  insert into public.cb_chat_files(message_id,bucket,path,name) values(mid,'cb-documents',file->>'path',file->>'name') on conflict do nothing;
 end loop;
 update public.cb_chat_threads set updated_at=now() where id=p_thread;
 return mid::text;
end; $$;
notify pgrst,'reload schema';
commit;
