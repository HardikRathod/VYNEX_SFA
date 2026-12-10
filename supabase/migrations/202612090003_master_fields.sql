begin;
create unique index records_codes_type on vynex.records (lower(coalesce(details->>'codeType', details->>'category')), lower(code))
  where module = 'codes';
create unique index records_other_codes on vynex.records (module, lower(code))
  where module <> 'codes';
drop index vynex.records_code;
create unique index records_country_iso on vynex.records (lower(details->>'isoCode'))
  where module = 'countries' and details->>'isoCode' <> '';
create unique index records_states_country_name on vynex.records (coalesce(details->>'countryId', details->>'country'), lower(name))
  where module = 'states';
create unique index records_cities_state_name on vynex.records (coalesce(details->>'stateId', details->>'state'), lower(name))
  where module = 'cities';
create unique index records_user_email on vynex.records (lower(details->>'email'))
  where module = 'users' and details->>'email' <> '';
create unique index records_menu_module_name on vynex.records (coalesce(details->>'moduleId','admin'), lower(name))
  where module = 'menus';
commit;
