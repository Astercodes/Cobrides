-- Coordination validation fixes. Existing work, submissions, reviews and optional integrations remain intact.
begin;
do $migration$ declare signature text; definition text; begin
 foreach signature in array array['public.cb_save_vendor_work(uuid,uuid,bigint,uuid,jsonb)','public.cb_update_vendor_progress(uuid,bigint,uuid,text,text)','public.cb_submit_vendor_deliverable(uuid,bigint,uuid,text,text,text)','public.cb_review_vendor_deliverable(uuid,bigint,uuid,text,text)'] loop
 select pg_get_functiondef(to_regprocedure(signature)) into definition;
 if definition is null then raise exception 'Install vendor coordination and deliverables before this migration';end if;
 definition=replace(definition,'btrim(coalesce(p_data->>''title'',''''))','btrim(coalesce(p_data->>''title'',''''),E'' \t\r\n\f''||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))');
 definition=replace(definition,'btrim(p_data->>''title'')','btrim(p_data->>''title'',E'' \t\r\n\f''||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))');
 definition=replace(definition,'btrim(coalesce(p_data->>''progressNote'',''''))','btrim(coalesce(p_data->>''progressNote'',''''),E'' \t\r\n\f''||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))');
 definition=replace(definition,'btrim(coalesce(p_note,''''))','btrim(coalesce(p_note,''''),E'' \t\r\n\f''||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))');
 definition=replace(definition,'if p_id is null then
 insert into public.cb_vendor_work','if p_id is null then
 if p_revision is distinct from 0::bigint then raise exception ''A new work item must start at revision zero'';end if;
 insert into public.cb_vendor_work');
 definition=replace(definition,'btrim(coalesce(p_name,''''))','btrim(coalesce(p_name,''''),E'' \t\r\n\f''||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))');
 definition=replace(definition,'btrim(p_name)','btrim(p_name,E'' \t\r\n\f''||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279))');
 if strpos(definition,'Choose a nonempty vendor file up to 20 MB')=0 then definition=replace(definition,' if exists(select 1 from public.cb_file_reservations where bucket=''cb-vendor-deliverables''',' if not (case when coalesce(meta->>''size'','''') ~ ''^[0-9]+$'' then (meta->>''size'')::numeric between 1 and 20971520 else false end) then raise exception ''Choose a nonempty vendor file up to 20 MB'';end if;
 if exists(select 1 from public.cb_file_reservations where bucket=''cb-vendor-deliverables''');end if;
 if signature='public.cb_save_vendor_work(uuid,uuid,bigint,uuid,jsonb)' and strpos(definition,'A new work item must start at revision zero')=0 then
 definition=replace(definition,'if p_id is null then','if p_id is null then if p_revision is distinct from 0::bigint then raise exception ''A new work item must start at revision zero'';end if;');
 if strpos(definition,'A new work item must start at revision zero')=0 then raise exception 'Existing work function could not be upgraded safely';end if;
 end if;
 if strpos(definition,'chr(65279)')=0 then raise exception 'Existing text validation could not be upgraded safely';end if;
 if signature='public.cb_submit_vendor_deliverable(uuid,bigint,uuid,text,text,text)' and strpos(definition,'Choose a nonempty vendor file up to 20 MB')=0 then raise exception 'Existing file-size validation could not be upgraded safely';end if;
 execute definition;
 end loop;
end;$migration$;
notify pgrst,'reload schema';
commit;
