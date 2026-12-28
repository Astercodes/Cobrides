-- Private server-issued inspection records for vendor submissions. Existing files/history are retained.
-- Run after vendor-deliverables.sql and vendor-coordination-reliability.sql.
begin;
update storage.buckets set allowed_mime_types=(select array_agg(distinct kind) from unnest(coalesce(allowed_mime_types,array[]::text[])||array['video/mp4','video/webm']) kind) where id='cb-vendor-deliverables';
do $video$ declare definition text; begin
 definition=pg_get_functiondef('public.cb_submit_vendor_deliverable(uuid,bigint,uuid,text,text,text)'::regprocedure);
 if strpos(definition,'''video/mp4''')=0 then definition=replace(definition,'''image/webp'',''text/plain''','''image/webp'',''video/mp4'',''video/webm'',''text/plain''');
 if strpos(definition,'''video/mp4''')=0 then raise exception 'The existing vendor submission function needs its supported-media update';end if;execute definition;end if;
end;$video$;
create table if not exists public.cb_vendor_file_inspections(
 bucket text not null check(bucket='cb-vendor-deliverables'),path text not null,owner_id uuid not null references auth.users on delete cascade,
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),mime text not null,bytes bigint not null check(bytes between 1 and 20971520),object_stamp text not null,
 inspector integer not null default 1,checked_at timestamptz not null default now(),primary key(bucket,path)
);
create table if not exists public.cb_vendor_inspection_limits(user_id uuid primary key references auth.users on delete cascade,started_at timestamptz not null default now(),quantity integer not null default 0);
alter table public.cb_vendor_file_inspections enable row level security;
alter table public.cb_vendor_inspection_limits enable row level security;
revoke all on public.cb_vendor_file_inspections,public.cb_vendor_inspection_limits from public,anon,authenticated;
create or replace function public.cb_vendor_object_stamp(p_path text) returns text language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(to_jsonb(o)->>'id',to_jsonb(o)->>'version',to_jsonb(o)->>'updated_at',o.metadata->>'size',o.metadata->>'mimetype')::text,'UTF8')),'hex') from storage.objects o where o.bucket_id='cb-vendor-deliverables' and o.name=p_path;
$$;
create or replace function public.cb_vendor_filename_valid(p_name text,p_mime text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(length(p_name) between 1 and 200 and p_name=btrim(p_name) and p_name !~ '[[:cntrl:]/\\]' and p_name !~ U&'[\202a-\202e\2066-\2069]' and lower(p_name) ~ case p_mime
 when 'application/pdf' then '\.pdf$' when 'image/jpeg' then '\.(jpg|jpeg)$' when 'image/png' then '\.png$' when 'image/webp' then '\.webp$'
 when 'text/plain' then '\.txt$' when 'text/csv' then '\.csv$' when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then '\.docx$'
 when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then '\.xlsx$' when 'video/mp4' then '\.mp4$' when 'video/webm' then '\.webm$' else '(?!)' end,false);
$$;
create or replace function public.cb_vendor_inspected(p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.cb_vendor_file_inspections i where i.bucket='cb-vendor-deliverables' and i.path=p_path and i.inspector=1 and i.object_stamp=public.cb_vendor_object_stamp(p_path)
 and not exists(select 1 from public.cb_file_reservations r where r.bucket=i.bucket and r.path=i.path and r.deleting));
$$;
create or replace function public.cb_vendor_inspection_target(p_work uuid,p_path text default null,p_submission uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare chosen text;item public.cb_vendor_submissions;obj record;w public.cb_vendor_work;v public.cb_shared_vendors;
begin
 if auth.uid() is null or not public.cb_vendor_work_access(p_work) then raise exception 'Assigned work access required' using errcode='42501';end if;
 select * into w from public.cb_vendor_work where id=p_work;select * into v from public.cb_shared_vendors where id=w.vendor_id;
 if p_submission is not null and p_path is null then
  select * into item from public.cb_vendor_submissions where id=p_submission and work_id=p_work;
  if not found then raise exception 'Submission access denied' using errcode='42501';end if;chosen=item.path;
 elsif p_path is not null and p_submission is null and split_part(p_path,'/',1)=auth.uid()::text then
  if v.archived or w.status='Cancelled' or not exists(select 1 from public.cb_projects where id=v.project_id and archived_at is null) then raise exception 'This work is not accepting submissions' using errcode='42501';end if;chosen=p_path;
 else raise exception 'Submission access denied' using errcode='42501';end if;
 if chosen !~ '^[0-9a-f-]{36}/[0-9a-f]{64}-[a-z0-9_]+$' then raise exception 'Upload the original file again before sharing it';end if;
 select metadata into obj from storage.objects where bucket_id='cb-vendor-deliverables' and name=chosen;
 if not found or exists(select 1 from public.cb_file_reservations where bucket='cb-vendor-deliverables' and path=chosen and deleting) then raise exception 'Submission file unavailable' using errcode='42501';end if;
 return jsonb_build_object('bucket','cb-vendor-deliverables','path',chosen,'owner',split_part(chosen,'/',1),'bytes',(obj.metadata->>'size')::bigint,'mime',split_part(lower(obj.metadata->>'mimetype'),';',1),'stamp',public.cb_vendor_object_stamp(chosen),'verified',public.cb_vendor_inspected(chosen),'name',item.name);
end;$$;
create or replace function public.cb_consume_vendor_inspection() returns boolean language plpgsql security definer set search_path='' as $$
declare item public.cb_vendor_inspection_limits;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501';end if;
 insert into public.cb_vendor_inspection_limits(user_id) values(auth.uid()) on conflict do nothing;
 select * into item from public.cb_vendor_inspection_limits where user_id=auth.uid() for update;
 if item.started_at<=now()-interval '1 hour' then update public.cb_vendor_inspection_limits set started_at=now(),quantity=1 where user_id=auth.uid();return true;end if;
 if item.quantity>=60 then return false;end if;
 update public.cb_vendor_inspection_limits set quantity=quantity+1 where user_id=auth.uid();return true;
end;$$;
create or replace function public.cb_record_vendor_inspection(p_owner uuid,p_path text,p_hash text,p_mime text,p_bytes bigint,p_stamp text) returns void language plpgsql security definer set search_path='' as $$
declare obj record;stamp text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text||':files',0));
 select metadata into obj from storage.objects where bucket_id='cb-vendor-deliverables' and name=p_path;
 if not found or p_owner is null or p_path is null or p_hash is null or p_mime is null or p_bytes is null or p_stamp is null
 or p_path<>p_owner::text||'/'||p_hash||'-'||regexp_replace(p_mime,'[^a-zA-Z0-9]','_','g') or p_hash !~ '^[0-9a-f]{64}$' or p_bytes not between 1 and 20971520
 or (obj.metadata->>'size')::bigint is distinct from p_bytes or split_part(lower(obj.metadata->>'mimetype'),';',1) is distinct from p_mime
 or not public.cb_vendor_filename_valid('file.'||case p_mime when 'application/pdf' then 'pdf' when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'text/plain' then 'txt' when 'text/csv' then 'csv' when 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' then 'docx' when 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' then 'xlsx' when 'video/mp4' then 'mp4' when 'video/webm' then 'webm' else 'invalid' end,p_mime)
 or exists(select 1 from public.cb_file_reservations where bucket='cb-vendor-deliverables' and path=p_path and deleting) then raise exception 'File changed during inspection';end if;
 stamp=public.cb_vendor_object_stamp(p_path);if stamp is distinct from p_stamp then raise exception 'File changed during inspection';end if;
 insert into public.cb_vendor_file_inspections(bucket,path,owner_id,sha256,mime,bytes,object_stamp) values('cb-vendor-deliverables',p_path,p_owner,p_hash,p_mime,p_bytes,stamp)
 on conflict(bucket,path) do update set sha256=excluded.sha256,mime=excluded.mime,bytes=excluded.bytes,object_stamp=excluded.object_stamp,inspector=1,checked_at=now();
