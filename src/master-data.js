import masters from '../master-fields.json';

export {masters};
export const routes = Object.fromEntries([
  ...Object.keys(masters).map(key=>['/admin/' + key,key]),
  ['/admin/geography','geography'], ['/admin/branches','sites'], ['/admin/rights','user-roles'],
  ['/admin/document-series','document-series'], ['/admin/configuration','configuration'],
]);
export const aliases = {
  states:{countryId:'country'}, cities:{stateId:'state'},
  companies:{internationalTaxId:'tax_id'}, sites:{companyId:'company',cityId:'city',addressLine1:'address'},
  codes:{codeType:'category'}, 'user-roles':{userId:'user',roleId:'role'},
};

export function masterValues(module,row) {
  const d = {...row.details};
  for (const [key,old] of Object.entries(aliases[module] || {})) d[key] ??= d[old];
  return {
    ...d,id:row.id,code:row.code,name:row.name,status:row.status === 'active' ? 'Active' : 'Inactive',
    ...(module === 'countries' && {isoCode:d.isoCode ?? (/^[a-z]{2}$/i.test(row.code) ? row.code.toUpperCase() : '')}),
    ...(module === 'users' && {username:d.email,firstName:d.firstName ?? row.name?.split(' ')[0],
      lastName:d.lastName ?? row.name?.split(' ').slice(1).join(' ')}),
    ...(module === 'menus' && {moduleId:d.moduleId ?? 'admin',route:d.route ?? (d.module ? '/admin/' + d.module : '')}),
    ...(module === 'roles' && {roleId:row.id,createdAt:d.createdAt}),
    ...(module === 'sites' && {branchNumber:row.id,gstStateCode:d.gstNumber?.slice(0,2)}),
  };
}

export function initialMaster(module,row) {
  const fields = masters[module].fields;
  const initial = Object.fromEntries(fields.map(field => [field.key,
    field.initial ?? (field.key === 'moduleId' ? 'admin' : field.multiple || field.type === 'bankGrid' ? [] : field.choices?.[0] ?? '')]));
  if (!row) return initial;
  for (const [key,value] of Object.entries(masterValues(module,row))) if (value !== undefined) initial[key] = value;
  return initial;
}

export function packageMaster(module,draft,row) {
  const details = Object.fromEntries(masters[module].fields
    .filter(field=>(!field.readOnly || field.submitDerived) && !['code','name','status'].includes(field.key))
    .map(field=>[field.key,typeof draft[field.key] === 'string' ? draft[field.key].trim() : draft[field.key]]));
  const code = module === 'users' ? row?.code || crypto.randomUUID() :
    module === 'user-roles' ? row?.code || 'UR-' + details.userId + '-' + details.roleId : draft.code.trim();
  const name = module === 'users' ? [details.firstName,details.middleName,details.lastName].filter(Boolean).join(' ') :
    module === 'user-roles' ? 'User ' + details.userId + ' / Role ' + details.roleId : draft.name.trim();
  return {code,name,status:draft.status === 'Inactive' ? 'inactive' : 'active',details};
}

