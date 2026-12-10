import React,{useCallback,useEffect,useId,useRef,useState} from 'react';
import {ChevronDown,Plus} from 'lucide-react';
import BranchMap from './BranchMap';
import {demo,list,getRecord,listCodeTypes,isDuplicateCode,listCompanyCurrencies,put,setLoginPassword} from './data';
import {initialMaster,masterValues,masters,packageMaster,routes} from './master-data';
import {BankDetailsGrid,RolePermissions} from './MasterGrids';
import modules from '../modules.json';
import './master.css';

const adminModules = [{id:'admin',name:'Admin Module'}];
const duplicateCodeMessage = 'This code already exists for the selected Code Type.';
const requiresActive = field => ['branchId','roleId','roleIds','currency'].includes(field.key);
const requiredFor = (field,draft) => !field.optional || (field.requiredWhen &&
  Object.entries(field.requiredWhen).every(([key,value])=>draft[key] === value));

export function MasterSelect({label,value,selectedLabel,options,required,disabled,change,onSearch,more,error,loading,add}) {
  const [open,setOpen] = useState(false);
  const [search,setSearch] = useState('');
  const [active,setActive] = useState(-1);
  const id = useId();
  const input = useRef(null);
  const matches = onSearch ? options : options.filter(option=>
    option.label.toLowerCase().includes(search.trim().toLowerCase()));

  function filter(text) {
    setSearch(text);
    setActive(-1);
    onSearch?.(text);
  }
  function close() {
    setOpen(false);
    filter('');
  }
  function choose(option) {
    change(option?.value ?? '',option?.row);
    input.current.focus();
    close();
  }
  function onKeyDown(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) setOpen(true);
      else if (matches.length) setActive(index=>event.key === 'ArrowDown' ?
        (index + 1) % matches.length : index <= 0 ? matches.length - 1 : index - 1);
    } else if (event.key === 'Enter' && open) {
      event.preventDefault();
      if (matches[active]) choose(matches[active]);
    }
  }
  return <div className="code-type-combo" onBlur={event=>{
    if (!event.currentTarget.contains(event.relatedTarget)) close();
  }}>
    <input ref={input} role="combobox" aria-label={label} aria-required={required || undefined}
      aria-autocomplete="list" aria-expanded={open} aria-controls={id + '-list'}
      aria-activedescendant={open && matches[active] ? id + '-option-' + active : undefined}
      placeholder={open ? 'Type to filter' : 'Select ' + label.toLowerCase()}
      value={open ? search : selectedLabel} disabled={disabled} autoComplete="off"
      onFocus={event=>{if (!open) event.target.select();}}
      onKeyDown={onKeyDown} onChange={event=>{setOpen(true);filter(event.target.value);}}/>
    <button type="button" className="code-type-toggle" aria-label={'Show ' + label.toLowerCase() + ' options'}
      aria-expanded={open} aria-controls={id + '-list'} disabled={disabled}
      onClick={()=>{input.current.focus();if (open) close();else setOpen(true);}}><ChevronDown size={16}/></button>
    {open && <div className="code-type-popup">
      <ul id={id + '-list'} role="listbox" aria-label={label}>
        {matches.map((option,index)=><li key={option.value} id={id + '-option-' + index}
          role="option" aria-selected={index === active} onMouseDown={event=>event.preventDefault()}
          onClick={()=>choose(option)}>{option.label}</li>)}
      </ul>
      {!matches.length && <p role="status">{loading ? 'Loading options…' : error || 'No matching options.'}</p>}
      {(more || (value && !required) || (add && !matches.length && !loading)) && <div className="select-popup-actions">
        {add && !matches.length && !loading && <button type="button" className="admin-primary" onClick={()=>{close();add();}}>
          <Plus size={15}/> Add
        </button>}
        {more && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={more}>More options</button>}
        {value && !required && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={()=>choose()}>Clear selection</button>}
      </div>}
    </div>}
  </div>;
}

