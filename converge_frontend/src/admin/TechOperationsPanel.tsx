import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Activity, BarChart3, Calendar, CheckCircle2, ClipboardList, Clock, Folder, LayoutDashboard, MapPin, Package, Plus, RefreshCw, Search, Users, Wrench, X } from 'lucide-react';
import { apiFetch, apiJson } from '../shared/api';
import { useNotifications } from '../shared/NotificationsContext';

type Milestone = { title: string; due: string; done: boolean };
type Details = { description: string; location: string; assignee: string; supervisor: string; priority: string; start: string; due: string; progress: number; completionReport: string; materials: string; salesReference: string; purchaseReference: string; approvalReference: string; dependency: string; milestones: Milestone[] };
type Item = { id: string; title: string; status: string; projectId: string | null; details: string; version: number; createdAt: string };
type Activity = { id: number; itemId: string; kind: string; actor: string; action: string; createdAt: string };
type Attachment = { id: string; filename: string; size: number; createdAt: string };
type View = 'overview' | 'projects' | 'orders' | 'personnel' | 'calendar' | 'timeline' | 'sites' | 'materials' | 'reports' | 'activity';
type Edit = { item: Item; title: string; status: string; details: Details };
const endpoint = '/api/admin/tech-operations';
const states = ['Open', 'Assigned', 'Scheduled', 'In progress', 'For verification', 'Completed'];
const priorities = ['Low', 'Normal', 'High', 'Critical'];
const sections: { id: View; label: string }[] = [
  { id: 'overview', label: 'Overview' }, { id: 'projects', label: 'Projects' }, { id: 'orders', label: 'Work orders' },
  { id: 'personnel', label: 'Personnel' }, { id: 'calendar', label: 'Calendar' }, { id: 'timeline', label: 'Timeline / Gantt' },
  { id: 'sites', label: 'Site locations' }, { id: 'materials', label: 'Materials & ERP' }, { id: 'reports', label: 'Reports' }, { id: 'activity', label: 'Activity log' }
];
const sectionIcons = { overview: LayoutDashboard, projects: Folder, orders: ClipboardList, personnel: Users, calendar: Calendar, timeline: Clock, sites: MapPin, materials: Package, reports: BarChart3, activity: Activity };
const blank = (): Details => ({ description: '', location: '', assignee: '', supervisor: '', priority: 'Normal', start: '', due: '', progress: 0, completionReport: '', materials: '', salesReference: '', purchaseReference: '', approvalReference: '', dependency: '', milestones: [] });
function details(item: Item): Details {
  try { const d = JSON.parse(item.details || '{}'); return { ...blank(), ...d, milestones: Array.isArray(d.milestones) ? d.milestones : [] }; }
  catch { return blank(); }
}
const kind = (item: Item) => item.projectId === null ? 'projects' : 'orders';
const itemUrl = (item: Item) => endpoint + '/' + kind(item) + '/' + item.id;
const dateKey = (date: Date) => [date.getFullYear(), String(date.getMonth()+1).padStart(2,'0'), String(date.getDate()).padStart(2,'0')].join('-');
const today = () => dateKey(new Date());
const overdue = (item: Item) => Boolean(details(item).due && details(item).due < today() && item.status !== 'Completed');
const field = 'w-full min-w-0 border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm text-zinc-50 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:opacity-60';
const btn = 'inline-flex items-center justify-center gap-2 border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50';
const primary = 'inline-flex items-center justify-center gap-2 bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:opacity-50';
const panel = 'border border-zinc-700 bg-zinc-900 p-5 shadow-sm sm:p-6';
function badge(status: string) {
  return 'inline-flex border px-2 py-1 text-xs font-semibold ' + (status === 'Completed' ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : status === 'For verification' ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-blue-200 bg-blue-50 text-blue-800');
}
function Progress({ value }: { value: number }) {
  return <div className="flex min-w-[100px] items-center gap-2"><div className="h-2 flex-1 bg-zinc-800"><div className="h-2 bg-blue-600" style={{ width: Math.min(100, Math.max(0, value)) + '%' }} /></div><span className="text-xs tabular-nums">{value}%</span></div>;
}
function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function csvCell(value: unknown) {
  const text = String(value ?? '');
  const safe = /^[\s]*[=+@-]/.test(text) ? "'" + text : text;
  return '"' + safe.replace(/"/g, '""') + '"';
}
function newId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
  const h = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
  return [h.slice(0,8),h.slice(8,12),h.slice(12,16),h.slice(16,20),h.slice(20)].join('-');
}

export default function TechOperationsPanel() {
  const { connectionState } = useNotifications();
  const fileInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [people, setPeople] = useState<string[]>([]);
  const [activity, setActivity] = useState<Activity[]>([]);
  const [view, setView] = useState<View>('overview');
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [board, setBoard] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [readError, setReadError] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [updated, setUpdated] = useState<Date | null>(null);
  const [create, setCreate] = useState<'projects' | 'orders' | null>(null);
  const [title, setTitle] = useState('');
  const [parent, setParent] = useState('');
  const [edit, setEdit] = useState<Edit | null>(null);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [attachmentError, setAttachmentError] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [month, setMonth] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const sequence = useRef(0);
  const lock = useRef(false);
  const draft = useRef<string | null>(null);
  const editor = useRef<HTMLDivElement>(null);

  const refresh = useCallback(async () => {
    const seq = ++sequence.current;
    setRefreshing(true);
    try {
      const [records, staff, log] = await Promise.allSettled([
        apiJson<Item[]>(endpoint), apiJson<string[]>(endpoint + '/personnel'), apiJson<Activity[]>(endpoint + '/activity')
      ]);
      if (seq !== sequence.current) return null;
      const failures: string[] = [];
      const reason = (e: unknown) => e instanceof Error ? e.message : String(e);
      if (records.status === 'fulfilled') {
        setItems(records.value);
        setUpdated(new Date());
        if (records.value.some(i => typeof i.version !== 'number' || typeof i.details !== 'string'))
          failures.push('Records API: older server version');
      } else failures.push('Records API: ' + reason(records.reason));
      if (staff.status === 'fulfilled') setPeople(staff.value);
      else failures.push('Personnel API: ' + reason(staff.reason));
      if (log.status === 'fulfilled') setActivity(log.value);
      else failures.push('Activity API: ' + reason(log.reason));
      setReadError(failures.join(' · '));
      return records.status === 'fulfilled' ? records.value : null;
    } catch (e) {
      if (seq === sequence.current) setReadError(e instanceof Error ? e.message : 'Unable to load operations.');
      return null;
    } finally { if (seq === sequence.current) { setRefreshing(false); setLoading(false); } }
  }, []);
  useEffect(() => {
    void refresh(); const handler = () => { void refresh(); };
    window.addEventListener('converge:tech-operations', handler);
    window.addEventListener('focus', handler);
    return () => { sequence.current++; window.removeEventListener('converge:tech-operations', handler); window.removeEventListener('focus', handler); };
  }, [refresh]);
  const selectedId = edit?.item.id;
  const selectedKind = edit ? kind(edit.item) : '';
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    setAttachments([]); setAttachmentError(''); setFile(null);
    apiJson<Attachment[]>(endpoint + '/' + selectedKind + '/' + selectedId + '/attachments')
      .then(data => { if (active) setAttachments(data); })
      .catch(e => { if (active) setAttachmentError(e instanceof Error ? e.message : 'Cannot load attachments.'); });
    return () => { active = false; };
  }, [selectedId, selectedKind]);
  useEffect(() => { if (selectedId) editor.current?.focus(); }, [selectedId]);

  const projects = items.filter(i => i.projectId === null);
  const orders = items.filter(i => i.projectId !== null);
  const names = new Map(items.map(i => [i.id, i.title]));
  const late = items.filter(overdue);
  const active = items.filter(i => i.status !== 'Completed');
  const filtered = (view === 'projects' ? projects : view === 'orders' ? orders : items).filter(i => {
    const d = details(i);
    return [i.title, d.location, d.assignee, names.get(i.projectId || '') || ''].some(v => v.toLowerCase().includes(search.trim().toLowerCase())) &&
      (status === 'all' || i.status === status) && (priority === 'all' || d.priority === priority) &&
      (projectFilter === 'all' || i.projectId === projectFilter);
  });
  const dated = items.filter(i => details(i).start || details(i).due);
  const changeView = (next: View) => { setView(next); setSearch(''); setStatus('all'); setPriority('all'); setProjectFilter('all'); };
  function openEdit(item: Item) { setEdit({ item, title: item.title, status: item.status, details: details(item) }); setError(''); setNotice(''); }
  function setDetail<K extends keyof Details>(key: K, value: Details[K]) {
    setEdit(old => old ? { ...old, details: { ...old.details, [key]: value } } : old);
  }
  function startCreate(type: 'projects' | 'orders') {
    setTitle(''); setParent(''); draft.current = null; setCreate(type); setError(''); setNotice('');
  }
  async function mutate(task: () => Promise<void>) {
    if (lock.current || readError) return;
    lock.current = true; setBusy(true); setError(''); setNotice('');
    try { await task(); }
    catch (e) { setError(e instanceof Error ? e.message : 'Unable to save changes.'); }
    finally { lock.current = false; setBusy(false); }
  }
  async function createItem(e: FormEvent) {
    e.preventDefault();
    if (!create || !title.trim() || (create === 'orders' && !projects.some(p => p.id === parent))) return;
    await mutate(async () => {
      const id = draft.current || (draft.current = newId());
      await apiJson<void>(endpoint, { method: 'POST', body: JSON.stringify({ id, title: title.trim(), projectId: create === 'orders' ? parent : null }) });
      const type = create; setCreate(null); draft.current = null; changeView(type);
      const records = await refresh(); const item = records?.find(i => i.id === id);
      if (item) openEdit(item);
      setNotice('Record created. You can now complete its operational details.');
    });
  }
  async function saveEdit(e: FormEvent) {
    e.preventDefault(); if (!edit) return;
    const current = edit;
    await mutate(async () => {
      await apiJson<void>(itemUrl(current.item), { method: 'PUT', body: JSON.stringify({ title: current.title, status: current.status, version: current.item.version, details: current.details }) });
      setEdit(null); await refresh(); setNotice('Record updated.');
    });
  }
  async function upload() {
    if (!edit || !file) return;
    const item = edit.item; const selected = file;
    await mutate(async () => {
      const form = new FormData(); form.append('file', selected);
      await apiJson<void>(itemUrl(item) + '/attachments', { method: 'POST', body: form });
      setFile(null); if (fileInput.current) fileInput.current.value = ''; setAttachments(await apiJson<Attachment[]>(itemUrl(item) + '/attachments')); await refresh(); setNotice('Attachment uploaded.');
    });
  }
  async function download(a: Attachment) {
    if (!edit) return;
    try {
      const response = await apiFetch(itemUrl(edit.item) + '/attachments/' + a.id);
      if (!response.ok) throw Error('Download failed (' + response.status + ').');
      downloadBlob(await response.blob(), a.filename);
    } catch (e) { setAttachmentError(e instanceof Error ? e.message : 'Download failed.'); }
  }
  function exportRecords() {
    const header = ['ID','Type','Title','Parent project','Status','Priority','Assignee','Supervisor','Location','Start','Due','Progress','Overdue','Materials','Purchase reference','Completion report'];
    const lines = [header, ...filtered.map(i => { const d = details(i); return [i.id,kind(i),i.title,names.get(i.projectId || '') || '',i.status,d.priority,d.assignee,d.supervisor,d.location,d.start,d.due,d.progress,overdue(i) ? 'Yes' : 'No',d.materials,d.purchaseReference,d.completionReport]; })];
    downloadBlob(new Blob(['\uFEFF' + lines.map(row => row.map(csvCell).join(',')).join('\r\n')], { type:'text/csv;charset=utf-8' }), 'techops-' + today() + '.csv');
  }
  function recordButton(i: Item) {
    return <button type="button" onClick={() => openEdit(i)} disabled={busy} className="text-left font-semibold text-blue-800 hover:underline disabled:opacity-50">{i.title}</button>;
  }
  function filters() {
    return <div className="flex flex-wrap gap-2 border-b border-zinc-700 bg-zinc-950 p-3">
      <label className="relative min-w-[180px] flex-1"><Search className="absolute left-3 top-3 h-4 w-4 text-zinc-400" /><input aria-label="Search records" className={field+' pl-9'} placeholder="Search names, sites or personnel…" value={search} onChange={e=>setSearch(e.target.value)} /></label>
      <select aria-label="Filter status" className={field+' sm:w-auto'} value={status} onChange={e=>setStatus(e.target.value)}><option value="all">All statuses</option>{states.map(s=><option key={s}>{s}</option>)}</select>
      <select aria-label="Filter priority" className={field+' sm:w-auto'} value={priority} onChange={e=>setPriority(e.target.value)}><option value="all">All priorities</option>{priorities.map(s=><option key={s}>{s}</option>)}</select>
      {view !== 'projects' && <select aria-label="Filter parent project" className={field+' sm:w-auto sm:max-w-[220px]'} value={projectFilter} onChange={e=>setProjectFilter(e.target.value)}><option value="all">All projects</option>{projects.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select>}
      <button type="button" className={btn} onClick={()=>{setSearch('');setStatus('all');setPriority('all');setProjectFilter('all');}}>Reset</button>
    </div>;
  }
  function table(rows: Item[]) {
    return rows.length ? <div className="overflow-x-auto"><table className="w-full min-w-[790px] text-left text-sm"><thead className="bg-zinc-950 text-xs uppercase tracking-wide text-zinc-400"><tr>{['Name / reference','Status','Priority','Assigned to','Due','Progress'].map(t=><th scope="col" key={t} className="px-3 py-3">{t}</th>)}</tr></thead><tbody className="divide-y divide-zinc-800">{rows.map(i=>{const d=details(i);return <tr key={i.id} className="hover:bg-zinc-950"><th scope="row" className="max-w-xs break-words px-3 py-3">{recordButton(i)}<p className="mt-1 text-xs font-normal text-zinc-400">{i.id.slice(0,8)} · {i.projectId ? names.get(i.projectId) || 'Work order' : orders.filter(o=>o.projectId===i.id).length+' work orders'}</p></th><td className="px-3 py-3"><span className={badge(i.status)}>{i.status}</span></td><td className={'px-3 py-3 '+(d.priority==='Critical'?'font-semibold text-red-700':'text-zinc-200')}>{d.priority}</td><td className="px-3 py-3">{d.assignee||'Unassigned'}</td><td className={'whitespace-nowrap px-3 py-3 '+(overdue(i)?'font-semibold text-red-700':'text-zinc-400')}>{d.due||'—'}{overdue(i)&&<span className="block text-xs">Overdue</span>}</td><td className="px-3 py-3"><Progress value={d.progress}/></td></tr>})}</tbody></table></div> : <p className="p-10 text-center text-sm text-zinc-400">No matching records.</p>;
  }
  function history(rows: Activity[]) {
    return <div className="divide-y divide-zinc-800">{rows.length ? rows.map(a=><div key={a.id} className="flex flex-wrap justify-between gap-2 py-3"><div><p className="text-sm font-semibold">{a.action}</p><p className="text-xs text-zinc-400">{a.actor} · {names.get(a.itemId)||a.itemId.slice(0,8)}</p></div><time className="text-xs text-zinc-400">{new Date(a.createdAt).toLocaleString()}</time></div>):<p className="py-6 text-sm text-zinc-400">No recorded activity yet.</p>}</div>;
  }
  const metrics = [{label:'Active projects',value:projects.filter(i=>i.status!=='Completed').length,Icon:Folder},{label:'Open work orders',value:orders.filter(i=>i.status!=='Completed').length,Icon:ClipboardList},{label:'Overdue records',value:late.length,Icon:Clock},{label:'Completed',value:items.filter(i=>i.status==='Completed').length,Icon:CheckCircle2}];
  const daysInMonth = new Date(month.getFullYear(),month.getMonth()+1,0).getDate();
  const dayOffset = (month.getDay()+6)%7;
  const scheduled = dated.filter(i=>details(i).start && details(i).due);
  const rangeStart = scheduled.length ? Math.min(...scheduled.map(i=>Date.parse(details(i).start))) : 0;
  const rangeEnd = scheduled.length ? Math.max(...scheduled.map(i=>Date.parse(details(i).due)))+86400000 : 1;
  const range = Math.max(86400000,rangeEnd-rangeStart);
  const activeSection = sections.find(s=>s.id===view)?.label;
  const currentVersion = edit && items.find(i=>i.id===edit.item.id)?.version;
  return <section aria-label="Converge Tech Operations" className="space-y-5 text-zinc-50">
    <header className="flex flex-wrap items-center justify-between gap-4 border border-zinc-700 border-l-4 border-l-blue-700 bg-zinc-900 p-5 shadow-sm sm:p-6">
      <div className="flex items-center gap-3"><div className="bg-blue-700 p-4 text-white"><Wrench className="h-6 w-6"/></div><div><p className="text-xs font-semibold uppercase tracking-widest text-blue-700">Converge · Technical Operations</p><h1 className="text-2xl font-bold sm:text-3xl">Operations workspace</h1><p className="text-sm text-zinc-400">Project management and field service coordination</p></div></div>
      <div className="flex flex-wrap items-center gap-2"><span role="status" className={connectionState==='connected'?'text-xs font-semibold text-emerald-700':'text-xs font-semibold text-amber-800'}>{connectionState==='connected'?'Live updates connected':connectionState==='reconnecting'?'Reconnecting…':connectionState==='connecting'?'Connecting…':'Live updates offline'}</span><span className="text-xs text-zinc-400">{readError?'Data may be outdated':updated?'Updated '+updated.toLocaleTimeString():'Waiting for data'}</span><button type="button" className={btn} disabled={refreshing||busy} onClick={()=>void refresh()}><RefreshCw className={'h-4 w-4 '+(refreshing?'motion-safe:animate-spin':'')}/>Refresh</button></div>
    </header>
    {readError&&<div role="alert" className="flex flex-wrap items-start gap-3 border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900"><AlertCircle className="mt-0.5 h-5 w-5 shrink-0"/><div className="min-w-[200px] flex-1"><p className="font-bold">{readError.includes('404') || readError.includes('older server') ? 'Tech Operations API needs an update' : 'Some operations data could not load'}</p><p className="mt-1 break-words">{readError}</p><p className="mt-2">{readError.includes('404') || readError.includes('older server') ? 'Pull the latest branch, stop the old backend on port 5090 and restart the ERP launcher or dotnet run. A connected notification hub does not mean the new API is installed.' : 'Check the backend console and database migration status. Retry after resolving the error.'} Changes are disabled until the API is ready.</p></div><button type="button" className={btn} disabled={refreshing} onClick={()=>void refresh()}>Retry connection</button></div>}
    {error&&<div role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
    {notice&&<div role="status" className="flex justify-between border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}<button aria-label="Dismiss" onClick={()=>setNotice('')}><X className="h-4 w-4"/></button></div>}
    <div className="grid gap-5 lg:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="self-start border border-zinc-700 bg-zinc-900 p-3 shadow-sm lg:sticky lg:top-4"><p className="px-3 py-2 text-xs font-semibold uppercase tracking-wide text-zinc-400">Workspace</p><nav aria-label="Tech Operations sections" className="grid grid-cols-2 gap-1 sm:grid-cols-3 lg:grid-cols-1">{sections.map(s=>{const Icon=sectionIcons[s.id];return <button type="button" key={s.id} onClick={()=>changeView(s.id)} aria-current={view===s.id?'page':undefined} className={'flex min-h-11 items-center gap-3 px-3 py-3 text-left text-sm '+(view===s.id?'border-l-4 border-blue-600 bg-blue-50 font-semibold text-blue-800':'border-l-4 border-transparent text-zinc-200 hover:bg-zinc-950')}><Icon className="h-4 w-4 shrink-0" aria-hidden="true"/>{s.label}</button>})}</nav></aside>
      <div className="min-w-0 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">Tech Operations / {activeSection}</p><h2 className="mt-1 text-2xl font-bold">{activeSection}</h2></div><div className="flex flex-wrap gap-2"><button className={btn} type="button" disabled={loading||busy||!!readError||projects.length===0} onClick={()=>startCreate('orders')}><Plus className="h-4 w-4"/>Work order</button><button className={primary} type="button" disabled={loading||busy||!!readError} onClick={()=>startCreate('projects')}><Plus className="h-4 w-4"/>Project</button></div></div>
        {create&&<form className={panel+' space-y-3'} onSubmit={createItem}><div className="flex justify-between"><h3 className="font-semibold">New {create==='projects'?'project':'work order'}</h3><button type="button" className={btn} disabled={busy} onClick={()=>setCreate(null)}>Cancel</button></div><label className="block text-sm">Name<input className={field} required maxLength={160} value={title} onChange={e=>{setTitle(e.target.value);draft.current=null;}}/></label>{create==='orders'&&<label className="block text-sm">Parent project<select className={field} required value={parent} onChange={e=>{setParent(e.target.value);draft.current=null;}}><option value="">Select project</option>{projects.map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>}<button className={primary} disabled={busy||!!readError||!title.trim()||(create==='orders'&&!parent)}>{busy?'Saving…':'Create and edit details'}</button></form>}
        {loading||!updated?<div className="space-y-5" aria-busy={loading}><div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{metrics.map(({label,Icon})=><div key={label} className={panel}><Icon className="mb-3 h-6 w-6 text-blue-600"/><p className="text-sm font-semibold text-zinc-400">{label}</p><p className="mt-2 text-3xl font-bold">—</p></div>)}</div><div className={panel} role="status"><h3 className="text-lg font-bold">{loading?'Loading your workspace':'Waiting for operations data'}</h3><p className="mt-2 text-sm text-zinc-400">{loading?'Retrieving project and field service records.':'Your dashboard is ready, but records cannot be displayed until the API responds. No sample data is being shown.'}</p></div></div>:<>
        {view==='overview'&&<>
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">{metrics.map(({label,value,Icon})=><div key={label} className={panel+" border-t-4 border-t-blue-600"}><div className="flex items-center justify-between gap-2 text-sm font-semibold text-zinc-400">{label}<span className="bg-blue-50 p-2"><Icon className="h-5 w-5 text-blue-600"/></span></div><p className="mt-3 text-4xl font-bold tabular-nums">{value}</p></div>)}</div>
          {late.length>0&&<div className="border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><strong>{late.length} overdue records</strong> — review deadlines and assignments.</div>}
          <div className="grid gap-4 xl:grid-cols-2"><div className={panel}><h3 className="mb-4 text-lg font-bold">Project progress</h3>{projects.length?projects.slice(0,8).map(i=><div key={i.id} className="mb-3 space-y-1">{recordButton(i)}<Progress value={details(i).progress}/></div>):<p className="text-sm text-zinc-400">No projects yet.</p>}</div><div className={panel}><h3 className="mb-4 text-lg font-bold">Work order distribution</h3>{states.map(s=>{const count=orders.filter(i=>i.status===s).length;return <div key={s} className="mb-3"><div className="flex justify-between text-xs"><span>{s}</span><strong>{count}</strong></div><div className="mt-1 h-2 bg-zinc-800"><div className="h-2 bg-blue-600" style={{width:(orders.length?count/orders.length*100:0)+'%'}}/></div></div>})}</div></div>
          <div className={panel}><h3 className="font-bold">Overdue & upcoming work</h3><div className="mt-3">{table(active.filter(i=>details(i).due).sort((a,b)=>details(a).due.localeCompare(details(b).due)).slice(0,10))}</div></div>
          <div className={panel}><h3 className="text-lg font-bold">Recent activity</h3>{readError.includes("Activity API:")?<p className="mt-3 text-sm text-zinc-400">Activity history unavailable.</p>:history(activity.slice(0,8))}</div>
        </>}
        {(view==='projects'||view==='orders')&&<div className="border border-zinc-700 bg-zinc-900"><div className="flex flex-wrap justify-between gap-2 p-3"><p className="text-sm text-zinc-400">{filtered.length} records · click a name to edit</p><div className="flex gap-2"><button className={btn} aria-pressed={!board} onClick={()=>setBoard(false)}>Table</button><button className={btn} aria-pressed={board} onClick={()=>setBoard(true)}>Kanban</button></div></div>{filters()}{board?<div className="flex gap-3 overflow-x-auto p-3">{states.map(s=><div key={s} className="w-56 shrink-0 border border-zinc-700 bg-zinc-950 p-3"><h3 className="mb-3 text-sm font-semibold">{s} · {filtered.filter(i=>i.status===s).length}</h3>{filtered.filter(i=>i.status===s).map(i=><div key={i.id} className="mb-2 space-y-2 border border-zinc-700 bg-zinc-900 p-3">{recordButton(i)}<p className="text-xs text-zinc-400">{details(i).assignee||'Unassigned'} · {details(i).priority}</p><Progress value={details(i).progress}/></div>)}</div>)}</div>:table(filtered)}</div>}
        {view==='personnel'&&<div className={panel}><p className="mb-4 text-sm text-zinc-400">{readError.includes("Personnel API:")?"Personnel directory unavailable. ":""}ERP account workload; assign personnel within a project or work order. Availability and field roles are not inferred.</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[...new Set([...people,...items.map(i=>details(i).assignee).filter(Boolean)])].map(person=>{const assigned=active.filter(i=>details(i).assignee===person);return <div key={person} className="border border-zinc-700 p-3"><h3 className="font-semibold">{person}</h3><p className="mb-2 text-xs text-zinc-400">{assigned.length} active assignments</p>{assigned.map(i=><div className="py-1 text-sm" key={i.id}>{recordButton(i)}</div>)}</div>})}</div><h3 className="mt-5 font-semibold">Unassigned work</h3>{table(active.filter(i=>!details(i).assignee))}</div>}
        {view==='calendar'&&<div className={panel}><div className="mb-4 flex items-center justify-between gap-2"><button className={btn} onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()-1,1))}>Previous</button><h3 className="font-semibold">{month.toLocaleDateString(undefined,{month:'long',year:'numeric'})}</h3><button className={btn} onClick={()=>setMonth(new Date(month.getFullYear(),month.getMonth()+1,1))}>Next</button></div><div className="overflow-x-auto"><div className="grid min-w-[650px] grid-cols-7 gap-px bg-zinc-700 border border-zinc-700">{['Mon','Tue','Wed','Thu','Fri','Sat','Sun'].map(day=><div key={day} className="bg-zinc-950 p-2 text-center text-xs font-semibold">{day}</div>)}{Array.from({length:dayOffset},(_,i)=><div key={'blank'+i} className="bg-zinc-950"/>)}{Array.from({length:daysInMonth},(_,index)=>{const day=index+1;const key=dateKey(new Date(month.getFullYear(),month.getMonth(),day));return <div key={key} className={'min-h-[95px] p-2 '+(key===today()?'bg-blue-50':'bg-zinc-900')}><p className="text-xs font-semibold">{day}</p>{dated.filter(i=>[details(i).start,details(i).due].includes(key)).map(i=><div key={i.id} className="mt-1 break-words text-xs">{recordButton(i)}<span className="block text-zinc-400">{details(i).start===key?'Start':'Due'}{details(i).start===key&&details(i).due===key?' / Due':''}</span></div>)}</div>})}</div></div><p className="mt-3 text-xs text-zinc-400">Displays scheduled start and due dates.</p></div>}
        {view==='timeline'&&<div className={panel}><h3 className="font-semibold">Schedule timeline</h3><p className="mb-4 text-sm text-zinc-400">Records with a start and due date; dependencies are informational.</p>{scheduled.length?<><div className="mb-3 flex justify-between text-xs text-zinc-400"><span>{new Date(rangeStart).toISOString().slice(0,10)}</span><span>{new Date(rangeEnd-86400000).toISOString().slice(0,10)}</span></div>{scheduled.map(i=>{const d=details(i);return <div key={i.id} className="mb-4 grid gap-2 sm:grid-cols-[180px_1fr]"><div>{recordButton(i)}<p className="text-xs text-zinc-400">{d.start} → {d.due}</p>{d.dependency&&<p className="text-xs text-zinc-400">Depends on {names.get(d.dependency)||d.dependency}</p>}</div><div className="relative h-7 bg-zinc-950"><div className="absolute h-7 min-w-[2px] bg-blue-200" style={{left:(Date.parse(d.start)-rangeStart)/range*100+'%',width:(Date.parse(d.due)+86400000-Date.parse(d.start))/range*100+'%'}}><div className="h-full bg-blue-600" style={{width:d.progress+'%'}}/></div></div></div>})}</>:<p className="text-sm text-zinc-400">Add start and due dates to show a timeline.</p>}</div>}
        {view==='sites'&&<div className={panel}><h3 className="font-semibold">Site directory</h3><p className="mb-4 text-sm text-zinc-400">Open saved site addresses in Maps. No live technician tracking.</p>{items.filter(i=>details(i).location).map(i=><div key={i.id} className="flex flex-wrap justify-between gap-2 border-t border-zinc-800 py-3"><div>{recordButton(i)}<p className="text-sm text-zinc-400">{details(i).location}</p></div><a className={btn} href={'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(details(i).location)} target="_blank" rel="noopener noreferrer">Open map</a></div>)}{!items.some(i=>details(i).location)&&<p className="text-sm text-zinc-400">No site addresses recorded.</p>}</div>}
        {view==='materials'&&<div className={panel}><h3 className="font-semibold">Material requirements & ERP references</h3><p className="mb-4 text-sm text-zinc-400">Record requirements and reference numbers in TechOps; use the existing ERP modules to execute and approve transactions.</p><div className="mb-4 flex flex-wrap gap-2"><Link className={btn} to="/inventory">Inventory</Link><Link className={btn} to="/purchasing/purchase-requests">Purchase requests</Link><Link className={btn} to="/purchasing/purchase-orders">Purchase orders</Link><Link className={btn} to="/sales/crm">Sales CRM</Link><Link className={btn} to="/engineer/approvals">Approvals</Link></div>{items.filter(i=>{const d=details(i);return d.materials||d.purchaseReference||d.salesReference||d.approvalReference}).map(i=>{const d=details(i);return <div key={i.id} className="space-y-1 border-t border-zinc-800 py-3">{recordButton(i)}<p className="whitespace-pre-wrap text-sm">{d.materials||'No material notes'}</p><p className="text-xs text-zinc-400">Purchase: {d.purchaseReference||'—'} · Sales: {d.salesReference||'—'} · Approval: {d.approvalReference||'—'}</p></div>})}</div>}
        {view==='reports'&&<div className="border border-zinc-700 bg-zinc-900"><div className="flex flex-wrap justify-between gap-2 p-4"><div><h3 className="font-semibold">Operations report</h3><p className="text-sm text-zinc-400">Export filtered records with project details and deadline flags.</p></div><button className={primary} onClick={exportRecords} disabled={!filtered.length}>Export CSV</button></div>{filters()}{table(filtered)}</div>}
        {view==='activity'&&<div className={panel}><h3 className="font-semibold">Activity history</h3><p className="text-sm text-zinc-400">Latest 250 recorded creation, update and attachment events.</p>{history(activity)}</div>}
        </>}
      </div>
    </div>
    {edit&&<div ref={editor} tabIndex={-1} className="border-2 border-blue-600 bg-zinc-900 p-4 sm:p-6 scroll-mt-4" onFocus={e=>{if(e.target===e.currentTarget)e.currentTarget.scrollIntoView({block:'start'});}}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs uppercase tracking-wide text-zinc-400">{kind(edit.item)==='projects'?'Project':'Work order'} · {edit.item.id}</p><h2 className="text-xl font-bold">Record details</h2></div><button className={btn} type="button" disabled={busy} onClick={()=>setEdit(null)}><X className="h-4 w-4"/>Close</button></div>
      {currentVersion!==edit.item.version&&<div role="alert" className="mb-3 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">This record changed since opening. Close and reopen it to edit the latest version.</div>}
      <form onSubmit={saveEdit} className="space-y-4">
        <fieldset disabled={busy} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm font-medium sm:col-span-2">Name<input required maxLength={160} className={field} value={edit.title} onChange={e=>setEdit({...edit,title:e.target.value})}/></label>
          <label className="text-sm font-medium">Status<select className={field} value={edit.status} onChange={e=>setEdit({...edit,status:e.target.value})}>{states.map(s=><option key={s}>{s}</option>)}</select></label>
          <label className="text-sm font-medium">Priority<select className={field} value={edit.details.priority} onChange={e=>setDetail('priority',e.target.value)}>{priorities.map(s=><option key={s}>{s}</option>)}</select></label>
          {(['assignee','supervisor'] as const).map(key=><label key={key} className="text-sm font-medium">{key==='assignee'?'Assigned personnel':'Supervisor'}<select className={field} value={edit.details[key]} onChange={e=>setDetail(key,e.target.value)}><option value="">Unassigned</option>{[...new Set([...people,edit.details[key]].filter(Boolean))].map(p=><option key={p}>{p}</option>)}</select></label>)}
          {(['start','due'] as const).map(key=><label key={key} className="text-sm font-medium">{key==='start'?'Start date':'Due / SLA target'}<input type="date" className={field} value={edit.details[key]} onChange={e=>setDetail(key,e.target.value)}/></label>)}
          <label className="text-sm font-medium">Progress (%)<input className={field} type="number" min={0} max={100} required value={edit.details.progress} onChange={e=>setDetail('progress',Number(e.target.value))}/></label>
          <label className="text-sm font-medium">Site address / location<input className={field} maxLength={300} value={edit.details.location} onChange={e=>setDetail('location',e.target.value)}/></label>
          <label className="text-sm font-medium">Depends on<select className={field} value={edit.details.dependency} onChange={e=>setDetail('dependency',e.target.value)}><option value="">None</option>{items.filter(i=>i.id!==edit.item.id).map(i=><option key={i.id} value={i.id}>{i.title}</option>)}</select></label>
          {(['description','completionReport','materials'] as const).map(key=><label key={key} className="text-sm font-medium sm:col-span-2 lg:col-span-3">{key==='description'?'Description / scope':key==='completionReport'?'Completion / verification report':'Material requirements'}<textarea className={field} rows={3} maxLength={4000} value={edit.details[key]} onChange={e=>setDetail(key,e.target.value)}/></label>)}
          {(['salesReference','purchaseReference','approvalReference'] as const).map(key=><label key={key} className="text-sm font-medium">{key==='salesReference'?'Sales reference':key==='purchaseReference'?'Purchase request / PO reference':'Approval reference'}<input className={field} maxLength={160} value={edit.details[key]} onChange={e=>setDetail(key,e.target.value)}/></label>)}
        </fieldset>
        <div className="border-t border-zinc-700 pt-4"><div className="mb-3 flex justify-between"><h3 className="font-semibold">Milestones / checklist</h3><button type="button" className={btn} disabled={busy||edit.details.milestones.length>=50} onClick={()=>setDetail('milestones',[...edit.details.milestones,{title:'',due:'',done:false}])}><Plus className="h-4 w-4"/>Milestone</button></div>{edit.details.milestones.map((m,index)=><div className="mb-2 flex flex-wrap items-center gap-2" key={index}><label className="flex gap-1 text-sm"><input type="checkbox" checked={m.done} disabled={busy} onChange={e=>setDetail('milestones',edit.details.milestones.map((x,i)=>i===index?{...x,done:e.target.checked}:x))}/>Done</label><input aria-label="Milestone name" className={field+' flex-1'} required maxLength={160} value={m.title} disabled={busy} onChange={e=>setDetail('milestones',edit.details.milestones.map((x,i)=>i===index?{...x,title:e.target.value}:x))}/><input aria-label="Milestone due date" type="date" className={field+' sm:w-auto'} value={m.due} disabled={busy} onChange={e=>setDetail('milestones',edit.details.milestones.map((x,i)=>i===index?{...x,due:e.target.value}:x))}/><button type="button" className={btn} disabled={busy} onClick={()=>setDetail('milestones',edit.details.milestones.filter((_,i)=>i!==index))}>Remove</button></div>)}</div>
        {error&&<p role="alert" className="text-sm text-red-700">{error}</p>}
        <button className={primary} disabled={busy||!!readError||currentVersion!==edit.item.version||!edit.title.trim()}>{busy?'Saving…':'Save record details'}</button>
      </form>
      <div className="mt-6 border-t border-zinc-700 pt-4"><h3 className="mb-2 font-semibold">Documents & site photos</h3><p className="mb-3 text-xs text-zinc-400">Up to 10 files per record, 5 MB each. PDF, images, Office documents, CSV or text.</p>{attachmentError&&<p role="alert" className="text-sm text-red-700">{attachmentError}</p>}<div className="flex flex-wrap gap-2"><input ref={fileInput} key={selectedId} type="file" aria-label="Attachment" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx,.csv,.txt" className={field+' sm:w-auto'} disabled={busy} onChange={e=>setFile(e.target.files?.[0]||null)}/><button type="button" className={btn} disabled={busy||!!readError||!file||attachments.length>=10} onClick={()=>void upload()}>Upload</button></div>{attachments.map(a=><div key={a.id} className="flex flex-wrap justify-between gap-2 border-b border-zinc-800 py-3 text-sm"><span className="break-all">{a.filename} · {Math.ceil(a.size/1024)} KB</span><button type="button" className={btn} onClick={()=>void download(a)}>Download</button></div>)}</div>
    </div>}
  </section>;
}
