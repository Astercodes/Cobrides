-- Cobridey stakeholder validation and safe retry recovery. Existing records are preserved.
begin;
create or replace function public.cb_save_stakeholder(p_project uuid,p_ref text,p_revision bigint,p_title text,p_email text,p_phone text,p_relationship text,p_responsibilities text) returns public.cb_stakeholders
language plpgsql security definer set search_path='' as $$
declare result public.cb_stakeholders;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'invite') then raise exception 'Directory editing access denied' using errcode='42501';end if;
 if p_ref is null or length(p_ref) not between 1 and 200 then raise exception 'Invalid contact reference';end if;
 p_title=btrim(coalesce(p_title,''));p_email=lower(btrim(coalesce(p_email,'')));p_phone=coalesce(p_phone,'');p_relationship=coalesce(p_relationship,'');p_responsibilities=coalesce(p_responsibilities,'');
 if length(p_title) not between 1 and 120 then raise exception 'Enter a name up to 120 characters';end if;
 if length(p_email)>254 or length(p_phone)>100 or length(p_relationship)>160 or length(p_responsibilities)>3000 then raise exception 'Use up to 254 characters for email, 100 for phone, 160 for relationship and 3000 for responsibilities';end if;
 if p_email<>'' and (length(p_email)>254 or length(split_part(p_email,'@',1))>64 or p_email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$' or split_part(p_email,'@',1) like '%.' or split_part(p_email,'@',1) like '.%' or p_email like '%..%') then raise exception 'Enter a valid email address up to 254 characters';end if;
 select * into result from public.cb_stakeholders where project_id=p_project and local_ref=p_ref for update;
 if result.id is not null and p_revision is not null and p_revision>=0 and result.revision=p_revision+1 and (result.title,result.email,result.phone,result.relationship,result.responsibilities) is not distinct from (p_title,p_email,p_phone,p_relationship,p_responsibilities) then return result;end if;
 if p_email<>'' and exists(select 1 from public.cb_stakeholders where project_id=p_project and email=p_email and local_ref<>p_ref) then raise exception 'A stakeholder with this email already exists in this wedding';end if;
 if coalesce(result.revision,0) is distinct from p_revision then raise exception 'Contact changed. Reload before saving.' using errcode='PT409';end if;
 insert into public.cb_stakeholders(project_id,local_ref,title,email,phone,relationship,responsibilities)
 values(p_project,p_ref,btrim(p_title),lower(btrim(coalesce(p_email,''))),coalesce(p_phone,''),coalesce(p_relationship,''),coalesce(p_responsibilities,''))
 on conflict(project_id,local_ref) do update set title=excluded.title,email=excluded.email,phone=excluded.phone,relationship=excluded.relationship,responsibilities=excluded.responsibilities,revision=cb_stakeholders.revision+1,updated_at=now() returning * into result;
 insert into public.cb_project_activity(project_id,actor_id,action) values(p_project,auth.uid(),'Shared stakeholder saved');return result;
end; $$;

commit;