function RecordOptions({field,value,draft,original,change,add,revision}) {
  const [query,setQuery] = useState('');
  const [page,setPage] = useState({items:[],next:null});
  const [selected,setSelected] = useState([]);
  const [error,setError] = useState('');
  const [loaded,setLoaded] = useState(null);
  const {source,match,copyFromSource,multiple,sourceFilter,key,label,valueField} = field;
  const currency = key === 'currency';
  const filters = copyFromSource ? Object.entries(sourceFilter || {}) :
    Object.entries({...sourceFilter,...(match ? {[match]:draft[match]} : {})});
  const signature = JSON.stringify(filters);
  const canSearch = !!source && source !== 'modules' && filters.every(([,entry])=>entry);
  const activeOnly = requiresActive(field) && !currency;
  const lookupKey = JSON.stringify([signature,query,revision]);
  const loading = canSearch && loaded !== lookupKey;
  const showAdd = add && canSearch && !loading && !error;
  useEffect(()=>{
    let current = true;
    setPage({items:[],next:null});
    setError('');
    if (canSearch) {
      const [matchKey,matchValue] = JSON.parse(signature)[0] || [];
      const timer = setTimeout(()=>(currency ? listCompanyCurrencies(query) :
        list(source,query,activeOnly ? 'active' : '', '', matchKey,matchValue))
        .then(result=>{if (current) {setPage(result);setLoaded(lookupKey);}})
        .catch(problem=>{if (current) {setError(problem.message);setLoaded(lookupKey);}}),query ? 180 : 0);
      return ()=>{current=false;clearTimeout(timer);};
    }
  },[canSearch,signature,source,query,activeOnly,currency,lookupKey]);
  const valueKey = JSON.stringify(value || (multiple ? [] : ''));
  useEffect(()=>{
    if (!source || source === 'modules' || valueField) return;
    let current = true;
    const parsed = JSON.parse(valueKey);
    const ids = multiple ? parsed : parsed ? [parsed] : [];
    Promise.all(ids.map(id=>getRecord(source,id).catch(()=>null)))
      .then(rows=>{if (current) setSelected(rows.filter(Boolean));});
    return ()=>{current=false;};
  },[source,multiple,valueKey,valueField]);
  const options = source === 'modules' ? adminModules :
    [...new Map([...selected,...page.items].filter(row=>key !== 'reportsToRoleId' || row.id !== original?.id)
      .map(row=>[row.id,row])).values()];
  async function nextPage() {
    const [matchKey,matchValue] = filters[0] || [];
    try {
      const result = currency ? await listCompanyCurrencies(query,page.next) :
        await list(source,query,activeOnly ? 'active' : '',page.next,matchKey,matchValue);
      setPage({items:[...page.items,...result.items],next:result.next});
    } catch (problem) {setError(problem.message);}
  }
  const required = requiredFor(field,draft) && !field.derivedFrom;
  const hint = !options.length && field.emptyHint;
  const rowLabel = row=>row.name + (row.code ? ' (' + row.code + ')' : '');
  if (!multiple) {
    const available = options.filter(row=>rowLabel(row).toLowerCase().includes(query.trim().toLowerCase()));
    const optionValue = row=>valueField === 'code' ? row.code.toUpperCase() : row.id;
    const selectedRow = options.find(row=>optionValue(row)===value);
    return <fieldset className="admin-field" data-master-field={key}>
      <legend>{label}{requiredFor(field,draft) && <span className="admin-required"> *</span>}</legend>
      <MasterSelect label={label} value={value} required={required}
        selectedLabel={selectedRow ? rowLabel(selectedRow) : value ? valueField ? value : 'Record ' + value : ''}
        disabled={field.readOnly || !!(field.derivedFrom && draft[field.derivedFrom]) || (!canSearch && source !== 'modules')}
        options={(loading ? [] : available).map(row=>({value:optionValue(row),label:rowLabel(row),
          row:source === 'modules' || valueField ? undefined : masterValues(source,row)}))}
        change={change} onSearch={source === 'modules' ? undefined : setQuery} more={!loading && page.next ? nextPage : undefined}
        error={error || hint} loading={loading} add={showAdd ? add : undefined}/>
      {(error || hint) && <small>{error || hint}</small>}
    </fieldset>;
  }
  return <fieldset className="admin-field" data-master-field={key}>
    <legend>{label}{requiredFor(field,draft) && <span className="admin-required"> *</span>}</legend>
    {source !== 'modules' && <input type="search" aria-label={'Search ' + label} value={query}
      placeholder={'Search ' + label.toLowerCase()} onChange={event=>setQuery(event.target.value)} disabled={!canSearch}/>}
    <div className="admin-checkboxes">{options.map(row=><label key={row.id}>
      <input type="checkbox" checked={value?.includes(row.id) ?? false} onChange={event=>
        change(event.target.checked ? [...(value || []),row.id] : value.filter(id=>id!==row.id))}/> {row.name}
    </label>)}</div>
    {page.next && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={nextPage}>More options</button>}
    {showAdd && !options.length && <button type="button" className="admin-primary" onClick={add}><Plus size={15}/> Add</button>}
    {(error || hint) && <small>{error || hint}</small>}
  </fieldset>;
}