export function validateDemoMaster(module,input,records,id) {
  const schema=masters[module];
  const details={...input.details};
  const entry={...details,code:input.code,name:input.name,status:input.status==='active' ? 'Active' : 'Inactive'};
  const previous=records.find(row=>row.id===id);
  const find=(source,value)=>records.find(row=>row.module===source && row.id===value);
  const error=message=>{throw new Error(message);};
  const normalize=value=>String(value ?? '').trim().toLowerCase();
  if (module==='cities' && !details.countryId) {
    const state=find('states',details.stateId);
    if (!state) error('Choose a valid state.');
    details.countryId=masterValues('states',state).countryId;
    if (!details.countryId) error('Choose a state with a country.');
  }
  if (['companies','sites','users'].includes(module)) {
    const city=find('cities',details.cityId);
    if (city) {
      const related=masterValues('cities',city);
      for (const key of ['stateId','countryId']) {
        if (!related[key] || (details[key] && details[key]!==related[key])) error('The selected state and country must match the city.');
        details[key]=related[key];
      }
    }
  }
  for (const field of schema.fields) {
    if (field.readOnly && !field.submitDerived) continue;
    const value=['code','name','status'].includes(field.key) ? entry[field.key] : details[field.key];
    const required=!field.optional || (field.requiredWhen && Object.entries(field.requiredWhen).every(([key,value])=>details[key]===value));
    if (!value?.length && !value && required) error(field.label+' is required.');
    if (Array.isArray(value) && field.multiple && required && !value.length) error(field.label+' is required.');
    if (!value || value.length===0) continue;
    if (field.choices && (field.multiple ? value : [value]).some(item=>!field.choices.includes(item))) {
      error('Choose a valid option for '+field.label.toLowerCase()+'.');
    }
    if (field.pattern && !new RegExp('^(?:'+field.pattern+')$').test(value)) error(field.label+' has an invalid format.');
    if (field.type==='number' || field.type==='decimal') {
      const number=Number(value);
      if (!Number.isFinite(number) || number<(field.min ?? 0) || number>(field.max ?? Infinity)
        || (field.type==='number' && !/^[0-9]{1,10}$/.test(value))) error(field.label+' has an invalid value.');
    }
    if (field.type==='url' && !/^https?:\/\/[^\s/]+(?:\/[^\s]*)?$/i.test(value)) error(field.label+' must be an HTTP or HTTPS URL.');
    if (field.type==='email' && !/^[^@\s]+@[^@\s]+$/.test(value)) error(field.label+' has an invalid format.');
    if (field.type==='bankGrid' && (value.filter(account=>account.isDefault).length>1 ||
      value.some(account=>!account.bankName.trim() || !account.accountNumber.trim()))) error('Enter each bank name and account number and select only one default.');
    if (field.source && field.source!=='modules') {
      if (field.key==='currency') {
        const currency=records.find(row=>row.module==='codes' && row.status==='active' &&
          normalize(row.code)===normalize(value) && normalize(masterValues('codes',row).codeType)==='currency');
        if (!currency) error('Choose an active currency from Codes Master.');
        continue;
      }
      for (const target of field.multiple ? value : [value]) {
        const row=find(field.source,target);
        const parent=row && masterValues(field.source,row);
        if (!parent || (field.match && parent[field.match]!==details[field.match]) ||
          Object.entries(field.sourceFilter ?? {}).some(([key,expected])=>normalize(parent[key])!==normalize(expected))) {
          error('Choose a valid option for '+field.label.toLowerCase()+'.');
        }
        const existing=previous && masterValues(module,previous)[field.key];
        if (['branchId','roleId','roleIds'].includes(field.key) && row.status==='inactive' && ![existing].flat().includes(target)) {
          error('An inactive branch or role cannot be assigned.');
        }
      }
    }
  }
  const unique=(keys)=>records.some(row=>row.module===module && row.id!==id &&
    keys.every(key=>normalize(masterValues(module,row)[key])===normalize(entry[key])));
  if (schema.uniqueBy && unique(schema.uniqueBy)) {
    error(module==='codes' ? 'This code already exists for the selected Code Type.' :
      'A record already exists with this combination.');
  }
  for (const field of schema.fields) if (field.unique && !field.readOnly && unique([field.key])) error(field.label+' already exists.');
  for (const [start,end] of [['financialYearStart','financialYearEnd'],['dateOfBirth','dateOfJoining'],
    ['dateOfJoining','dateOfLeaving'],['startsOn','endsOn']]) {
    if (details[start] && details[end] && details[end]<details[start]) {
      error(schema.fields.find(field=>field.key===end).label+' must be on or after the start date.');
    }
  }
  if (module==='roles') {
    if (Number(details.level)===1 && input.code!=='ADM') error('Level 1 is reserved for Company Admin.');
    const parent=find('roles',details.reportsToRoleId);
    if (parent && (parent.id===id || Number(parent.details.level ?? 3)>=Number(details.level))) {
      error('The parent role must have a higher rank (a lower level number).');
    }
    if (previous?.details.roleType==='System' && details.roleType!=='System') error('System roles cannot be converted to custom roles.');
    if (id && records.some(row=>row.module==='roles' && row.details.reportsToRoleId===id &&
      Number(row.details.level)<=Number(details.level))) error('This level must rank above every role that reports to it.');
    if (previous?.status==='active' && input.status==='inactive') {
      const now=new Date();
      const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Kolkata'}).format(now);
      const active=new Set(records.filter(row=>row.module==='users' && row.status==='active' &&
        (!row.details.dateOfLeaving || row.details.dateOfLeaving>=today)).map(row=>row.id));
      if (records.some(row=>active.has(row.id) && row.details.roleIds?.includes(id)) ||
        records.some(row=>row.module==='user-roles' && row.status==='active' &&
          (!row.details.endsOn || row.details.endsOn>=today) &&
          (row.details.roleId ?? row.details.role)===id && active.has(row.details.userId ?? row.details.user))) {
        error('Move active users to another role first.');
      }
    }
  }
  if (module==='users') {
    if (unique(['auth_id'])) error('Supabase Auth ID already exists.');
    details.auth_id=details.auth_id.toLowerCase();
  }
  if (module==='codes' && previous && records.some(row=>(row.details.industryId===id && normalize(details.codeType)!=='industry')
    || (row.details.zoneCodeId===id && normalize(details.codeType)!=='zone'))) error('This code type is in use.');
  if (module==='codes' && previous && normalize(masterValues('codes',previous).codeType)==='currency' &&
    (normalize(details.codeType)!=='currency' || normalize(input.code)!==normalize(previous.code) || input.status!=='active') &&
    records.some(row=>row.module==='companies' && normalize(row.details.currency)===normalize(previous.code))) {
    error('This currency is in use in Company Master.');
  }
  if (previous && ['states','cities'].includes(module)) {
    const parent=module==='states' ? 'countryId' : 'stateId';
    const link=module==='states' ? 'stateId' : 'cityId';
    if (details[parent]!==masterValues(module,previous)[parent] &&
      records.some(row=>['users','companies','sites','cities'].includes(row.module) &&
        masterValues(row.module,row)[link]===id)) error("Update linked records before changing this location's parent.");
  }
  if (module==='sites') {
    const country=find('countries',details.countryId);
    if (country && masterValues('countries',country).isoCode.toUpperCase()==='IN') {
      if (!/^[0-9]{6}$/.test(details.postalCode)) error('PIN code must be 6 digits for India.');
      if (details.mobile && !/^[0-9]{10}$/.test(details.mobile)) error('Branch mobile must be 10 digits for India.');
    }
  }
  return details;
}
