-- Minimal invitation review, available only to the verified invited identity.
begin;
create or replace function public.cb_review_team_invitation(invite_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare invitation public.cb_invites; wedding public.cb_projects; verified_email text; invitation_status text;
begin
 if auth.uid() is null then raise exception 'Sign in first';end if;
 select lower(email) into verified_email from auth.users where id=auth.uid() and email_confirmed_at is not null;
 if verified_email is null or verified_email<>lower(coalesce(auth.jwt()->>'email','')) then raise exception 'Verify your email before reviewing this invitation';end if;
 select * into invitation from public.cb_invites where token=invite_token;
 if not found then raise exception 'This invitation is not available. Open the original invitation link or request a new one';end if;
 if lower(invitation.email)<>verified_email then raise exception 'Sign in with the invited email address to review this invitation';end if;
 select * into wedding from public.cb_projects where id=invitation.project_id;
 invitation_status=case when invitation.accepted_at is not null then 'Accepted' when invitation.revoked then 'Revoked' when invitation.expires_at<=statement_timestamp() then 'Expired' when wedding.archived_at is not null then 'Archived' else 'Pending' end;
 if invitation_status<>'Pending' then return jsonb_build_object('status',invitation_status,'can_accept',false);end if;
 return jsonb_build_object('status','Pending','can_accept',true,'title',wedding.title,'role',invitation.role,'transfer_ownership',invitation.transfer_ownership,'expires_at',invitation.expires_at);
end; $$;
revoke all on function public.cb_review_team_invitation(uuid) from public,anon;
grant execute on function public.cb_review_team_invitation(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
