import React, {useEffect,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {Building2,CalendarDays,ChartPie,ChevronDown,ChevronRight,Files,Globe2,Hash,Layers3,Link2,LocateFixed,Map as MapIcon,MapPin,Menu,PanelsTopLeft,Pencil,Plus,Search,Settings,Shield,SlidersHorizontal,Trash2,Users,Warehouse,X,Zap} from 'lucide-react';
const Icons = {Building2,CalendarDays,ChartPie,ChevronDown,ChevronRight,Files,Globe2,Hash,Layers3,Link2,LocateFixed,Map:MapIcon,MapPin,Menu,PanelsTopLeft,Pencil,Plus,Search,Settings,Shield,SlidersHorizontal,Trash2,Users,Warehouse,X,Zap};
import {AreaChart,Area,CartesianGrid,ResponsiveContainer,XAxis,YAxis,Tooltip,PieChart,Pie,Cell} from 'recharts';
import 'bootstrap/dist/css/bootstrap.min.css';
import './style.css';
import modules from '../modules.json';
import {adminMenu,auth,demo,geographyModules,getRecord,list,moduleById,put,remove,summary} from './data';
import MasterEditor,{MasterSelect} from './MasterEditor';
import {masters,masterValues} from './master-data';

const glyphs = Object.fromEntries(modules.map(m => [m.id,Icons[m.icon]]));
const geographyPage = {id:'geography',label:'City State Country Master',name:'City State Country Master'};
const menuOrder = new Map(adminMenu.map(({target}, index) => [target,index]));
const menuLabels = new Map(adminMenu.map(({target,label}) => [target,label]));
const today = new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'long',year:'numeric',timeZone:'Asia/Kolkata'});
const short = new Intl.DateTimeFormat('en-IN',{day:'numeric',month:'short',timeZone:'UTC'});
const readRoute = () => location.hash.slice(1) || 'overview';
const go = id => { location.hash = id; };
const cap = key => ({auth_id:'Supabase Auth ID',tax_id:'Tax ID',next_number:'Next number'}[key] || key[0].toUpperCase() + key.slice(1));
const cx = (...classes) => classes.filter(Boolean).join(' ');
const fmt = new Intl.NumberFormat('en-IN');
const accessModules = modules.filter(m => m.group !== 'Access control');

function Brand() {
  return <div className="brand"><div className="brand-mark"><Icons.Zap size={21} fill="currentColor"/></div><div>VYNEX<small>SALES FORCE AUTOMATION</small></div></div>;
}
function Status({value}) {
  return <span className={cx('status',value)}><span/>{value === 'active' ? 'Active' : 'Inactive'}</span>;
}
const demoLogin = {email:'admin@example.com',password:'VynexDemo2026!'};
const demoSessionKey = 'vynex-sfa-demo-session';
const demoSession = {user:{id:'demo-admin',email:demoLogin.email}};

function SignIn({onDemoSignIn}) {
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  async function submit(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const email = form.get('email');
    const password = form.get('password');
    if (demo) {
      if (email.trim().toLowerCase() === demoLogin.email && password === demoLogin.password) {
        onDemoSignIn();
      } else {
        setError('Incorrect demo email or password.');
      }
      return;
    }
    setBusy(true);
    setError('');
    try {
      const {error} = await auth.auth.signInWithPassword({email,password});
      if (error) setError(error.message);
    } catch {
      setError('Unable to reach Supabase Auth.');
    } finally {
      setBusy(false);
    }
  }
  return <div className="signin"><form className="panel signin-card" onSubmit={submit}><Brand/><h1>Sign in</h1>
    <label className="form-label">Email<input className="form-control" name="email" type="email" autoComplete="username" required/></label>
    <label className="form-label">Password<input className="form-control" name="password" type="password" autoComplete="current-password" required/></label>
    {error && <div role="alert" className="alert alert-danger">{error}</div>}
    <button className="btn btn-primary" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
    {demo && <button type="button" className="btn btn-outline-secondary" onClick={onDemoSignIn}>Sign in as demo administrator</button>}
  </form></div>;
}

