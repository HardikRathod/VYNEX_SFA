import {createClient} from '@supabase/supabase-js';
import modules from '../modules.json';
import adminMenu from '../admin-menu.json';
import {aliases,masters,routes,validateDemoMaster} from './master-data';

export const geographyModules = ['cities','states','countries'];
export {adminMenu};

export const demo = import.meta.env.VITE_DEMO_MODE === 'true' ||
  (import.meta.env.DEV && import.meta.env.VITE_DEMO_MODE !== 'false');
const project = 'https://hdjeelwfdmjrjdsqhena.supabase.co';
const key = 'sb_publishable_4CIYSoUx34a8x5xmOtOjjQ_rFeFt7Ns';
export const auth = demo ? null : createClient(
  import.meta.env.VITE_SUPABASE_URL || project, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || key
);
const base = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');
const storage = 'vynex-sfa-demo-v1';
const samples = {
  countries: [['IN','India'],['US','United States'],['GB','United Kingdom'],['AE','United Arab Emirates']],
  states: [['GJ','Gujarat',{country:1}],['MH','Maharashtra',{country:1}]],
  cities: [['AMD','Ahmedabad',{state:5}],['BOM','Mumbai',{state:6}]],
  codes: [['RETAIL','Retail',{category:'Channel'}]],
  companies: [['VNX','Vynex Distribution'],['NSL','Northstar Logistics']],
  sites: [['AMD-HQ','Ahmedabad Headquarters',{company:10,city:7,address:'Ahmedabad, Gujarat'}],['Mumbai','Mumbai Branch',{company:10,city:8,address:'Mumbai, Maharashtra'}]],
  warehouses: [['WH-WEST','Western Distribution Hub',{site:12}],['WH-CENTRAL','Central Warehouse',{site:13}]],
  users: [['PRIYA','Priya Sharma',{email:'priya@example.com',auth_id:'5c3b6aaa-4a95-45fd-8df0-6216968a3d91'}],['AMIT','Amit Mehta',{email:'amit@example.com',auth_id:'618c9051-27d0-4a5c-96a0-91f2e12a8199'}]],
  menus: [['WAREHOUSE','Warehouse Management',{module:'warehouses'}]],
  roles: [['OPS','Operations Manager',{modules:'sites,warehouses'}]],
  'user-roles': [['PRIYA-OPS','Priya Sharma / Operations Manager',{user:16,role:19}]],
  'document-series': [['SO','Sales Orders',{prefix:'SO-',next_number:1001}]],
  configuration: [['CURRENCY','Default Currency',{value:'INR'}]],
};
let sequence = 0;
const initial = modules.flatMap(({id:module}) => samples[module].map(([code,name,details={}]) => {
  const id = ++sequence;
  return {id,module,code,name,details,status:id === 11 || id === 17 ? 'inactive' : 'active',
    updated_at:new Date(Date.now() - (sequence % 9) * 86400000).toISOString()};
}));
const menuVersion = storage + '-admin-menu';
const save = data => {
  localStorage.setItem(storage, JSON.stringify(data));
  localStorage.setItem(menuVersion,'1');
};

function addMasterMenus(data) {
  let id = data.reduce((highest,row) => Math.max(highest,row.id),0);
  const existing = data.filter(row => row.module === 'menus');
  const updated = data.map(row => row.module === 'menus' && row.code === 'WAREHOUSE' &&
    row.details.module === 'warehouses' && row.name === 'Warehouse Management'
    ? {...row,name:'Warehouse Master'} : row);
  return [...updated,...adminMenu.filter(item => !existing.some(row =>
    row.code.toLowerCase() === item.code.toLowerCase() || row.details.module === item.target))
    .map(item => ({id:++id,module:'menus',code:item.code,name:item.label,status:'active',
      details:{module:item.target},updated_at:new Date().toISOString()}))];
}

