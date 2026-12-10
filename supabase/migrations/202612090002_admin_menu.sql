begin;
insert into vynex.records (module, code, name, status, details)
select 'menus', defaults.code, defaults.name, 'active', jsonb_build_object('module', defaults.target)
from (values
  ('ADMIN_CODES', 'Codes Master', 'codes'),
  ('ADMIN_GEOGRAPHY', 'City State Country Master', 'geography'),
  ('ADMIN_COMPANY', 'Company Master', 'companies'),
  ('ADMIN_SITE', 'Site/Location Master', 'sites'),
  ('WAREHOUSE', 'Warehouse Master', 'warehouses'),
  ('ADMIN_USER', 'User Master', 'users'),
  ('ADMIN_MENU', 'Menu Master', 'menus'),
  ('ADMIN_ROLE', 'Role Master', 'roles'),
  ('ADMIN_USER_ROLE', 'User Role Association Master', 'user-roles')
) as defaults(code, name, target)
where not exists (
  select 1 from vynex.records
  where module = 'menus' and details->>'module' = defaults.target
)
on conflict (module, lower(code)) do nothing;
commit;