function App() {
  const [session,setSession] = useState(()=>demo
    ? (sessionStorage.getItem(demoSessionKey) ? demoSession : null)
    : undefined);
  const [route,setRoute] = useState(readRoute);
  const [nav,setNav] = useState(false);
  const [profile,setProfile] = useState(false);
  const [search,setSearch] = useState('');
  const [days,setDays] = useState(7);
  const [stats,setStats] = useState(null);
  const [failure,setFailure] = useState('');
  const [version,refresh] = useState(0);
  useEffect(() => {
    if (!auth) return;
    const {data:{subscription}} = auth.auth.onAuthStateChange((_,current) => setSession(current));
    return () => subscription.unsubscribe();
  },[]);
  useEffect(() => {
    const onRoute = () => {setRoute(readRoute());setNav(false);setSearch('');};
    window.addEventListener('hashchange',onRoute);
    return () => window.removeEventListener('hashchange',onRoute);
  },[]);
  useEffect(() => {
    if (!session) return;
    let current = true;
    setFailure('');
    summary(days).then(data => {if (current) setStats({...data, owner:session.user.id});})
      .catch(error => {if (current) setFailure(error.message);});
    return () => {current = false;};
  },[session,days,version]);
  if (session === undefined) return <div className="p-4" role="status">Loading workspace…</div>;
  if (!session) return <SignIn onDemoSignIn={()=>{
    sessionStorage.setItem(demoSessionKey,'1');
    setSession(demoSession);
  }}/>;
  const workspace = stats?.owner === session.user.id ? stats : null;
  const allowed = workspace?.allowed || [];
  const navigation = [...(workspace?.navigation || [])].sort((a,b) =>
    (a.position ?? menuOrder.get(a.target) ?? Infinity) - (b.position ?? menuOrder.get(b.target) ?? Infinity) || a.label.localeCompare(b.label));
  const geography = geographyModules.filter(id => allowed.includes(id));
  const current = route === 'geography' && geography.length ? geographyPage :
    allowed.includes(route) ? moduleById(route) : null;
  const pageLabel = current && (navigation.find(item => item.target === current.id)?.label ||
    menuLabels.get(current.id) || current.name);
  const matches = [...modules.filter(m => allowed.includes(m.id)), ...(geography.length ? [geographyPage] : [])]
    .filter(m => [m.label,m.name,menuLabels.get(m.id),navigation.find(item => item.target === m.id)?.label]
      .join(' ').toLowerCase().includes(search.toLowerCase().trim()));
  const identity = demo ? 'Alex Morgan' : session.user.email;
  const refreshWorkspace = () => refresh(v => v+1);
  return <div className="shell">
    {nav && <button className="nav-shade" aria-label="Close navigation" onClick={() => setNav(false)}/>}
    <aside className={cx('sidebar',nav && 'opened')}>
      <a href="#overview" aria-label="VYNEX workspace overview"><Brand/></a>
      <div className="workspace"><div className="workspace-icon"><Icons.Layers3 size={17}/></div><div><strong>Vynex SFA</strong><small>Admin workspace</small></div></div>
      <nav aria-label="Main navigation">
        {navigation.length > 0 && <details className="admin-menu" open>
          <summary><Icons.Layers3 size={16}/> Admin Module <Icons.ChevronDown size={14}/></summary>
        {navigation.map(item => {
          const Icon = item.target === 'geography' ? Icons.Globe2 : glyphs[item.target] || Icons.PanelsTopLeft;
          const selected = route === item.target;
          return <a href={'#' + item.target} key={item.target} className={cx('nav-item',selected && 'selected')}
            aria-current={selected ? 'page' : undefined}><Icon size={16}/><span>{item.label}</span></a>;
        })}
        </details>}
      </nav>
      <div className="sidebar-footer"><span className={cx('connection-dot',!demo && 'live')}/>{demo ? 'Demo workspace' : 'Supabase workspace'}</div>
    </aside>
    <div className="stage">
      <header className="topbar">
        <button className="icon-btn mobile-menu" aria-label="Open navigation" onClick={() => setNav(!nav)}><Icons.Menu size={21}/></button>
        <div className="breadcrumbs">Workspace <Icons.ChevronRight size={14}/> <strong>{pageLabel || 'Overview'}</strong></div>
        <div className="header-right">
          <form className="global-search" role="search" onSubmit={e => {e.preventDefault();if (matches[0] && search.trim()) {go(matches[0].id);setSearch('');}}}>
            <Icons.Search size={17}/><input aria-label="Find a module" placeholder="Find a module…" value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => {if (e.key === 'Escape') setSearch('');}}/>
            {search.trim() && <div className="dropdown-panel">{matches.length ? matches.map(m => <a key={m.id} href={'#' + m.id} onClick={() => setSearch('')}>{menuLabels.get(m.id) || m.label}</a>) : <span>No matching modules</span>}</div>}
          </form>
          <div className="profile"><button className="profile-btn" onClick={() => setProfile(!profile)} aria-expanded={profile}><span className="avatar">{demo ? 'AM' : identity?.slice(0,2).toUpperCase()}</span><span className="identity">{identity}</span><Icons.ChevronDown size={14}/></button>
            {profile && <div className="dropdown-panel"><span>{demo ? 'Demo administrator' : identity}</span>
              <button onClick={()=>{
                if (!demo) {auth.auth.signOut();return;}
                sessionStorage.removeItem(demoSessionKey);
                setProfile(false);
                setSession(null);
              }}>Sign out</button>
            </div>}
          </div>
        </div>
      </header>
      <main>
        {failure && <div className="alert alert-danger" role="alert">{failure} <button className="btn btn-sm btn-outline-danger ms-2" onClick={() => refresh(v => v+1)}>Retry</button></div>}
        {current?.id === 'geography' ? <Geography title={pageLabel} available={geography} allowed={allowed} onChange={refreshWorkspace}/> :
          current ? <Records key={current.id} module={current} title={pageLabel} allowed={allowed} onChange={refreshWorkspace}/> :
          <Dashboard stats={workspace} days={days} setDays={setDays} />}
      </main>
    </div>
  </div>;
}

