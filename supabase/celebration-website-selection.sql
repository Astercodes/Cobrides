-- Keep the wedding countdown independent from the selected celebration cards.
-- Run after wedding-website-palette.sql. Existing published content and guest URLs remain intact.
begin;
do $$begin
 if to_regprocedure('public.cb_validate_wedding_site_countdown_base(jsonb)') is null then alter function public.cb_validate_wedding_site(jsonb) rename to cb_validate_wedding_site_countdown_base;end if;
end;$$;
create or replace function public.cb_validate_wedding_site(p_data jsonb) returns void language plpgsql stable set search_path='' as $$
begin
 perform public.cb_validate_wedding_site_countdown_base(p_data-array['weddingDate','weddingTimeZone']::text[]);
 if p_data ? 'weddingDate' then
  if jsonb_typeof(p_data->'weddingDate') is distinct from 'string' or p_data->>'weddingDate' !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'Use a valid website countdown date';end if;
  perform (p_data->>'weddingDate')::date;
 end if;
 if p_data ? 'weddingTimeZone' then
  if jsonb_typeof(p_data->'weddingTimeZone') is distinct from 'string' or not exists(select 1 from pg_catalog.pg_timezone_names where name=p_data->>'weddingTimeZone') then raise exception 'Choose a valid website countdown timezone';end if;
 end if;
end;$$;
create or replace function public.cb_wedding_countdown_view(p_site jsonb,p_date text) returns jsonb language plpgsql stable set search_path='' as $$
begin
 if p_site is null or coalesce(p_site->>'weddingDate','')<>'' or exists(select 1 from jsonb_array_elements(coalesce(p_site->'events','[]')) e where coalesce(e->>'date','')<>'') then return p_site;end if;
 if coalesce(p_date,'') !~ '^\d{4}-\d{2}-\d{2}$' then return p_site;end if;
 begin perform p_date::date;exception when others then return p_site;end;
 return p_site||jsonb_build_object('weddingDate',p_date,'weddingTimeZone','UTC');
end;$$;
revoke all on function public.cb_validate_wedding_site_countdown_base(jsonb),public.cb_validate_wedding_site(jsonb),public.cb_wedding_countdown_view(jsonb,text) from public,anon,authenticated;
do $$begin execute pg_get_functiondef('public.cb_save_wedding_site(uuid,bigint,uuid,jsonb)'::regprocedure);execute pg_get_functiondef('public.cb_set_wedding_publication(uuid,bigint,uuid,text)'::regprocedure);end;$$;
notify pgrst,'reload schema';
commit;
