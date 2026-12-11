-- Invitation lifecycle safeguards. Existing memberships and invitations are preserved.
begin;
create or replace function public.cb_validate_team_invite() returns trigger
language plpgsql security definer set search_path='' as $$
declare owner_user uuid;
begin
 select owner_id into owner_user from public.cb_projects where id=new.project_id for update;
 if not found or not public.cb_project_access(new.project_id,'invite') or new.created_by is distinct from auth.uid() then raise exception 'Invitation access denied';end if;
 new.email=lower(btrim(new.email));
 if length(new.email)>254 or length(split_part(new.email,'@',1))>64 or new.email !~ '^[A-Za-z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?\.[A-Za-z]{2,}$' or split_part(new.email,'@',1) like '%.' or split_part(new.email,'@',1) like '.%' or new.email like '%..%' then raise exception 'Enter a valid email address up to 254 characters';end if;
 if new.role not in ('bride','planner','partner','family','sibling','friend','bridal-party','vendor','guest') then raise exception 'Choose an available role';end if;
 if exists(select 1 from auth.users where id=owner_user and lower(email)=new.email) then raise exception 'This person already owns the wedding';end if;
 if exists(select 1 from public.cb_members m join auth.users u on u.id=m.user_id where m.project_id=new.project_id and lower(u.email)=new.email) then raise exception 'This person is already on your wedding team. Manage their existing access instead';end if;
 if exists(select 1 from public.cb_invites i where i.project_id=new.project_id and lower(btrim(i.email))=new.email and not i.revoked and i.accepted_at is null and i.expires_at>statement_timestamp()) then raise exception 'An active invitation already exists for this email. Share or revoke that invitation first';end if;
 return new;
end; $$;
drop trigger if exists cb_validate_team_invite on public.cb_invites;
create trigger cb_validate_team_invite before insert on public.cb_invites for each row execute function public.cb_validate_team_invite();

create or replace function public.cb_accept_invite(invite_token uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare invitation public.cb_invites; project public.cb_projects; verified_email text; invitation_project uuid;
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select lower(email) into verified_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if verified_email is null or verified_email<>lower(coalesce(auth.jwt()->>'email','')) then raise exception 'Verify your email before accepting an invitation';end if;
 select i.project_id into invitation_project from public.cb_invites i where i.token=invite_token;
 if not found then raise exception 'Invitation is expired, revoked or already accepted';end if;
 -- Every membership/ownership operation locks the project first.
 select * into project from public.cb_projects where id=invitation_project for update;
 select * into invitation from public.cb_invites where token=invite_token for update;
 if invitation.revoked or invitation.expires_at<=statement_timestamp() or invitation.accepted_at is not null then raise exception 'Invitation is expired, revoked or already accepted';end if;
 if lower(invitation.email)<>verified_email then raise exception 'Sign in with the invited email address';end if;
 if project.archived_at is not null then raise exception 'This wedding project is archived';end if;
 if project.owner_id=auth.uid() then raise exception 'You already own this project';end if;
 if exists(select 1 from public.cb_members m where m.project_id=project.id and m.user_id=auth.uid()) then raise exception 'You already belong to this wedding. Your existing permissions have not changed';end if;
 if invitation.transfer_ownership then
  if invitation.role<>'bride' or invitation.created_by is distinct from project.owner_id or not exists(select 1 from public.cb_profiles where user_id=project.owner_id and account_type='planner') then raise exception 'The project owner changed. Request a new bride invitation';end if;
  insert into public.cb_members(project_id,user_id,role,financial_access) values(project.id,project.owner_id,'planner',false) on conflict(project_id,user_id) do update set role='planner',financial_access=false;
  update public.cb_projects set owner_id=auth.uid(),revision=revision+1,updated_at=now() where id=project.id;
  insert into public.cb_project_activity(project_id,actor_id,action) values(project.id,auth.uid(),'Ownership transferred to bride');
 else
  insert into public.cb_members(project_id,user_id,role) values(project.id,auth.uid(),invitation.role);
 end if;
 update public.cb_invites set accepted_at=now() where id=invitation.id;
 return project.id;
end; $$;
revoke all on function public.cb_validate_team_invite() from public,anon,authenticated;
revoke all on function public.cb_accept_invite(uuid) from public,anon;
grant execute on function public.cb_accept_invite(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
