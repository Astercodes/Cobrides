-- Run after team-invitation-validation.sql. Keeps existing team records intact.
begin;
create or replace function public.cb_update_team_access(p_project uuid,p_user uuid,p_revision bigint,p_role text,p_financial_access boolean) returns void
language plpgsql security definer set search_path='' as $$
declare current_project public.cb_projects; member public.cb_members;
begin
 select * into current_project from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'owner') then raise exception 'Only the owner can change team permissions';end if;
 select * into member from public.cb_members where project_id=p_project and user_id=p_user;
 if not found then raise exception 'Team member not found';end if;
 if current_project.revision is distinct from p_revision then
  if member.role=p_role and member.financial_access is not distinct from p_financial_access then return;end if;
  raise exception using errcode='PT409',message='Team access changed. Refresh the team before saving permissions';
 end if;
 perform public.cb_set_project_member(p_project,p_user,p_role,p_financial_access);
end; $$;
create or replace function public.cb_remove_team_member(p_project uuid,p_user uuid,p_revision bigint) returns void
language plpgsql security definer set search_path='' as $$
declare current_revision bigint;
begin
 select revision into current_revision from public.cb_projects where id=p_project for update;
 if not public.cb_project_access(p_project,'owner') then raise exception 'Only the owner can remove team access';end if;
 if not exists(select 1 from public.cb_members where project_id=p_project and user_id=p_user) then return;end if;
 if current_revision is distinct from p_revision then raise exception using errcode='PT409',message='Team access changed. Refresh the team before removing access';end if;
 perform public.cb_remove_member(p_project,p_user);
end; $$;
create or replace function public.cb_revoke_invite(invite_id uuid) returns void
language plpgsql security definer set search_path='' as $$
declare wedding uuid; invitation public.cb_invites;
begin
 select project_id into wedding from public.cb_invites where id=invite_id;
 perform 1 from public.cb_projects where id=wedding for update;
 if wedding is null or not public.cb_project_access(wedding,'invite') then raise exception 'Invitation cannot be revoked';end if;
 select * into invitation from public.cb_invites where id=invite_id for update;
 if invitation.accepted_at is not null then raise exception 'Invitation cannot be revoked';end if;
 if invitation.revoked then return;end if;
 update public.cb_invites set revoked=true where id=invite_id;
end; $$;
create or replace function public.cb_team_invitation_activity() returns trigger
language plpgsql security definer set search_path='' as $$
declare event_action text;
begin
 if tg_op='INSERT' then event_action='Team invitation created';
 elsif old.revoked is distinct from new.revoked and new.revoked then event_action='Team invitation revoked';
 elsif old.accepted_at is null and new.accepted_at is not null then event_action='Team invitation accepted';
 else return new;end if;
 insert into public.cb_project_activity(project_id,actor_id,action) values(new.project_id,auth.uid(),event_action);
 update public.cb_projects set revision=revision+1,updated_at=now() where id=new.project_id;
 return new;
end; $$;
drop trigger if exists cb_team_invitation_activity on public.cb_invites;
create trigger cb_team_invitation_activity after insert or update on public.cb_invites for each row execute function public.cb_team_invitation_activity();
revoke all on function public.cb_team_invitation_activity() from public,anon,authenticated;
revoke all on function public.cb_update_team_access(uuid,uuid,bigint,text,boolean),public.cb_remove_team_member(uuid,uuid,bigint) from public,anon;
grant execute on function public.cb_update_team_access(uuid,uuid,bigint,text,boolean),public.cb_remove_team_member(uuid,uuid,bigint) to authenticated;
notify pgrst,'reload schema';
commit;