function CodeTypeField({label,value,change}) {
  const [types,setTypes] = useState([]);
  const [error,setError] = useState('');
  const [open,setOpen] = useState(false);
  const [filter,setFilter] = useState('');
  const [active,setActive] = useState(-1);
  const [loading,setLoading] = useState(false);
  const input = useRef(null);
  const id = useId();
  useEffect(()=>{
    if (!open) return;
    let current = true;
    setLoading(true);
    setActive(-1);
    const timer = setTimeout(()=>listCodeTypes(filter).then(items=>{
      if (current) {setTypes(items);setError('');setLoading(false);}
    }).catch(problem=>{
      if (current) {setTypes([]);setError(problem.message);setLoading(false);}
    }),filter ? 150 : 0);
    return ()=>{current=false;clearTimeout(timer);};
  },[filter,open]);
  function select(type) {
    change(type);
    input.current.focus();
    setOpen(false);
  }
  function onKeyDown(event) {
    if (event.key === 'Escape' && open) {
      event.preventDefault();
      setOpen(false);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      if (!open) {setFilter('');setOpen(true);}
      else if (!loading && types.length) {
        setActive(index=>event.key === 'ArrowDown' ? (index + 1) % types.length :
          index <= 0 ? types.length - 1 : index - 1);
      }
    } else if (event.key === 'Enter' && open && active >= 0 && !loading) {
      event.preventDefault();
      select(types[active]);
    }
  }
  return <div className="admin-field" onBlur={event=>{
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <label htmlFor={id}>{label}<span className="admin-required"> *</span></label>
    <div className="code-type-combo">
      <input ref={input} id={id} name="codeType" role="combobox" aria-autocomplete="list"
        aria-controls={id + '-list'} aria-expanded={open}
        aria-activedescendant={open && !loading && active >= 0 ? id + '-option-' + active : undefined}
        autoComplete="off" value={value} required maxLength={160} placeholder="Choose or enter a code type"
        onKeyDown={onKeyDown} onChange={event=>{
          change(event.target.value);
          setFilter(event.target.value);
          setOpen(true);
        }}/>
      <button type="button" className="code-type-toggle" aria-label="Show saved code types"
        aria-expanded={open} aria-controls={id + '-list'} onClick={()=>{
          input.current.focus();
          setFilter('');
          setOpen(!open);
        }}><ChevronDown size={16}/></button>
      {open && <div className="code-type-popup">
        <ul id={id + '-list'} role="listbox" aria-label="Saved code types">
          {!loading && !error && types.map((type,index)=><li key={type} id={id + '-option-' + index}
            role="option" aria-selected={index === active} onMouseDown={event=>event.preventDefault()}
            onClick={()=>select(type)}>{type}</li>)}
        </ul>
        {(loading || error || !types.length) && <p role="status">{loading ? 'Loading code types…' :
          error ? 'Existing types could not be loaded.' : 'No matching types. You can enter a new one.'}</p>}
      </div>}
    </div>
  </div>;
}

function MasterField({field,draft,original,change,error,add,revision}) {
  const {key,label,type='text',choices,multiple,hint} = field;
  const errorId = useId();
  const value = draft[key];
  const required = requiredFor(field,draft);
  const props = {name:key,required,value:value ?? '',onChange:event=>change(event.target.value)};
  if (key === 'codeType') return <CodeTypeField label={label} value={value ?? ''} change={change}/>;
  if (field.source) return <RecordOptions field={field} value={value} draft={draft} original={original} change={change} add={add} revision={revision}/>;
  if (type === 'bankGrid') return <BankDetailsGrid field={field} accounts={value} onChange={change}/>;
  if (field.readOnly) {
    const display = key === 'gstStateCode' ? draft.gstNumber?.slice(0,2) : field.derivedFrom ? draft[field.derivedFrom] : value;
    return <label className="admin-field">{label}<input readOnly value={type === 'timestamp' && display ? new Date(display).toLocaleString() : display || ''} placeholder={['roleId','branchNumber'].includes(key) ? 'Assigned on save' : undefined}/></label>;
  }
  if (type === 'photo') {
    const formats = (field.imageTypes || ['jpeg','png','webp']).map(format=>'image/' + format);
    return <div className="admin-field"><label>{label}<input type="file" name={key} accept={formats.join(',')}/></label>
      <small>{formats.map(format=>format.replace('image/','').toUpperCase()).join(', ')}, up to 2 MB.</small>
      {value && <div className="admin-photo"><img src={value} alt={label} width="72" height="72"/>
        <button type="button" className="btn btn-outline-secondary btn-sm" onClick={()=>change('')}>Remove image</button></div>}
    </div>;
  }
  if (multiple || type === 'moduleAccess') {
    const options = type === 'moduleAccess' ? modules.filter(module=>module.group !== 'Access control').map(module=>[module.id,module.label]) :
      choices.map(choice=>[choice,choice]);
    const selected = type === 'moduleAccess' ? (value || '').split(',').filter(Boolean) : value || [];
    return <fieldset className="admin-field"><legend>{label}{required && <span className="admin-required"> *</span>}</legend>
      <div className="admin-checkboxes">{options.map(([id,text])=><label key={id}>
        <input type="checkbox" checked={selected.includes(id)} onChange={event=>{
          const updated = event.target.checked ? [...selected,id] : selected.filter(item=>item!==id);
          change(type === 'moduleAccess' ? updated.join(',') : updated);
        }}/> {text}</label>)}</div></fieldset>;
  }
  if (choices) return <div className="admin-field">
    <span>{label}{required && <span className="admin-required"> *</span>}</span>
    <MasterSelect label={label} value={value} selectedLabel={value || ''} required={required} change={change}
      options={choices.map(choice=>({value:choice,label:choice}))}/>
    {hint && <small>{hint}</small>}
  </div>;
  return <label className={type === 'textarea' ? 'admin-field admin-wide' : 'admin-field'}>
    <span>{label}{required && <span className="admin-required"> *</span>}</span>
    {type === 'textarea' ? <textarea {...props} rows={3}/> :
        <input {...props} type={type === 'decimal' ? 'number' : type} pattern={field.pattern?.replace('_-', '_\\-')}
          min={field.min} max={field.max} maxLength={key === 'code' ? 80 : undefined} step={type === 'decimal' ? 'any' : undefined}
          aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
          list={key === 'route' ? 'master-routes' : undefined}/>}
    {key === 'route' && <datalist id="master-routes">{Object.keys(routes).map(route=><option value={route} key={route}/>)}</datalist>}
    {hint && <small>{hint}</small>}
    {error && <small id={errorId} className="admin-error" role="alert">{error}</small>}
  </label>;
}

function RoleGrid({draft,setDraft}) {
  const [menus,setMenus] = useState({items:[],next:null});
  const [error,setError] = useState('');
  useEffect(()=>{
    let current = true;
    list('menus').then(data=>{if(current) setMenus(data);})
      .catch(problem=>{if(current) setError(problem.message);});
    return ()=>{current=false;};
  },[]);
  return <><RolePermissions records={{modules:adminModules,menus:menus.items.map(row=>masterValues('menus',row))}} draft={draft}
    onToggle={(key,id,checked)=>setDraft(old=>({...old,[key]:checked ? [...old[key],id] : old[key].filter(value=>value!==id)}))}
    onBulkChange={(keys,ids)=>setDraft(old=>({...old,...Object.fromEntries(keys.map(key=>
      [key,[...new Set([...old[key].filter(id=>!menus.items.some(row=>row.id===id)),...ids])]]))}))}/>
    {menus.next && <button type="button" className="btn btn-sm btn-outline-secondary" onClick={async()=>{
      try {const data = await list('menus','','',menus.next);setMenus({items:[...menus.items,...data.items],next:data.next});}
      catch (problem) {setError(problem.message);}
    }}>Load more menus</button>}
    {error && <p role="alert" className="admin-error">{error}</p>}</>;
}

async function fileValue(file,field) {
  const formats = (field.imageTypes || ['jpeg','png','webp']).map(format=>'image/' + format);
  if (!formats.includes(file.type)) throw new Error(field.label + ' must use ' + formats.join(', ') + '.');
  if (file.size > 2097152) throw new Error(field.label + ' must be at most 2 MB.');
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = ()=>resolve(reader.result);
    reader.onerror = ()=>reject(new Error(field.label + ' could not be read.'));
    reader.readAsDataURL(file);
  });
}