const demoSeed = addMasterMenus(initial);
function records() {
  const stored = JSON.parse(localStorage.getItem(storage) || 'null');
  if (!stored) return demoSeed;
  if (localStorage.getItem(menuVersion)) return stored;
  const upgraded = addMasterMenus(stored);
  save(upgraded);
  return upgraded;
}
export const moduleById = id => modules.find(module => module.id === id);

async function request(path, options = {}) {
  const {data:{session}} = await auth.auth.getSession();
  const res = await fetch(base + '/api' + path, {...options, headers:{
    'Content-Type':'application/json', Authorization:'Bearer ' + (session?.access_token || '')
  }});
  if (!res.ok) {
    const payload = await res.json().catch(() => ({}));
    throw new Error(typeof payload.detail === 'string' ? payload.detail : 'The request could not be completed.');
  }
  return res.status === 204 ? null : res.json();
}

export function setLoginPassword(id,password) {
  return request('/users/' + id + '/login-password',{method:'PUT',body:JSON.stringify({password})});
}

export async function listCodeTypes(query = '') {
  const search = query.trim().slice(0,160);
  if (!demo) return request('/code-types?' + new URLSearchParams({q:search}));
  const types = new Map();
  for (const row of records()) {
    if (row.module !== 'codes') continue;
    const label = (row.details.codeType ?? row.details.category ?? '').trim();
    const key = label.toLowerCase();
    if (label && key.includes(search.toLowerCase()) && !types.has(key)) types.set(key,label);
  }
  return [...types.values()].sort((a,b)=>a.localeCompare(b)).slice(0,50);
}

export async function isDuplicateCode(codeType,code,exclude) {
  const type = codeType.trim();
  const entry = code.trim();
  if (!type || !entry) return false;
  if (!demo) {
    const query = new URLSearchParams({code_type:type,code:entry});
    if (exclude) query.set('exclude',exclude);
    return (await request('/code-availability?' + query)).duplicate;
  }
  return records().some(row=>row.module === 'codes' && row.id !== exclude &&
    (row.details.codeType ?? row.details.category ?? '').trim().toLowerCase() === type.toLowerCase() &&
    row.code.trim().toLowerCase() === entry.toLowerCase());
}

export async function listCompanyCurrencies(query='',before='') {
  const q = query.trim().slice(0,160);
  if (!demo) {
    const params = new URLSearchParams({q});
    if (before) params.set('before',before);
    return request('/company-currencies?' + params);
  }
  const rows = records().filter(row=>isCurrencyCode(row) && row.status === 'active' &&
    /^[a-z]{3}$/i.test(row.code) && (!before || row.id < before) &&
    (row.name + ' ' + row.code).toLowerCase().includes(q.toLowerCase())).sort((a,b)=>b.id-a.id);
  return {items:rows.slice(0,20),next:rows.length > 20 ? rows[19].id : null};
}

function isCurrencyCode(row) {
  return row.module === 'codes' && (row.details.codeType ?? row.details.category ?? '').toLowerCase() === 'currency';
}

