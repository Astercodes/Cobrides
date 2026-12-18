-- Cobridey server-validated chat attachments. Rerunnable; no files or messages deleted.
-- Run after communication-reliability.sql and storage-recovery.sql.
begin;
create table if not exists public.cb_chat_file_inspections(
 bucket text not null check(bucket='cb-documents'),path text not null,owner_id uuid not null references auth.users on delete cascade,
 sha256 text not null check(sha256 ~ '^[0-9a-f]{64}$'),mime text not null,bytes bigint not null check(bytes between 1 and 20971520),
 object_stamp text not null,inspector integer not null default 1,checked_at timestamptz not null default now(),primary key(bucket,path)
);
create table if not exists public.cb_chat_inspection_limits(user_id uuid primary key references auth.users on delete cascade,started_at timestamptz not null default now(),quantity integer not null default 0);
alter table public.cb_chat_file_inspections enable row level security;
alter table public.cb_chat_inspection_limits enable row level security;
revoke all on public.cb_chat_file_inspections,public.cb_chat_inspection_limits from public,anon,authenticated;
create or replace function public.cb_chat_object_stamp(p_bucket text,p_path text) returns text language sql stable security definer set search_path='' as $$
 select encode(sha256(convert_to(jsonb_build_array(to_jsonb(o)->>'id',to_jsonb(o)->>'version',to_jsonb(o)->>'updated_at',o.metadata->>'size',o.metadata->>'mimetype')::text,'UTF8')),'hex') from storage.objects o where o.bucket_id=p_bucket and o.name=p_path;
$$;
create or replace function public.cb_chat_inspected(p_bucket text,p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from public.cb_chat_file_inspections i where i.bucket=p_bucket and i.path=p_path and i.inspector=1 and i.object_stamp=public.cb_chat_object_stamp(p_bucket,p_path)
 and not exists(select 1 from public.cb_file_reservations r where r.bucket=p_bucket and r.path=p_path and r.deleting));
$$;
create or replace function public.cb_chat_filename_valid(p_name text,p_mime text) returns boolean language sql immutable set search_path='' as $$
 select coalesce(length(p_name) between 1 and 200 and p_name=btrim(p_name) and p_name !~ '[[:cntrl:]/\\]' and p_name !~ U&'[\202a-\202e\2066-\2069]' and
 lower(p_name) ~ case p_mime when 'image/jpeg' then '\.(jpg|jpeg)$' when 'image/png' then '\.png$' when 'image/gif' then '\.gif$' when 'image/webp' then '\.webp$' when 'application/pdf' then '\.pdf$' when 'text/plain' then '\.txt$' when 'audio/mpeg' then '\.mp3$' when 'audio/ogg' then '\.(ogg|oga)$' when 'audio/wav' then '\.wav$' when 'audio/x-wav' then '\.wav$' when 'audio/webm' then '\.webm$' else '(?!)' end,false);
$$;
create or replace function public.cb_chat_inspection_target(p_path text default null,p_file uuid default null) returns jsonb language plpgsql security definer set search_path='' as $$
declare chosen text;item public.cb_chat_files;obj record;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501';end if;
 if p_file is not null and p_path is null then
  select * into item from public.cb_chat_files where id=p_file;
  if not found or not exists(select 1 from public.cb_chat_messages m where m.id=item.message_id and public.cb_chat_access(m.thread_id)) then raise exception 'Attachment access denied' using errcode='42501';end if;
  chosen=item.path;
 elsif p_path is not null and p_file is null and split_part(p_path,'/',1)=auth.uid()::text then chosen=p_path;
 else raise exception 'Attachment access denied' using errcode='42501';end if;
 if chosen !~ '^[0-9a-f-]{36}/[0-9a-f]{64}-[a-z0-9_]+$' then raise exception 'Upload the original file again before sharing it';end if;
 select metadata into obj from storage.objects where bucket_id='cb-documents' and name=chosen;
 if not found or exists(select 1 from public.cb_file_reservations where bucket='cb-documents' and path=chosen and deleting) then raise exception 'Attachment unavailable' using errcode='42501';end if;
 return jsonb_build_object('bucket','cb-documents','path',chosen,'owner',split_part(chosen,'/',1),'bytes',(obj.metadata->>'size')::bigint,'mime',split_part(lower(obj.metadata->>'mimetype'),';',1),'verified',public.cb_chat_inspected('cb-documents',chosen),'stamp',public.cb_chat_object_stamp('cb-documents',chosen),'name',item.name);
end; $$;
create or replace function public.cb_consume_chat_inspection() returns boolean language plpgsql security definer set search_path='' as $$
declare item public.cb_chat_inspection_limits;
begin
 if auth.uid() is null then raise exception 'Sign in first' using errcode='42501';end if;
 insert into public.cb_chat_inspection_limits(user_id) values(auth.uid()) on conflict do nothing;
 select * into item from public.cb_chat_inspection_limits where user_id=auth.uid() for update;
 if item.started_at<=now()-interval '1 hour' then update public.cb_chat_inspection_limits set started_at=now(),quantity=1 where user_id=auth.uid();return true;end if;
 if item.quantity>=60 then return false;end if;
 update public.cb_chat_inspection_limits set quantity=quantity+1 where user_id=auth.uid();return true;
