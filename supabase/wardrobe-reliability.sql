-- Meaningful required text and real local-time validation; no existing rows are rewritten.
begin;
do $migration$
declare signature text; definition text; original text;
 whitespace text:=E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
begin
 foreach signature in array array['public.cb_save_shared_look(uuid,uuid,text,bigint,uuid,uuid,uuid,uuid,uuid,uuid[],uuid[],jsonb,boolean)','public.cb_save_wardrobe_appointment(uuid,uuid,bigint,uuid,jsonb)','public.cb_update_wardrobe_progress(text,uuid,bigint,uuid,text,text)'] loop
 select pg_get_functiondef(to_regprocedure(signature)) into definition;
 if definition is null then raise exception 'Install shared wardrobe before wardrobe reliability';end if;
 original:=definition;
 definition:=replace(definition,'btrim(coalesce(p_data->>''title'',''''))','btrim(coalesce(p_data->>''title'',''''),'||quote_literal(whitespace)||')');
 definition:=replace(definition,'btrim(coalesce(p_data->>''notes'',''''))','btrim(coalesce(p_data->>''notes'',''''),'||quote_literal(whitespace)||')');
 definition:=replace(definition,'length(coalesce(p_ref,''''))','length(btrim(coalesce(p_ref,''''),'||quote_literal(whitespace)||'))');
 definition:=replace(definition,'btrim(p_note)','btrim(p_note,'||quote_literal(whitespace)||')');
 if definition=original and strpos(definition,quote_literal(whitespace))=0 then raise exception 'Unknown wardrobe validation definition; refusing an incomplete upgrade';end if;
 if signature='public.cb_save_wardrobe_appointment(uuid,uuid,bigint,uuid,jsonb)' then
  if strpos(definition,'This local fitting time does not exist')=0 then
   definition:=replace(definition,'if ends<=starts then', 'if (starts at time zone (p_data->>''timeZone'')) is distinct from (p_data->>''start'')::timestamp or (ends at time zone (p_data->>''timeZone'')) is distinct from (p_data->>''end'')::timestamp then raise exception ''This local fitting time does not exist in the selected time zone. Choose a time outside the daylight-saving clock change.'';end if; if ends<=starts then');
  end if;
  if strpos(definition,'This local fitting time does not exist')=0 then raise exception 'Wardrobe appointment time validation could not be upgraded safely';end if;
 end if;
 execute definition;
 end loop;
end;
$migration$;
notify pgrst,'reload schema';
commit;