export async function list(module, query='', status='', before='', match='', value='') {
  const params = new URLSearchParams({q:query.trim(),status});
  if (before) params.set('before',before);
  if (match) {params.set('match',match);params.set('value',value);}
  if (!demo) return request('/records/' + module + '?' + params);
  const q = query.trim().toLowerCase();
  const data = records();
  const matches = data.filter(r => r.module === module && (!before || r.id < before)
    && (!status || r.status === status) && (r.name + ' ' + r.code).toLowerCase().includes(q)
    && (!match || String(r.details[match] ?? r.details[aliases[module]?.[match]] ?? '').toLowerCase() === String(value).toLowerCase()))
    .sort((a,b) => b.id - a.id);
  const labels = Object.fromEntries(data.map(row=>[row.id,row.name]));
  return {items:matches.slice(0,20).map(row=>({...demoRecord(row,data),labels})), next:matches.length > 20 ? matches[19].id : null};
}
function demoRecord(row,data) {
  if (row?.module !== 'cities' || row.details.countryId) return row;
  const state = data.find(item=>item.id === (row.details.stateId ?? row.details.state));
  return {...row,details:{...row.details,countryId:state?.details.countryId ?? state?.details.country}};
}
export async function getRecord(module,id) {
  if (!demo) return request('/records/' + module + '/' + id);
  const data = records();
  return demoRecord(data.find(r => r.id === id && r.module === module),data);
}
export async function put(module, input, id) {
  if (!demo) return request('/records/' + module + (id ? '/' + id : ''), {
    method:id ? 'PUT' : 'POST',body:JSON.stringify(input)
  });
  const data = records();
  const schema = masters[module];
  if (schema) {
    const all = data.map(row=>demoRecord(row,data));
    const details = validateDemoMaster(module,input,all,id);
    for (const [key,old] of Object.entries(aliases[module] || {})) details[old] = details[key];
    if (module === 'menus') details.module = routes[details.route] || '';
    input = {...input,details};
  }
  if (module !== 'codes' && data.some(r => r.id !== id && r.module === module && r.code.toLowerCase() === input.code.toLowerCase())) {
    throw new Error('This code already exists.');
  }
  const nextId = data.reduce((highest, row) => Math.max(highest,row.id),Date.now()) + 1;
  const row = {...input,id:id || nextId,module,updated_at:new Date().toISOString()};
  save([...data.filter(r => r.id !== id),row]);
  return row;
}
export async function remove(module,id) {
  if (!demo) return request('/records/' + module + '/' + id,{method:'DELETE'});
  const data = records();
  const currency = module === 'codes' && data.find(row=>row.id === id && isCurrencyCode(row));
  if (currency && data.some(row=>row.module === 'companies' && row.details.currency?.toLowerCase() === currency.code.toLowerCase())) {
    throw new Error('This currency is in use in Company Master.');
  }
  if (module === 'roles' && data.find(row=>row.id===id)?.details.roleType === 'System') {
    throw new Error('System roles cannot be deleted.');
  }
  if (data.some(r => Object.entries(moduleById(r.module).fields).some(([key,target]) => target === module && r.details[key] === id)
    || masters[r.module]?.fields.some(field=>field.source===module &&
      [r.details[field.key]].flat().includes(id)))) {
    throw new Error('This record is referenced by another module.');
  }
  save(data.filter(r => r.id !== id));
}

export async function summary(days) {
  if (!demo) return request('/summary?days=' + days);
  const data = records();
  const istOffset = 330 * 60000;
  const now = new Date(Date.now() + istOffset);
  const buckets = Math.min(days,7);
  const span = Math.ceil(days / buckets);
  const activity = Array.from({length:buckets}, (_,index) => {
    const start = new Date(now);
    start.setUTCDate(now.getUTCDate() - days + 1 + index * span);
    start.setUTCHours(0,0,0,0);
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + span);
    return {date:start.toISOString().slice(0,10), count:data.filter(r => Date.parse(r.updated_at) + istOffset >= +start && Date.parse(r.updated_at) + istOffset < +end).length};
  });
  const navigation = [...new Map(data.filter(row => row.module === 'menus' && row.status === 'active'
    && (row.details.module === 'geography' || moduleById(row.details.module))).sort((a,b) => a.id - b.id)
    .map(row => [row.details.module,{target:row.details.module,label:row.name,position:row.details.sortOrder}])).values()]
    .sort((a,b) => a.label.localeCompare(b.label));
  return {allowed:modules.map(m => m.id),navigation,counts:Object.fromEntries(modules.map(m => {
    const rows = data.filter(r => r.module === m.id);
    return [m.id,{total:rows.length,active:rows.filter(r => r.status === 'active').length}];
  })), recent:[...data].sort((a,b) => b.updated_at.localeCompare(a.updated_at)).slice(0,5),activity};
}