export default function MasterEditor({module,caption,row,save,close,allowed,defaults,onRelatedSave,closeLabel='Cancel'}) {
  const schema = masters[module];
  const original = row?.id ? masterValues(module,row) : null;
  const [draft,setDraft] = useState(()=>({...initialMaster(module,row?.id ? row : null),...defaults}));
  const [linked,setLinked] = useState(null);
  const [revision,refresh] = useState(0);
  const formRef = useRef(null);
  const linkedHeading = useRef(null);
  const returnField = useRef(null);
  const linkedId = useId();
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [duplicatePair,setDuplicatePair] = useState(null);
  const {cityId,stateId,countryId} = draft;
  useEffect(()=>{
    if (module !== 'users' || !cityId || !stateId || countryId) return;
    let current = true;
    getRecord('states',stateId).then(state=>{
      if (current && state) {
        const country = masterValues('states',state).countryId;
        setDraft(previous=>previous.cityId === cityId && !previous.countryId ?
          {...previous,countryId:country} : previous);
      }
    }).catch(()=>{});
    return ()=>{current=false;};
  },[module,cityId,stateId,countryId]);
  const codeType = module === 'codes' ? draft.codeType.trim() : '';
  const code = module === 'codes' ? draft.code.trim() : '';
  const codePair = JSON.stringify([codeType,code]);
  const recordId = row?.id;
  const duplicate = duplicatePair === codePair;
  useEffect(()=>{
    if (!codeType || !code || codeType.length > 160 || code.length > 80) return;
    let current = true;
    const timer = setTimeout(()=>{
      isDuplicateCode(codeType,code,recordId).then(exists=>{
        if (current) setDuplicatePair(exists ? codePair : null);
      }).catch(()=>{});
    },180);
    return ()=>{current=false;clearTimeout(timer);};
  },[codeType,code,recordId,codePair]);
  useEffect(()=>{
    if (linked) {
      linkedHeading.current?.focus();
    } else if (returnField.current) {
      formRef.current?.querySelector('[data-master-field="' + returnField.current + '"] input')?.focus();
      returnField.current = null;
    }
  },[linked]);
  const pickLocation = useCallback((point,placeId)=>setDraft(previous=>({...previous,
    latitude:String(point.lat),longitude:String(point.lng),googlePlaceId:placeId})),[]);
  function change(field,value,selected) {
    if (module === 'codes' && ['code','codeType'].includes(field.key)) {
      setError('');
      if (value.trim() !== (field.key === 'code' ? code : codeType)) setDuplicatePair(null);
    }
    setDraft(previous=>{
      const updated = {...previous,[field.key]:field.uppercase ? value.toUpperCase() : value};
      if (module === 'sites' && ['latitude','longitude'].includes(field.key)) updated.googlePlaceId = '';
      if (field.copyFromSource) {
        for (const key of field.copyFromSource) updated[key] = selected?.[key] ?? '';
      } else {
        const changed = new Set([field.key]);
        if (module === 'sites' && field.key === 'companyId' && selected) {
          if (!previous.cityId && !previous.countryId && selected.countryId) {
            updated.countryId = selected.countryId;
            changed.add('countryId');
          }
          if (!previous.panNumber && selected.panNumber) updated.panNumber = selected.panNumber;
        }
        for (const dependent of schema.fields) {
          if (changed.has(dependent.match)) {
            updated[dependent.key] = '';
            changed.add(dependent.key);
          }
        }
      }
      return updated;
    });
  }
  function openLinked(field) {
    const sourceFields = new Set(masters[field.source].fields.map(item=>item.key));
    const context = Object.fromEntries(['countryId','stateId',field.match].filter(key=>
      key && sourceFields.has(key) && draft[key]).map(key=>[key,draft[key]]));
    returnField.current = field.key;
    setLinked({field,defaults:{...context,...field.sourceFilter}});
  }
  function relatedSaved() {
    refresh(value=>value+1);
    onRelatedSave?.();
  }
  async function saveLinked(input) {
    const {field} = linked;
    const details = input.details;
    if (Object.entries(field.sourceFilter || {}).some(([key,expected])=>
      String(details[key] ?? '').toLowerCase() !== expected.toLowerCase())) {
      throw new Error('Use the required type for ' + field.label.toLowerCase() + '.');
    }
    if ((field.match && !field.copyFromSource && details[field.match] !== draft[field.match]) ||
        (requiresActive(field) && input.status !== 'active')) {
      throw new Error('Save an eligible record for ' + field.label.toLowerCase() + '.');
    }
    if (field.key === 'currency' && !/^[a-z]{3}$/i.test(input.code)) {
      throw new Error('Currency code must contain three letters.');
    }
    const created = await put(field.source,input);
    const option = field.valueField === 'code' ? created.code.toUpperCase() : created.id;
    change(field,field.multiple ? [...new Set([...(draft[field.key] || []),option])] : option,
      masterValues(field.source,created));
    relatedSaved();
    setLinked(null);
  }
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const values = {...draft};
      for (const field of schema.fields) {
        const value = values[field.key];
        const file = field.type === 'photo' && form.get(field.key);
        if (file?.size) values[field.key] = await fileValue(file,field);
        if (!field.readOnly && !field.derivedFrom && requiredFor(field,values) &&
            (field.multiple ? !value?.length : !String(value ?? '').trim())) {
          throw new Error(field.label + ' is required.');
        }
      }
      if (module === 'codes' && await isDuplicateCode(codeType,code,recordId).catch(()=>false)) {
        throw new Error(duplicateCodeMessage);
      }
      await save(packageMaster(module,values,row));
    } catch (problem) {
      if (module === 'codes' && problem.message === duplicateCodeMessage) setDuplicatePair(codePair);
      setError(problem.message);
    }
    finally {setBusy(false);}
  }
  const sections = schema.sections || [{fields:schema.fields.map(field=>field.key)}];
  return <><form ref={formRef} hidden={!!linked} className="admin-editor" onSubmit={submit}>
    <h2>{original ? 'Edit' : 'Add'} Operation : {caption}</h2>
    <fieldset disabled={busy}>
      {sections.map(section=><section className="admin-form-section" key={section.title || module}>
        {section.title && <h3>{section.title}</h3>}
        <div className="admin-fields">{section.fields.map(key=>{
          const field = schema.fields.find(item=>item.key===key);
          return <MasterField key={key} field={field} draft={draft} original={original}
            revision={revision} add={masters[field.source] && allowed?.includes(field.source) ? ()=>openLinked(field) : undefined}
            error={key === 'code' && duplicate ? duplicateCodeMessage : undefined}
            change={(value,selected)=>change(field,value,selected)}/>;
        })}</div>
        {module === 'sites' && section.title === 'Location' && <BranchMap
          address={[draft.addressLine1,draft.addressLine2,draft.postalCode].filter(Boolean).join(', ')}
          latitude={draft.latitude} longitude={draft.longitude} onPick={pickLocation}/>}
      </section>)}
      {module === 'roles' && <RoleGrid draft={draft} setDraft={setDraft}/>}
    </fieldset>
    {error && <p role="alert" className="admin-error">{error}</p>}
    <div className="admin-actions">
      <button type="button" className="btn btn-outline-secondary btn-sm" onClick={close} disabled={busy}>{closeLabel}</button>
      <button type="submit" className="admin-primary" disabled={busy}>{busy ? 'Saving…' : 'Save record'}</button>
    </div>
  </form>
  {!linked && !demo && module === 'users' && original?.auth_id && <LoginPasswordForm user={original}/>}
  {linked && <section aria-labelledby={linkedId}>
    <h2 className="linked-master-heading" ref={linkedHeading} id={linkedId} tabIndex={-1}>{masters[linked.field.source].title}</h2>
    <MasterEditor key={linked.field.key} module={linked.field.source} caption={masters[linked.field.source].title}
      save={saveLinked} close={()=>setLinked(null)} closeLabel={'Back to ' + caption} allowed={allowed}
      defaults={linked.defaults} onRelatedSave={relatedSaved}/>
  </section>}
  </>;
}

function LoginPasswordForm({user}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [saved,setSaved] = useState(false);

  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget;
    setError('');
    setSaved(false);
    setBusy(true);
    try {
      await setLoginPassword(user.id,new FormData(form).get('password'));
      form.reset();
      setSaved(true);
    } catch (problem) {
      setError(problem.message);
    } finally {
      setBusy(false);
    }
  }

  return <form className="admin-editor" onSubmit={submit}>
    <h3>Login password</h3>
    <p>Set the password for {user.email}.</p>
    <label className="admin-field">New password
      <input name="password" type="password" autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy}/>
    </label>
    {error && <p role="alert" className="admin-error">{error}</p>}
    {saved && <p role="status">Login password updated.</p>}
    <div className="admin-actions">
      <button type="submit" className="admin-primary" disabled={busy}>{busy ? 'Updating…' : 'Set login password'}</button>
    </div>
  </form>;
}