end;$$;
create or replace function public.cb_require_vendor_inspection() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text;
begin
 select mime into kind from public.cb_vendor_file_inspections where bucket=new.bucket and path=new.path;
 if not public.cb_vendor_inspected(new.path) or not public.cb_vendor_filename_valid(new.name,kind) then raise exception 'This deliverable must pass server inspection before sharing or review' using errcode='42501';end if;
 return new;
end;$$;
drop trigger if exists cb_vendor_require_inspection on public.cb_vendor_submissions;
create trigger cb_vendor_require_inspection before insert or update on public.cb_vendor_submissions for each row execute function public.cb_require_vendor_inspection();
create or replace function public.cb_vendor_submission_file_access(p_bucket text,p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select p_bucket='cb-vendor-deliverables' and public.cb_vendor_inspected(p_path) and exists(select 1 from public.cb_vendor_submissions s join public.cb_vendor_file_inspections i on i.bucket=s.bucket and i.path=s.path where s.bucket=p_bucket and s.path=p_path and public.cb_vendor_filename_valid(s.name,i.mime) and public.cb_vendor_work_access(s.work_id));
$$;
create or replace function public.cb_vendor_download_target(p_work uuid,p_submission uuid) returns jsonb language plpgsql stable security definer set search_path='' as $$
declare item public.cb_vendor_submissions;kind text;
begin
 if not public.cb_vendor_work_access(p_work) then raise exception 'Assigned work access required' using errcode='42501';end if;
 select * into item from public.cb_vendor_submissions where id=p_submission and work_id=p_work;
 if not found or not public.cb_vendor_submission_file_access(item.bucket,item.path) then raise exception 'Check this file before downloading' using errcode='42501';end if;
 select mime into kind from public.cb_vendor_file_inspections where bucket=item.bucket and path=item.path;
 return jsonb_build_object('bucket',item.bucket,'path',item.path,'name',item.name,'mime',kind);
end;$$;
revoke all on function public.cb_vendor_object_stamp(text),public.cb_vendor_filename_valid(text,text),public.cb_vendor_inspected(text),public.cb_vendor_inspection_target(uuid,text,uuid),public.cb_consume_vendor_inspection(),public.cb_record_vendor_inspection(uuid,text,text,text,bigint,text),public.cb_require_vendor_inspection(),public.cb_vendor_download_target(uuid,uuid),public.cb_vendor_submission_file_access(text,text) from public,anon,authenticated;
grant execute on function public.cb_vendor_inspection_target(uuid,text,uuid),public.cb_consume_vendor_inspection(),public.cb_vendor_download_target(uuid,uuid),public.cb_vendor_submission_file_access(text,text) to authenticated;
grant execute on function public.cb_record_vendor_inspection(uuid,text,text,text,bigint,text) to service_role;
notify pgrst,'reload schema';
commit;
