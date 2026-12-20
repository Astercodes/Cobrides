-- Cobridey Roles & Access reliability. Run after collaboration-access.sql.
-- Preserves all existing roles, members, grants, expiries and history.
begin;
create or replace function public.cb_save_collab_role(p_project uuid,p_id uuid,p_revision bigint,p_title text,p_grants text[]) returns public.cb_collab_roles
language plpgsql security definer set search_path='' as $$
declare result public.cb_collab_roles;
begin
 perform 1 from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'owner') then raise exception 'Only the owner can change access roles' using errcode='42501';end if;
 if p_revision is null or p_revision<0 or (p_id is not null and p_revision=0) then raise exception 'Access role changed. Reload before saving.' using errcode='PT409';end if;
 p_title:=btrim(coalesce(p_title,''),E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279));
 if length(p_title) not between 1 and 100 then raise exception 'Enter a role name up to 100 characters';end if;
 if p_grants is null or not p_grants <@ array['planning.write','events.read','finance.read','team.invite']::text[] or array_position(p_grants,null) is not null then raise exception 'Choose supported permissions';end if;
 select coalesce(array_agg(distinct scope order by scope),'{}'::text[]) into p_grants from unnest(p_grants) scope;
 if 'planning.write'=any(p_grants) and not 'events.read'=any(p_grants) then raise exception 'Planning editors need event schedule access';end if;
 if p_id is null then
  select * into result from public.cb_collab_roles where project_id=p_project and lower(title)=lower(p_title) order by id limit 1;
  if result.id is not null then
   if result.title=p_title and result.grants @> p_grants and result.grants <@ p_grants and p_revision=0 then return result;end if;
   raise exception 'An access role with this name already exists. Choose a different name.';
  end if;
  if (select count(*) from public.cb_collab_roles where project_id=p_project)>=30 then raise exception 'This wedding already has 30 custom roles';end if;
  insert into public.cb_collab_roles(project_id,title,grants) values(p_project,p_title,p_grants) returning * into result;
 else
  select * into result from public.cb_collab_roles where id=p_id and project_id=p_project;
  if result.id is not null and result.revision=p_revision+1 and result.title=p_title and result.grants @> p_grants and result.grants <@ p_grants then return result;end if;
  if result.id is null or result.revision is distinct from p_revision then raise exception 'Access role changed. Reload before saving.' using errcode='PT409';end if;
  if exists(select 1 from public.cb_collab_roles where project_id=p_project and id<>p_id and lower(title)=lower(p_title)) then raise exception 'An access role with this name already exists. Choose a different name.';end if;
  update public.cb_collab_roles set title=p_title,grants=p_grants,revision=revision+1,updated_at=now() where id=p_id and project_id=p_project returning * into result;
 end if;
 insert into public.cb_project_activity(project_id,actor_id,action) values(p_project,auth.uid(),'Custom access role saved');return result;
end; $$;
create or replace function public.cb_assign_collab_role(p_project uuid,p_user uuid,p_role uuid,p_expires timestamptz,p_revision bigint) returns public.cb_collab_access
language plpgsql security definer set search_path='' as $$
declare result public.cb_collab_access;project_owner uuid;
begin
 select owner_id into project_owner from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'owner') then raise exception 'Only the owner can assign access roles' using errcode='42501';end if;
 if p_user=project_owner then raise exception 'The wedding owner cannot be restricted through team access';end if;
 if not exists(select 1 from public.cb_members where project_id=p_project and user_id=p_user) then raise exception 'Choose an accepted teammate';end if;
 if p_role is not null and not exists(select 1 from public.cb_collab_roles where project_id=p_project and id=p_role) then raise exception 'Choose a role from this wedding';end if;
 if p_expires is not null and (not isfinite(p_expires) or extract(year from p_expires) not between 1 and 9999) then raise exception 'Choose a valid expiry date';end if;
 if p_revision is null or p_revision<0 then raise exception 'Access changed. Reload before saving.' using errcode='PT409';end if;
 select * into result from public.cb_collab_access where project_id=p_project and user_id=p_user;
 if result.project_id is not null and result.revision=p_revision+1 and result.role_id is not distinct from p_role and result.expires_at is not distinct from p_expires then return result;end if;
 if coalesce(result.revision,0) is distinct from p_revision then raise exception 'Access changed. Reload before saving.' using errcode='PT409';end if;
 insert into public.cb_collab_access(project_id,user_id,role_id,expires_at) values(p_project,p_user,p_role,p_expires)
 on conflict(project_id,user_id) do update set role_id=excluded.role_id,expires_at=excluded.expires_at,revision=cb_collab_access.revision+1 returning * into result;
 insert into public.cb_project_activity(project_id,actor_id,action) values(p_project,auth.uid(),'Custom team access assigned');return result;
end; $$;
revoke all on function public.cb_save_collab_role(uuid,uuid,bigint,text,text[]),public.cb_assign_collab_role(uuid,uuid,uuid,timestamptz,bigint) from public,anon;
grant execute on function public.cb_save_collab_role(uuid,uuid,bigint,text,text[]),public.cb_assign_collab_role(uuid,uuid,uuid,timestamptz,bigint) to authenticated;
commit;
