-- Cobridey Feature 03 validation fixes. Existing wedding records are preserved.
-- Validates future project details and financial writes. Safe to run again.
begin;
create or replace function public.cb_project_details(p_details jsonb) returns jsonb language plpgsql set search_path='' as $$
declare result jsonb; value text; entry jsonb; clean_phases jsonb; phase_name text; clean_dates jsonb;
begin
 if jsonb_typeof(p_details)<>'object' or octet_length(p_details::text)>20000 then raise exception 'Invalid project details'; end if;
 select coalesce(jsonb_object_agg(key,val),'{}') into result from jsonb_each(p_details) x(key,val)
 where key in ('date','dateStatus','location','anniversary','candidateDates','phases');
 for value in select result->>'date' union all select result->>'anniversary' loop
  if coalesce(value,'')<>'' then if value !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Use a valid date'; end if;perform value::date;end if;
 end loop;
 if result->>'dateStatus'='Confirmed' and coalesce(result->>'date','')='' then raise exception 'Add a date before confirming it';end if;
 if result ? 'dateStatus' and result->>'dateStatus' not in ('Projected','Tentative','Confirmed') then raise exception 'Choose a valid date status';end if;
 for value in select unnest(array['date','dateStatus','location','anniversary']) loop
  if result ? value and jsonb_typeof(result->value)<>'string' then raise exception 'Project details must use text values';end if;
 end loop;
 if result ? 'phases' then
  if jsonb_typeof(result->'phases')<>'array' then raise exception 'Planning phases must be a list';end if;
  clean_phases:='[]'::jsonb;
  for entry in select jsonb_array_elements(result->'phases') loop
   if jsonb_typeof(entry)<>'string' then raise exception 'Planning phases must use names';end if;
   phase_name:=trim(entry#>>'{}');
   if length(phase_name)>120 then raise exception 'Planning phase names must be at most 120 characters';end if;
   if phase_name<>'' and not clean_phases @> jsonb_build_array(phase_name) then clean_phases:=clean_phases||jsonb_build_array(phase_name);end if;
  end loop;
  if jsonb_array_length(clean_phases)=0 then raise exception 'Add at least one planning phase';end if;
  result:=jsonb_set(result,'{phases}',clean_phases);
 end if;
 if result ? 'candidateDates' then
  if jsonb_typeof(result->'candidateDates')<>'array' then raise exception 'Candidate dates must be a list';end if;
  clean_dates:='[]'::jsonb;
  for value in select jsonb_array_elements_text(result->'candidateDates') loop if value !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Use valid candidate dates';end if;perform value::date;if not clean_dates @> jsonb_build_array(value) then clean_dates:=clean_dates||jsonb_build_array(value);end if;end loop;
  result:=jsonb_set(result,'{candidateDates}',clean_dates);
 end if;
 if length(coalesce(result->>'location',''))>300 then raise exception 'Location is too long';end if;
 return result;
end; $$;

create or replace function public.cb_validate_project_finance() returns trigger
language plpgsql set search_path='' as $$
begin
 if new.budget is null or new.budget::text in ('NaN','Infinity','-Infinity') or new.budget<0 or new.budget>100000000 then
  raise exception 'Use a project budget from 0 to 100,000,000';
 end if;
 return new;
end; $$;
drop trigger if exists cb_project_finance_valid on public.cb_project_finances;
create trigger cb_project_finance_valid before insert or update of budget on public.cb_project_finances
 for each row execute function public.cb_validate_project_finance();
notify pgrst,'reload schema';
commit;
