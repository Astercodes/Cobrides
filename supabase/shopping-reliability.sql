-- Validate meaningful shopping names and progress notes without rewriting existing records.
begin;
do $migration$
declare signature text; definition text; before_definition text;
 whitespace text := E' \t\r\n\f'||chr(11)||chr(160)||chr(5760)||chr(8192)||chr(8193)||chr(8194)||chr(8195)||chr(8196)||chr(8197)||chr(8198)||chr(8199)||chr(8200)||chr(8201)||chr(8202)||chr(8232)||chr(8233)||chr(8239)||chr(8287)||chr(12288)||chr(65279);
begin
 foreach signature in array array['public.cb_save_shopping_list(uuid,uuid,bigint,uuid,text,uuid[],boolean)','public.cb_save_shopping_item(uuid,uuid,bigint,uuid,uuid,jsonb)','public.cb_update_shopping_status(uuid,bigint,uuid,text,text)'] loop
  select pg_get_functiondef(to_regprocedure(signature)) into definition;
  if definition is null then raise exception 'Install shared shopping before shopping reliability';end if;
  before_definition := definition;
  definition := replace(definition,'btrim(coalesce(p_title,''''))','btrim(coalesce(p_title,''''),'||quote_literal(whitespace)||')');
  definition := replace(definition,'btrim(p_title)','btrim(p_title,'||quote_literal(whitespace)||')');
  definition := replace(definition,'btrim(coalesce(p_data->>''title'',''''))','btrim(coalesce(p_data->>''title'',''''),'||quote_literal(whitespace)||')');
  definition := replace(definition,'btrim(p_note)','btrim(p_note,'||quote_literal(whitespace)||')');
  -- A replay sees the already-upgraded expressions. Fail rather than silently accepting an unknown function body.
  if definition = before_definition and strpos(definition,quote_literal(whitespace))=0 then raise exception 'Installed shopping validation could not be upgraded safely';end if;
  execute definition;
 end loop;
end;
$migration$;
notify pgrst,'reload schema';
commit;