function Dashboard({stats,days,setDays}) {
  const counts = stats?.counts || {};
  const allowed = stats?.allowed || [];
  const cards = [
    ['Companies','companies',Icons.Building2,'violet'],
    ['Sites / Locations','sites',Icons.MapPin,'cyan'],
    ['Warehouses','warehouses',Icons.Warehouse,'amber'],
    ['Users','users',Icons.Users,'green'],
  ].filter(([,id]) => !stats || allowed.includes(id));
  const total = Object.values(counts).reduce((sum,count) => sum + count.total,0);
  const active = Object.values(counts).reduce((sum,count) => sum + count.active,0);
  const recent = stats?.recent || [];
  return <>
    <div className="page-head"><div><h1>Workspace overview</h1><p>Manage your sales force master data and access.</p></div><span className="date-chip"><Icons.CalendarDays size={16}/>{today.format(new Date())}</span></div>
    <section className="hero"><div className="hero-art"><div/><div/><div/></div><div className="hero-copy"><div className="hero-eyebrow"><Icons.Layers3 size={16}/> VYNEX ADMIN</div><h2>Your sales operations, in one place.</h2><p>Manage geography, organizations, and administrator access from one workspace.</p></div>
    {allowed.length > 0 && <button className="btn hero-btn" onClick={() => go(allowed.includes('companies') ? 'companies' : allowed[0])}><Icons.SlidersHorizontal size={17}/> Manage records</button>}</section>
    {stats && allowed.length === 0 && <div className="alert alert-info mt-3">Your account has no active module assignments.</div>}
    <section aria-label="Record totals" className="metrics row g-3">
      {cards.map(([name,id,Icon,tone]) => <div className="col-6 col-xl-3" key={id}><button className="panel metric" disabled={!allowed.includes(id)} onClick={() => go(id)}>
        <div className="metric-top"><span>{name}</span><span className={'metric-icon ' + tone}><Icon size={18}/></span></div>
        <strong>{stats ? fmt.format(counts[id]?.total || 0) : '—'}</strong><small>{stats ? fmt.format(counts[id]?.active || 0) : '—'} active records</small>
      </button></div>)}
    </section>
    <div className="row g-3 dashboard-row">
      <section className="col-lg-8"><div className="panel chart-panel"><div className="panel-head"><div><h2>Record activity</h2><p>Records by their most recent update</p></div>
        <div className="range" aria-label="Activity period">{[7,30,90].map(d => <button key={d} className={cx(days === d && 'on')} aria-pressed={days === d} onClick={() => setDays(d)}>{d}D</button>)}</div>
      </div><div className="line-chart"><ResponsiveContainer width="100%" height="100%">
        <AreaChart data={stats?.activity || []} margin={{left:-22,right:12,top:12,bottom:0}}>
          <defs><linearGradient id="activity" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="#6657ee" stopOpacity={.24}/><stop offset="100%" stopColor="#6657ee" stopOpacity={.02}/></linearGradient></defs>
          <CartesianGrid vertical={false} stroke="#eceef5" strokeDasharray="4 4"/>
          <XAxis dataKey="date" tickFormatter={date => short.format(new Date(date))} axisLine={false} tickLine={false} tickMargin={10} tick={{fontSize:12,fill:'#66738a'}}/>
          <YAxis axisLine={false} tickLine={false} allowDecimals={false} tick={{fontSize:12,fill:'#66738a'}}/>
          <Tooltip labelFormatter={date => short.format(new Date(date))} formatter={value => [value,'Records']}/>
          <Area dataKey="count" type="monotone" stroke="#6657ee" fill="url(#activity)" strokeWidth={3} dot={{r:3,fill:'#6657ee',stroke:'#fff',strokeWidth:1.5}}/>
        </AreaChart>
      </ResponsiveContainer></div></div></section>
      <section className="col-lg-4"><div className="panel chart-panel"><div className="panel-head"><div><h2>Record status</h2><p>Across your accessible modules</p></div><div className="metric-icon violet"><Icons.ChartPie size={18}/></div></div>
        <div className="donut"><ResponsiveContainer width="100%" height="100%"><PieChart><Pie dataKey="value" data={total ? [{value:active},{value:total-active}] : [{value:1}]} innerRadius="70%" outerRadius="90%" startAngle={90} endAngle={-270} stroke="none">{(total ? ['#6657ee','#dcd8fc'] : ['#e9e7f4']).map(color => <Cell key={color} fill={color}/>)}</Pie></PieChart></ResponsiveContainer><div className="donut-value"><strong>{fmt.format(total)}</strong><small>Total records</small></div></div>
        <div className="legend"><span><i/> Active <b>{fmt.format(active)}</b></span><span><i/> Inactive <b>{fmt.format(total-active)}</b></span></div>
      </div></section>
    </div>
    <section className="panel recent"><div className="panel-head"><div><h2>Recently updated</h2><p>Latest changes to master records</p></div></div>
      <div className="table-responsive"><table className="table align-middle"><thead><tr><th>Record</th><th>Module</th><th>Status</th><th>Updated</th></tr></thead>
      <tbody>{recent.map(r => <tr key={r.id}><td><a href={'#' + r.module} className="record-name">{r.name}</a><small className="record-code">{r.code}</small></td><td>{moduleById(r.module)?.label}</td><td><Status value={r.status}/></td><td>{today.format(new Date(r.updated_at))}</td></tr>)}
      {!recent.length && <tr><td colSpan="4" className="empty">{stats ? 'No records yet.' : 'Loading records…'}</td></tr>}</tbody></table></div>
    </section>
  </>;
}