end; $$;
-- Only the Vercel server's secret Supabase key can attest inspected bytes.
create or replace function public.cb_record_chat_inspection(p_owner uuid,p_path text,p_hash text,p_mime text,p_bytes bigint,p_stamp text) returns void language plpgsql security definer set search_path='' as $$
declare obj record;stamp text;
begin
 perform pg_advisory_xact_lock(hashtextextended(p_owner::text||':files',0));
 select metadata into obj from storage.objects where bucket_id='cb-documents' and name=p_path;
 if not found or split_part(p_path,'/',1)<>p_owner::text or p_path<>p_owner::text||'/'||p_hash||'-'||regexp_replace(p_mime,'[^a-zA-Z0-9]','_','g') or p_hash !~ '^[0-9a-f]{64}$'
 or p_bytes not between 1 and 20971520 or (obj.metadata->>'size')::bigint is distinct from p_bytes or split_part(lower(obj.metadata->>'mimetype'),';',1) is distinct from p_mime or not public.cb_chat_filename_valid('file.'||case p_mime when 'image/jpeg' then 'jpg' when 'image/png' then 'png' when 'image/webp' then 'webp' when 'image/gif' then 'gif' when 'application/pdf' then 'pdf' when 'text/plain' then 'txt' when 'audio/mpeg' then 'mp3' when 'audio/ogg' then 'ogg' when 'audio/wav' then 'wav' when 'audio/x-wav' then 'wav' when 'audio/webm' then 'webm' else 'invalid' end,p_mime)
 or exists(select 1 from public.cb_file_reservations where bucket='cb-documents' and path=p_path and deleting) then raise exception 'File changed during inspection';end if;
 stamp=public.cb_chat_object_stamp('cb-documents',p_path);if stamp is distinct from p_stamp then raise exception 'File changed during inspection';end if;
 insert into public.cb_chat_file_inspections(bucket,path,owner_id,sha256,mime,bytes,object_stamp) values('cb-documents',p_path,p_owner,p_hash,p_mime,p_bytes,stamp)
 on conflict(bucket,path) do update set sha256=excluded.sha256,mime=excluded.mime,bytes=excluded.bytes,object_stamp=excluded.object_stamp,inspector=1,checked_at=now();
end; $$;
create or replace function public.cb_require_chat_inspection() returns trigger language plpgsql security definer set search_path='' as $$
declare kind text;
begin
 select mime into kind from public.cb_chat_file_inspections where bucket=new.bucket and path=new.path;
 if not public.cb_chat_inspected(new.bucket,new.path) or not public.cb_chat_filename_valid(new.name,kind) then raise exception 'This attachment must pass server inspection before it can be shared' using errcode='42501';end if;
 return new;
end; $$;
drop trigger if exists cb_chat_require_inspection on public.cb_chat_files;
create trigger cb_chat_require_inspection before insert or update on public.cb_chat_files for each row execute function public.cb_require_chat_inspection();
create or replace function public.cb_chat_file_access(p_bucket text,p_path text) returns boolean language sql stable security definer set search_path='' as $$
 select public.cb_chat_inspected(p_bucket,p_path) and exists(select 1 from public.cb_chat_files f join public.cb_chat_messages m on m.id=f.message_id join public.cb_chat_file_inspections i on i.bucket=f.bucket and i.path=f.path where f.bucket=p_bucket and f.path=p_path and public.cb_chat_filename_valid(f.name,i.mime) and public.cb_chat_access(m.thread_id));
$$;
create or replace function public.cb_chat_file(p_file uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare file public.cb_chat_files;kind text;
begin
 select * into file from public.cb_chat_files where id=p_file;
 if not found or not public.cb_chat_file_access(file.bucket,file.path) then raise exception 'Attachment access denied' using errcode='42501';end if;
 select mime into kind from public.cb_chat_file_inspections where bucket=file.bucket and path=file.path;
 if not public.cb_chat_filename_valid(file.name,kind) then raise exception 'Attachment filename is unsafe. Upload the original file again.' using errcode='42501';end if;
 return jsonb_build_object('bucket',file.bucket,'path',file.path,'name',file.name);
end; $$;
revoke all on function public.cb_chat_object_stamp(text,text),public.cb_chat_inspected(text,text),public.cb_chat_filename_valid(text,text),public.cb_chat_inspection_target(text,uuid),public.cb_consume_chat_inspection(),public.cb_record_chat_inspection(uuid,text,text,text,bigint,text),public.cb_require_chat_inspection() from public,anon,authenticated;
grant execute on function public.cb_chat_inspection_target(text,uuid),public.cb_consume_chat_inspection() to authenticated;
grant execute on function public.cb_record_chat_inspection(uuid,text,text,text,bigint,text) to service_role;
notify pgrst,'reload schema';
commit;
