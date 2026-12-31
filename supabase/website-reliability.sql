-- Meaningful public names and real local celebration times. Existing published snapshots and links stay intact.
begin;
do $migration$
declare signature text; definition text; original text; upgraded boolean:=false;
 whitespace text:=E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
begin
 foreach signature in array array['public.cb_validate_wedding_site_base(jsonb)','public.cb_validate_wedding_site_countdown_base(jsonb)','public.cb_validate_wedding_site(jsonb)'] loop
  select pg_get_functiondef(to_regprocedure(signature)) into definition;
  if definition is null or strpos(definition,'Check the couple names')=0 then continue;end if;
  original:=definition;
  definition:=replace(definition,'btrim(p_data->>''names'')','btrim(p_data->>''names'','||quote_literal(whitespace)||')');
  if strpos(definition,'Add a public celebration name')=0 then
   definition:=replace(definition,'d=r->>''date'';', 'if length(btrim(coalesce(r->>''title'',''''),'||quote_literal(whitespace)||'))=0 then raise exception ''Add a public celebration name'';end if; d=r->>''date'';');
  end if;
  if strpos(definition,'This public celebration time does not exist')=0 then
   definition:=replace(definition,'Choose a valid celebration time zone'';end if;', 'Choose a valid celebration time zone'';end if; if d<>'''' and r->>''time''<>'''' and r->>''timeZone''<>'''' and (((d||'' ''||(r->>''time''))::timestamp at time zone (r->>''timeZone'')) at time zone (r->>''timeZone'')) is distinct from (d||'' ''||(r->>''time''))::timestamp then raise exception ''This public celebration time does not exist in the selected timezone. Choose a time outside the daylight-saving clock change.'';end if;');
  end if;
  if strpos(definition,'Add a public gift name')=0 then
   definition:=replace(definition,'if not public.cb_website_image(r->>''image'')', 'if length(btrim(coalesce(r->>''title'',''''),'||quote_literal(whitespace)||'))=0 then raise exception ''Add a public gift name'';end if; if not public.cb_website_image(r->>''image'')');
  end if;
  if strpos(definition,quote_literal(whitespace))=0 or strpos(definition,'Add a public celebration name')=0 or strpos(definition,'Add a public gift name')=0 or strpos(definition,'This public celebration time does not exist')=0 then raise exception 'Installed website validation could not be upgraded safely';end if;
  execute definition;upgraded:=true;exit;
 end loop;
 if not upgraded then raise exception 'Install wedding publication before website reliability';end if;
end;
$migration$;
notify pgrst,'reload schema';
commit;