function Geography({title,available,allowed,onChange}) {
  const [tab,setTab] = useState(available[0]);
  const selected = available.includes(tab) ? tab : available[0];
  return <Records key={selected} module={moduleById(selected)} title={title} allowed={allowed} onChange={onChange}>
    <div className="geography-tabs" role="group" aria-label="Geography records">
      {available.map(id => <button type="button" key={id} className={cx('btn',selected === id ? 'btn-primary' : 'btn-outline-secondary')}
        aria-pressed={selected === id} onClick={() => setTab(id)}>{moduleById(id).label}</button>)}
    </div>
  </Records>;
}

function Records({module,title,allowed,onChange,children}) {
  const master = masters[module.id];
  const caption = children && master ? master.title : title;
  const columns = master?.columns.map(key=>master.fields.find(field=>field.key===key));
  const [query,setQuery] = useState('');
  const [status,setStatus] = useState('');
  const [pages,setPages] = useState(['']);
  const [result,setResult] = useState(null);
  const [error,setError] = useState('');
  const [revision,reload] = useState(0);
  const [editor,setEditor] = useState(null);
  const [deleting,setDeleting] = useState(null);
  const [busy,setBusy] = useState(false);
  const cursor = pages.at(-1);
  useEffect(() => {
    let current = true;
    setResult(null);
    setError('');
    const timer = setTimeout(() => list(module.id,query,status,cursor)
      .then(data => {if (current) setResult(data);})
      .catch(err => {if (current) setError(err.message);}),query ? 200 : 0);
    return () => {current = false;clearTimeout(timer);};
  },[module,query,status,cursor,revision]);
  function updated() {
    reload(v => v+1);
    onChange();
  }
  async function edit(row) {
    if (!master) {setEditor(row);return;}
    setError('');
    try {
      const record = await getRecord(module.id,row.id);
      if (!record) throw new Error('Record no longer exists.');
      setDeleting(null);
      setEditor(record);
    } catch (problem) {setError(problem.message);}
  }
  async function saveMaster(input) {
    await put(module.id,input,editor?.id);
    setEditor(null);
    updated();
  }
  async function confirmDelete() {
    setBusy(true);
    try {
      await remove(module.id,deleting.id);
      setDeleting(null);
      if (result.items.length === 1 && pages.length > 1) setPages(pages.slice(0,-1));
      updated();
    } catch (err) {
      setDeleting(null);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <><div className="page-head"><div><h1>{title}</h1><p>Admin Module · {children ? module.name : module.group}</p></div>
    {!master && <button className="btn btn-primary add-btn" onClick={() => setEditor({code:'',name:'',status:'active',details:{}})}><Icons.Plus size={18}/> Add record</button>}
  </div>{children}<section className={master ? 'admin-panel master-page' : 'panel'}>
    <div className={master ? 'admin-toolbar' : 'record-toolbar'}><div className="record-search"><Icons.Search size={17}/><input className="form-control" aria-label="Search records" placeholder="Search records" maxLength={160} value={query} onChange={e => {setQuery(e.target.value);setPages(['']);}}/></div>
      <select className="form-select" aria-label="Filter by status" value={status} onChange={e => {setStatus(e.target.value);setPages(['']);}}><option value="">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select>
      {master && <button className="admin-primary" onClick={()=>{setDeleting(null);setEditor({});}}><Icons.Plus size={17}/> Add record</button>}
    </div>
    {master && editor && <MasterEditor key={editor.id || 'new'} module={module.id} caption={caption} row={editor}
      allowed={allowed} save={saveMaster} close={()=>setEditor(null)} onRelatedSave={updated}/>}
    {master && deleting && <div className="admin-editor"><h2>Delete Operation : {caption}</h2><p>Delete <strong>{deleting.name}</strong>?</p>
      <div className="admin-actions"><button className="btn btn-sm btn-outline-secondary" disabled={busy} onClick={()=>setDeleting(null)}>Cancel</button>
        <button className="admin-danger" disabled={busy} onClick={confirmDelete}>Delete record</button></div></div>}
    {error && <div className="alert alert-danger mx-3" role="alert">{error}</div>}
    <div className="table-responsive"><table className={master ? 'admin-table' : 'table align-middle'}><thead><tr>
      {columns ? columns.map(field=><th scope="col" key={field.key}>{field.label}</th>) : <><th>Name</th><th>Code</th><th>Status</th><th>Updated</th></>}
      <th scope="col" className="text-end">Actions</th></tr></thead>
      <tbody>{result?.items.map(row => {
        const values = master && masterValues(module.id,row);
        return <tr key={row.id}>{columns ? columns.map(field=>{
          const value = values[field.key];
          const display = field.source === 'modules' ? 'Admin Module' : field.multiple ?
            (value || []).map(item=>field.source ? row.labels?.[item] || item : item).join(', ') :
            (field.source && row.labels?.[value]) || value;
          return <td key={field.key}>{field.key === 'status' ? <Status value={row.status}/> : display || '—'}</td>;
        }) : <><td className="record-name">{row.name}</td><td>{row.code}</td><td><Status value={row.status}/></td><td>{today.format(new Date(row.updated_at))}</td></>}
        <td><div className="row-actions"><button className="icon-btn" aria-label={'Edit ' + row.name} onClick={() => edit(row)}><Icons.Pencil size={16}/></button><button className="icon-btn danger" aria-label={'Delete ' + row.name} onClick={() => {setEditor(null);setDeleting(row);}}><Icons.Trash2 size={16}/></button></div></td></tr>;
      })}
        {!result?.items.length && <tr><td className={master ? 'admin-empty' : 'empty'} colSpan={columns ? columns.length + 1 : 5}>{error ? 'Records unavailable.' : result ? 'No matching records.' : 'Loading records…'}</td></tr>}</tbody></table></div>
    <div className="pagination-bar"><span>Page {pages.length}{result ? ' · ' + result.items.length + ' records' : ''}</span><div><button className="btn btn-sm btn-outline-secondary" disabled={pages.length === 1} onClick={() => setPages(pages.slice(0,-1))}>Previous</button>
      <button className="btn btn-sm btn-outline-secondary" disabled={!result?.next} onClick={() => setPages([...pages,result.next])}>Next</button></div></div>
    </section>
    {!master && editor && <Editor module={module} caption={caption} row={editor} allowed={allowed} close={() => setEditor(null)} done={() => {setEditor(null);updated();}}/>}
    {!master && deleting && <Dialog title={'Delete Operation : ' + caption} close={() => setDeleting(null)} busy={busy}><p>Delete <strong>{deleting.name}</strong>?</p><div className="modal-actions"><button className="btn btn-outline-secondary" disabled={busy} onClick={() => setDeleting(null)}>Cancel</button><button className="btn btn-danger" disabled={busy} onClick={confirmDelete}>Delete</button></div></Dialog>}
  </>;
}

function Dialog({title,close,busy,children}) {
  const ref = React.useRef(null);
  const onClose = React.useRef(close);
  onClose.current = close;
  useEffect(() => {const dialog = ref.current;dialog.showModal();return () => dialog.close();},[]);
  return <dialog ref={ref} className="app-dialog" aria-labelledby="dialog-title" onCancel={e => {e.preventDefault();if (!busy) onClose.current();}}>
    <div className="panel-head"><h2 id="dialog-title">{title}</h2><button className="icon-btn" disabled={busy} aria-label="Close dialog" onClick={close}><Icons.X size={20}/></button></div>
    <div className="dialog-body">{children}</div>
  </dialog>;
}

function Lookup({target,value,onChange,allowed}) {
  const [query,setQuery] = useState('');
  const [matches,setMatches] = useState([]);
  const [selected,setSelected] = useState(null);
  const [failure,setFailure] = useState('');
  useEffect(() => {
    if (!allowed.includes(target)) return;
    let current = true;
    const timer = setTimeout(() => list(target,query).then(data => {if (current) {setMatches(data.items);setFailure('');}})
      .catch(err => {if (current) setFailure(err.message);}),180);
    return () => {current = false;clearTimeout(timer);};
  },[target,query,allowed]);
  useEffect(() => {
    if (!value || !allowed.includes(target)) return;
    let current = true;
    getRecord(target,value).then(row => {if (current) setSelected(row);}).catch(() => {});
    return () => {current = false;};
  },[target,value,allowed]);
  if (!allowed.includes(target)) return <div className="form-text">Selected ID {value || '—'}. Access to {moduleById(target).name} is required to choose a record.</div>;
  const options = selected?.id === value && !matches.some(row => row.id === selected.id) ? [selected,...matches] : matches;
  return <><input className="form-control mb-2" aria-label={'Search ' + moduleById(target).name} placeholder={'Search ' + moduleById(target).name.toLowerCase()} value={query} maxLength={160} onChange={e => setQuery(e.target.value)}/>
    <select className="form-select" required value={value || ''} onChange={e => {const id = Number(e.target.value);setSelected(options.find(row => row.id === id));onChange(id);}} aria-label={moduleById(target).name}>
      <option value="">Select a record</option>{options.map(row => <option key={row.id} value={row.id}>{row.name} ({row.code})</option>)}
    </select>{failure && <div className="form-text text-danger">{failure}</div>}</>;
}

function Editor({module,caption,row,allowed,close,done}) {
  const [data,setData] = useState(row);
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const detail = (key,value) => setData(old => ({...old,details:{...old.details,[key]:value}}));
  async function submit(event) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const details = Object.fromEntries(Object.entries(module.fields).map(([key]) => [key,typeof data.details[key] === 'string' ? data.details[key].trim() : data.details[key]]));
      if (!data.code.trim() || !data.name.trim() || Object.values(details).some(value => value === undefined || value === '' || value === 0)) throw new Error('Complete all record fields.');
      await put(module.id,{code:data.code.trim(),name:data.name.trim(),status:data.status,details},row.id);
      done();
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return <Dialog title={(row.id ? 'Edit' : 'Add') + ' Operation : ' + caption} close={close} busy={busy}><form onSubmit={submit}>
    <fieldset disabled={busy}>
      <div className="row g-3">
        <div className="col-sm-5"><label className="field">Code<input className="form-control" required maxLength={80} value={data.code} onChange={e => setData({...data,code:e.target.value})}/></label></div>
        <div className="col-sm-7"><label className="field">Name<input className="form-control" required maxLength={160} value={data.name} onChange={e => setData({...data,name:e.target.value})}/></label></div>
        <div className="col-12"><div className="field"><span>Status</span><MasterSelect label="Status"
          value={data.status} selectedLabel={data.status === 'active' ? 'Active' : 'Inactive'} required
          change={status=>setData({...data,status})} options={[{value:'active',label:'Active'},{value:'inactive',label:'Inactive'}]}/></div></div>
        {Object.entries(module.fields).map(([key,kind]) => {
          const value = data.details[key];
          return <div className="col-12" key={key}>{moduleById(kind) ?
            <div><span className="field-label">{cap(key)}</span><Lookup target={kind} value={value} allowed={allowed} onChange={v => detail(key,v)}/></div> :
            kind === 'modules' ? <fieldset><legend className="field-label">{cap(key)}</legend><div className="module-checks">{accessModules.map(m => {
              const selected = value ? value.split(',') : [];
              return <label key={m.id}><input type="checkbox" checked={selected.includes(m.id)} onChange={e => detail(key,(e.target.checked ? [...selected,m.id] : selected.filter(id => id !== m.id)).join(','))}/>{m.label}</label>;
            })}</div></fieldset> :
            <label className="field">{cap(key)}{kind === 'module' ?
              <select className="form-select" required value={value ?? ''} onChange={e => detail(key,e.target.value)}><option value="">Select a module</option>{[...modules,geographyPage].map(m => <option key={m.id} value={m.id}>{menuLabels.get(m.id) || m.label}</option>)}</select> :
              <input className="form-control" required value={value ?? ''} type={['email','number'].includes(kind) ? kind : 'text'} pattern={kind === 'uuid' ? '[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}' : undefined} min={kind === 'number' ? 1 : undefined} max={kind === 'number' ? Number.MAX_SAFE_INTEGER : undefined} maxLength={500} onChange={e => detail(key,kind === 'number' && e.target.value ? Number(e.target.value) : e.target.value)}/>}</label>}</div>;
        })}
      </div>
    </fieldset>
    {error && <div className="alert alert-danger mt-3" role="alert">{error}</div>}
    <div className="modal-actions"><button type="button" className="btn btn-outline-secondary" onClick={close} disabled={busy}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy ? 'Saving…' : 'Save record'}</button></div>
  </form></Dialog>;
}

createRoot(document.getElementById('root')).render(<App/>);





