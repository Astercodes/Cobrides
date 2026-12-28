-- Reviewed vendor validation, Received-only bookings and private quotation preferences. Existing records are preserved.
begin;
create table if not exists public.cb_vendor_quote_preferences(
 user_id uuid not null references auth.users on delete cascade,vendor_id uuid not null references public.cb_shared_vendors on delete cascade,
 quote_id uuid not null references public.cb_vendor_quotes on delete cascade,updated_at timestamptz not null default now(),primary key(user_id,vendor_id)
);
alter table public.cb_vendor_quote_preferences enable row level security;
revoke all on public.cb_vendor_quote_preferences from public,anon,authenticated;
create or replace function public.cb_save_shared_vendor(p_project uuid,p_id uuid,p_client uuid,p_ref text,p_revision bigint,p_name text,p_details jsonb,p_readers uuid[],p_archived boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.cb_shared_vendors;previous public.cb_vendor_writes;payload jsonb;person uuid;part record;result jsonb;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'write') then raise exception 'Vendor editing access denied' using errcode='42501';end if;
 if p_client is null then raise exception 'A save request ID is required';end if;
 payload=jsonb_build_object('project',p_project,'id',p_id,'ref',p_ref,'revision',p_revision,'name',p_name,'details',p_details,'readers',p_readers,'archived',p_archived);
 select * into previous from public.cb_vendor_writes where user_id=auth.uid() and client_id=p_client;
 if found then if previous.payload is distinct from payload then raise exception 'Vendor changed during retry. Reload before saving.' using errcode='PT409';end if;return previous.response;end if;
 if length(btrim(coalesce(p_name,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 160 or p_archived is null or jsonb_typeof(p_details) is distinct from 'object' or octet_length(p_details::text)>12000 or p_details-array['category','location','services','email','phone','portfolio','stage']::text[]<>'{}' then raise exception 'Enter valid vendor details';end if;
 for part in select * from jsonb_each(p_details) loop if jsonb_typeof(part.value)<>'string' or length(part.value#>>'{}')>2000 then raise exception 'Vendor fields must be text, up to 2000 characters';end if;end loop;
 if coalesce(p_details->>'portfolio','')<>'' and ((p_details->>'portfolio') !~ '^https://[^/@[:space:]]+\.[^/[:space:]]+' or (p_details->>'portfolio') ~ '^https://[^/]*@' or length(p_details->>'portfolio')>2000) then raise exception 'Use a complete HTTPS portfolio link without credentials';end if;
 if coalesce(p_details->>'email','')<>'' and ((p_details->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' or length(p_details->>'email')>254) then raise exception 'Use a valid vendor email';end if;
 if p_readers is null or cardinality(p_readers)>100 or array_position(p_readers,null) is not null or cardinality(p_readers)<>(select count(distinct x) from unnest(p_readers) x) then raise exception 'Choose up to 100 teammates';end if;
 foreach person in array p_readers loop if not public.cb_collab_user_access(person,p_project,'read') then raise exception 'Choose active accepted teammates';end if;end loop;
 if p_id is null then
  if p_revision is distinct from 0::bigint or length(coalesce(p_ref,'')) not between 1 and 240 then raise exception 'Use a new vendor reference';end if;
  if exists(select 1 from public.cb_shared_vendors where project_id=p_project and created_by=auth.uid() and local_ref=p_ref) then raise exception 'This vendor is already shared. Open its shared record.' using errcode='PT409';end if;
  insert into public.cb_shared_vendors(project_id,created_by,local_ref,name,details,readers,archived) values(p_project,auth.uid(),p_ref,btrim(p_name,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),p_details,p_readers,p_archived) returning * into v;
 else
  update public.cb_shared_vendors set name=btrim(p_name,E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),details=p_details,readers=p_readers,archived=p_archived,revision=revision+1,updated_at=now() where id=p_id and project_id=p_project and revision=p_revision returning * into v;
  if not found then raise exception 'Vendor changed. Reload before saving.' using errcode='PT409';end if;
 end if;
 insert into public.cb_vendor_versions(vendor_id,revision,actor_id,snapshot) values(v.id,v.revision,auth.uid(),to_jsonb(v)-'local_ref');
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(p_project,auth.uid(),'Shared vendor updated',array['vendor']);
 result=(to_jsonb(v)-'local_ref')||jsonb_build_object('seq',v.seq::text,'editable',true);
 insert into public.cb_vendor_writes(user_id,client_id,vendor_id,payload,response) values(auth.uid(),p_client,v.id,payload,result);
 return result;
end; $$;

create or replace function public.cb_vendor_commercial(p_vendor uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid;financial boolean;editable boolean;
begin
 if not public.cb_shared_vendor_access(p_vendor) then raise exception 'Vendor access denied' using errcode='42501';end if;
 select project_id into pid from public.cb_shared_vendors where id=p_vendor;financial=public.cb_vendor_finance_access(p_vendor);editable=financial and public.cb_project_access(pid,'write') and not exists(select 1 from public.cb_shared_vendors where id=p_vendor and archived);
 return jsonb_build_object('vendor',(select name from public.cb_shared_vendors where id=p_vendor),'project',pid,'finance',financial,'editable',editable,'today',current_date,'preferences_enabled',financial and not exists(select 1 from public.cb_shared_vendors v join public.cb_projects p on p.id=v.project_id where v.id=p_vendor and (v.archived or p.archived_at is not null)),'preferred_quote',case when financial then (select quote_id from public.cb_vendor_quote_preferences where user_id=auth.uid() and vendor_id=p_vendor) end,
 'events',case when editable then (select coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title)),'[]') from public.cb_project_events where project_id=pid and public.cb_project_event_access(id)) else '[]'::jsonb end,
 'quotes',case when financial then (select coalesce(jsonb_agg(to_jsonb(q)||jsonb_build_object('has_booking',exists(select 1 from public.cb_vendor_bookings b where b.quote_id=q.id),'history',(select coalesce(jsonb_agg(jsonb_build_object('revision',revision,'at',at) order by revision desc),'[]') from public.cb_vendor_commercial_versions where kind='quote' and target_id=q.id)) order by q.created_at desc),'[]') from public.cb_vendor_quotes q where vendor_id=p_vendor) else '[]'::jsonb end,
 'bookings',(select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'title',b.title,'scope',b.scope,'service_date',b.service_date,'event_id',case when public.cb_project_event_access(b.event_id) then b.event_id else null end,'status',b.status,'revision',b.revision)||case when financial then jsonb_build_object('quote_id',b.quote_id,'quote_revision',b.quote_revision,'quote_snapshot',b.quote_snapshot,'milestones',b.milestones,'history',(select coalesce(jsonb_agg(jsonb_build_object('revision',revision,'at',at) order by revision desc),'[]') from public.cb_vendor_commercial_versions where kind='booking' and target_id=b.id)) else '{}'::jsonb end order by b.created_at desc),'[]') from public.cb_vendor_bookings b where b.vendor_id=p_vendor));
end; $$;

create or replace function public.cb_save_vendor_quote(p_vendor uuid,p_id uuid,p_client uuid,p_revision bigint,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid;q public.cb_vendor_quotes;payload jsonb;previous public.cb_vendor_commercial_writes;result jsonb;amount numeric;tax numeric;service numeric;shipping numeric;agreed_total numeric;eventid uuid;k text;
begin
 select project_id into pid from public.cb_shared_vendors where id=p_vendor;perform 1 from public.cb_projects where id=pid for update;
 if not public.cb_vendor_finance_access(p_vendor) or not public.cb_project_access(pid,'write') or exists(select 1 from public.cb_shared_vendors where id=p_vendor and archived) then raise exception 'Quotation editing requires planning and financial access' using errcode='42501';end if;
 payload=jsonb_build_object('kind','quote','vendor',p_vendor,'id',p_id,'revision',p_revision,'data',p_data);
 if p_client is null then raise exception 'A save request ID is required';end if;
 select * into previous from public.cb_vendor_commercial_writes where user_id=auth.uid() and client_id=p_client;
 if found then if previous.payload is distinct from payload then raise exception 'Quotation changed during retry' using errcode='PT409';end if;return previous.response;end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>14000 or p_data-array['title','scope','currency','amount','tax','service','delivery','validUntil','serviceDate','eventId','terms','status']::text[]<>'{}' then raise exception 'Enter valid quotation fields';end if;
 foreach k in array array['title','scope','currency','terms','status'] loop if p_data ? k and jsonb_typeof(p_data->k)<>'string' then raise exception 'Quotation text fields must be text';end if;end loop;
 if length(btrim(coalesce(p_data->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 200 or length(coalesce(p_data->>'scope',''))>4000 or length(coalesce(p_data->>'terms',''))>4000 or coalesce(p_data->>'currency','') !~ '^[A-Z]{3}$' or coalesce(p_data->>'status','Received') not in ('Draft','Received','Negotiating','Declined') then raise exception 'Check the quotation name, currency and status';end if;
 foreach k in array array['amount','tax','service','delivery'] loop if jsonb_typeof(p_data->k) is distinct from 'number' or (p_data->>k)::numeric<0 or (p_data->>k)::numeric>1000000000000 then raise exception 'Use non-negative quotation amounts';end if;end loop;
 amount=(p_data->>'amount')::numeric;tax=(p_data->>'tax')::numeric;service=(p_data->>'service')::numeric;shipping=(p_data->>'delivery')::numeric;
 if tax>100 or service>100 or tax<>round(tax,4) or service<>round(service,4) or amount<>round(amount,2) or shipping<>round(shipping,2) then raise exception 'Use rates up to 100 percent and prices with at most two decimals';end if;
 agreed_total=round(amount*(1+(tax+service)/100)+shipping,2);if agreed_total>1000000000000 then raise exception 'Quotation total is too large';end if;
 if exists(select 1 from jsonb_each(p_data) where key in ('validUntil','serviceDate') and value<>'null'::jsonb and (jsonb_typeof(value)<>'string' or ((value#>>'{}')<>'' and (value#>>'{}') !~ '^\d{4}-\d{2}-\d{2}$'))) then raise exception 'Use dates in YYYY-MM-DD format';end if;
 eventid=nullif(p_data->>'eventId','')::uuid;if eventid is not null and not exists(select 1 from public.cb_project_events where id=eventid and project_id=pid and public.cb_project_event_access(id)) then raise exception 'Choose an accessible celebration in this wedding';end if;
 if p_id is null then
  if p_revision is distinct from 0::bigint then raise exception 'Use a new quotation revision';end if;
  insert into public.cb_vendor_quotes(vendor_id,title,scope,currency,subtotal,tax_rate,service_rate,delivery,total,valid_until,service_date,event_id,terms,status,created_by) values(p_vendor,btrim(p_data->>'title',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),coalesce(p_data->>'scope',''),p_data->>'currency',amount,tax,service,shipping,agreed_total,nullif(p_data->>'validUntil','')::date,nullif(p_data->>'serviceDate','')::date,eventid,coalesce(p_data->>'terms',''),coalesce(p_data->>'status','Received'),auth.uid()) returning * into q;
 else
  if exists(select 1 from public.cb_vendor_bookings where quote_id=p_id) then raise exception 'This quotation is preserved with its booking. Create a new quotation for revised terms.';end if;
  update public.cb_vendor_quotes set title=btrim(p_data->>'title',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),scope=coalesce(p_data->>'scope',''),currency=p_data->>'currency',subtotal=amount,tax_rate=tax,service_rate=service,delivery=shipping,total=agreed_total,valid_until=nullif(p_data->>'validUntil','')::date,service_date=nullif(p_data->>'serviceDate','')::date,event_id=eventid,terms=coalesce(p_data->>'terms',''),status=coalesce(p_data->>'status','Received'),revision=revision+1,updated_at=now() where id=p_id and vendor_id=p_vendor and revision=p_revision returning * into q;
  if not found then raise exception 'Quotation changed. Reload before saving.' using errcode='PT409';end if;
 end if;
 result=to_jsonb(q);insert into public.cb_vendor_commercial_versions values('quote',q.id,pid,q.revision,auth.uid(),result,now());insert into public.cb_vendor_commercial_writes values(auth.uid(),p_client,pid,payload,result);insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Vendor quotation saved',array['vendor']);return result;
end; $$;

create or replace function public.cb_save_vendor_booking(p_vendor uuid,p_id uuid,p_quote uuid,p_quote_revision bigint,p_client uuid,p_revision bigint,p_data jsonb,p_confirm boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid;q public.cb_vendor_quotes;b public.cb_vendor_bookings;previous public.cb_vendor_commercial_writes;payload jsonb;result jsonb;plan jsonb;part jsonb;sum_amount numeric:=0;target_total numeric;eventid uuid;
begin
 select project_id into pid from public.cb_shared_vendors where id=p_vendor;perform 1 from public.cb_projects where id=pid for update;
 if not public.cb_vendor_finance_access(p_vendor) or not public.cb_project_access(pid,'write') or exists(select 1 from public.cb_shared_vendors where id=p_vendor and archived) then raise exception 'Booking editing requires planning and financial access' using errcode='42501';end if;
 if p_confirm is distinct from true then raise exception 'Confirm these are agreed booking details';end if;
 if p_client is null then raise exception 'A save request ID is required';end if;
 payload=jsonb_build_object('kind','booking','vendor',p_vendor,'id',p_id,'quote',p_quote,'quote_revision',p_quote_revision,'revision',p_revision,'data',p_data);
 select * into previous from public.cb_vendor_commercial_writes where user_id=auth.uid() and client_id=p_client;
 if found then if previous.payload is distinct from payload then raise exception 'Booking changed during retry' using errcode='PT409';end if;return previous.response;end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>14000 or p_data-array['title','scope','serviceDate','eventId','status','milestones']::text[]<>'{}' or length(btrim(coalesce(p_data->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 200 or length(coalesce(p_data->>'scope',''))>4000 or coalesce(p_data->>'status','Confirmed') not in ('Confirmed','Completed','Cancelled') then raise exception 'Enter valid booking details';end if;
 if exists(select 1 from jsonb_each(p_data) where key in ('title','scope','serviceDate','eventId','status') and jsonb_typeof(value)<>'string') then raise exception 'Booking text fields must be text';end if;
 select * into q from public.cb_vendor_quotes where id=p_quote and vendor_id=p_vendor;
 if not found or q.revision is distinct from p_quote_revision then raise exception 'Quotation changed. Review it before confirming.' using errcode='PT409';end if;
 select * into b from public.cb_vendor_bookings where id=p_id and vendor_id=p_vendor;
 if p_id is null then
  if p_revision is distinct from 0::bigint or q.status<>'Received' or q.valid_until<current_date or coalesce(p_data->>'status','Confirmed')<>'Confirmed' then raise exception 'Use a current received quotation to record a confirmed booking';end if;
  if exists(select 1 from public.cb_vendor_bookings where quote_id=p_quote) then raise exception 'This quotation already has a booking. Open its existing record.' using errcode='PT409';end if;
 else
  if b.id is null or b.revision is distinct from p_revision or b.quote_id is distinct from p_quote then raise exception 'Booking changed. Reload before saving.' using errcode='PT409';end if;
  if b.status='Cancelled' then raise exception 'Cancelled bookings are preserved. Record a new agreement separately.';end if;
 end if;
 target_total=case when p_id is null then q.total else (b.quote_snapshot->>'total')::numeric end;
 plan=coalesce(p_data->'milestones','[]');if jsonb_typeof(plan)<>'array' or jsonb_array_length(plan)>12 then raise exception 'Use up to twelve payment milestones';end if;
 for part in select jsonb_array_elements(plan) loop
  if jsonb_typeof(part)<>'object' or jsonb_typeof(part->'id') is distinct from 'string' or jsonb_typeof(part->'title') is distinct from 'string' or jsonb_typeof(part->'due') is distinct from 'string' or part-array['id','title','amount','due']::text[]<>'{}' or coalesce(part->>'id','') !~ '^[A-Za-z0-9_-]{1,80}$' or length(btrim(coalesce(part->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 120 or jsonb_typeof(part->'amount') is distinct from 'number' or (part->>'amount')::numeric<=0 or (part->>'amount')::numeric<>round((part->>'amount')::numeric,2) or coalesce(part->>'due','') !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Give every payment milestone a name, positive amount and valid due date';end if;
  perform (part->>'due')::date;sum_amount=sum_amount+(part->>'amount')::numeric;
 end loop;
 if (select count(distinct x->>'id') from jsonb_array_elements(plan) x)<>jsonb_array_length(plan) or (jsonb_array_length(plan)>0 and sum_amount<>target_total) then raise exception 'Payment milestones must be unique and total the agreed quotation';end if;
 eventid=nullif(p_data->>'eventId','')::uuid;if eventid is not null and not exists(select 1 from public.cb_project_events where id=eventid and project_id=pid and public.cb_project_event_access(id)) then raise exception 'Choose an accessible celebration in this wedding';end if;
 if p_id is null then
  insert into public.cb_vendor_bookings(vendor_id,quote_id,quote_revision,quote_snapshot,title,scope,service_date,event_id,status,milestones,created_by) values(p_vendor,q.id,q.revision,to_jsonb(q),btrim(p_data->>'title',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),coalesce(p_data->>'scope',''),nullif(p_data->>'serviceDate','')::date,eventid,'Confirmed',plan,auth.uid()) returning * into b;
 else
  update public.cb_vendor_bookings set title=btrim(p_data->>'title',E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279)),scope=coalesce(p_data->>'scope',''),service_date=nullif(p_data->>'serviceDate','')::date,event_id=eventid,status=coalesce(p_data->>'status','Confirmed'),milestones=plan,revision=revision+1,updated_at=now() where id=b.id returning * into b;
 end if;
 result=to_jsonb(b);insert into public.cb_vendor_commercial_versions values('booking',b.id,pid,b.revision,auth.uid(),result,now());insert into public.cb_vendor_commercial_writes values(auth.uid(),p_client,pid,payload,result);insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(pid,auth.uid(),'Vendor booking record updated',array['vendor']);return result;
end; $$;

create or replace function public.cb_set_preferred_vendor_quote(p_vendor uuid,p_quote uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare pid uuid;
begin
 select project_id into pid from public.cb_shared_vendors where id=p_vendor;perform 1 from public.cb_projects where id=pid for update;
 if not coalesce(public.cb_vendor_finance_access(p_vendor) and public.cb_project_access(pid,'read'),false) or exists(select 1 from public.cb_projects where id=pid and archived_at is not null) or exists(select 1 from public.cb_shared_vendors where id=p_vendor and archived) then raise exception 'Financial access required' using errcode='42501';end if;
 if p_quote is not null and not exists(select 1 from public.cb_vendor_quotes where id=p_quote and vendor_id=p_vendor) then raise exception 'Choose a quotation from this supplier' using errcode='42501';end if;
 if p_quote is null then delete from public.cb_vendor_quote_preferences where user_id=auth.uid() and vendor_id=p_vendor;
 else insert into public.cb_vendor_quote_preferences(user_id,vendor_id,quote_id) values(auth.uid(),p_vendor,p_quote) on conflict(user_id,vendor_id) do update set quote_id=excluded.quote_id,updated_at=now();end if;
 return jsonb_build_object('vendor',p_vendor,'preferred_quote',p_quote);
end;$$;

create or replace function public.cb_save_venue_record(p_vendor uuid,p_id uuid,p_event uuid,p_kind text,p_revision bigint,p_client uuid,p_data jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare v public.cb_shared_vendors;r public.cb_venue_records;prior public.cb_venue_writes;payload jsonb;result jsonb;k text;val text;start_at timestamp;end_at timestamp;
begin
 select * into v from public.cb_shared_vendors where id=p_vendor;perform 1 from public.cb_projects where id=v.project_id for update;
 if not coalesce(public.cb_shared_vendor_access(v.id) and public.cb_project_access(v.project_id,'write') and not v.archived and exists(select 1 from public.cb_projects where id=v.project_id and archived_at is null),false) then raise exception 'Venue planning access required' using errcode='42501';end if;
 if p_event is not null and not exists(select 1 from public.cb_project_events where id=p_event and project_id=v.project_id and public.cb_project_event_access(id)) then raise exception 'Choose an accessible celebration from this wedding' using errcode='42501';end if;
 payload=jsonb_build_object('vendor',p_vendor,'id',p_id,'event',p_event,'kind',p_kind,'revision',p_revision,'data',p_data);
 if p_client is null then raise exception 'Save request ID required';end if;
 select * into prior from public.cb_venue_writes where user_id=auth.uid() and client_id=p_client;
 if found then if prior.payload is distinct from payload then raise exception 'Save changed during retry' using errcode='PT409';end if;return prior.response;end if;
 if p_kind is null or p_kind not in ('Profile','Celebration','Viewing') or (p_kind='Celebration' and p_event is null) or (p_kind='Profile' and p_event is not null) then raise exception 'Choose a valid venue record and celebration';end if;
 if jsonb_typeof(p_data) is distinct from 'object' or octet_length(p_data::text)>18000 or p_data-array['title','capacity','expectedGuests','layout','facilities','accessibility','address','requirements','availability','verification','date','start','end','timeZone','contact','notes','bookingId']::text[]<>'{}' then raise exception 'Check venue fields';end if;
 for k,val in select key,value #>> '{}' from jsonb_each(p_data) loop
 if jsonb_typeof(p_data->k)<>'string' or length(val)>(case when k in ('requirements','notes','facilities','accessibility') then 3000 else 500 end) then raise exception 'Venue fields must be text within their limits';end if;
 end loop;
 if length(btrim(coalesce(p_data->>'title',''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))) not between 1 and 160 then raise exception 'Add a venue record title';end if;
 foreach k in array array['capacity','expectedGuests'] loop
 val=coalesce(p_data->>k,'');if val<>'' and (val !~ '^\d{1,6}$' or val::integer>100000) then raise exception 'Guest counts must be whole numbers up to 100000';end if;
 end loop;
 if coalesce(p_data->>'availability','Unknown') not in ('Unknown','Inquiry sent','Available','Hold','Booked','Unavailable','Requested','Confirmed','Completed','Cancelled') then raise exception 'Choose a valid recorded status';end if;
 foreach k in array array['date','verification'] loop val=coalesce(p_data->>k,'');if val<>'' then if val !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Choose valid dates';end if;perform val::date;end if;end loop;
 foreach k in array array['start','end'] loop val=coalesce(p_data->>k,'');if val<>'' then if val !~ '^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$' then raise exception 'Choose valid local date and time';end if;perform val::timestamp;end if;end loop;
 start_at=nullif(p_data->>'start','')::timestamp;end_at=nullif(p_data->>'end','')::timestamp;
 if (start_at is null)<>(end_at is null) or end_at<=start_at then raise exception 'End time must follow start time';end if;
 if p_kind='Viewing' and start_at is null then raise exception 'Choose the viewing start and end';end if;
 if start_at is not null and not exists(select 1 from pg_timezone_names where name=p_data->>'timeZone') then raise exception 'Choose a valid time zone';end if;
 if coalesce(p_data->>'bookingId','')<>'' and not exists(select 1 from public.cb_vendor_bookings b where b.id=(p_data->>'bookingId')::uuid and b.vendor_id=v.id) then raise exception 'Choose a booking from this venue';end if;
 if p_id is null then
 if (select count(*) from public.cb_venue_records where vendor_id=v.id)>=200 then raise exception 'This venue has reached its record allowance';end if;
 if p_revision is distinct from 0::bigint then raise exception 'Refresh before creating a venue record' using errcode='PT409';end if;
 if exists(select 1 from public.cb_venue_records where vendor_id=v.id and (p_kind='Profile' and kind='Profile' or p_kind='Celebration' and kind='Celebration' and event_id=p_event)) then raise exception 'This venue plan already exists. Refresh before editing.' using errcode='PT409';end if;
 insert into public.cb_venue_records(vendor_id,event_id,kind,data,created_by) values(v.id,p_event,p_kind,p_data,auth.uid()) returning * into r;
 else
 select * into r from public.cb_venue_records where id=p_id and vendor_id=v.id;
 if not found or r.kind<>p_kind or r.event_id is distinct from p_event then raise exception 'Venue record unavailable or celebration changed' using errcode='42501';end if;
 if r.revision is distinct from p_revision then raise exception 'Venue record changed. Refresh before editing.' using errcode='PT409';end if;
 update public.cb_venue_records set data=p_data,revision=revision+1,updated_at=now() where id=r.id returning * into r;
 end if;
 result=to_jsonb(r);insert into public.cb_venue_versions values(r.id,r.revision,auth.uid(),result,now());insert into public.cb_venue_writes values(auth.uid(),p_client,payload,result);
 insert into public.cb_project_activity(project_id,actor_id,action,changed_fields) values(v.project_id,auth.uid(),'Venue plan reviewed',array['venue']);return result;
end;$$;
revoke all on function public.cb_set_preferred_vendor_quote(uuid,uuid) from public,anon,authenticated;
grant execute on function public.cb_set_preferred_vendor_quote(uuid,uuid) to authenticated;
notify pgrst,'reload schema';
commit;
