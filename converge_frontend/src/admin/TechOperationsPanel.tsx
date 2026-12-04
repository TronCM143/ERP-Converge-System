import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { CheckCircle2, ClipboardList, Clock, Folder, Plus, RefreshCw, Search, Wrench, X } from 'lucide-react';
import { apiJson } from '../shared/api';

type Item = { id: string; title: string; status: string; projectId: string | null };
type View = 'projects' | 'orders';
const endpoint = '/api/admin/tech-operations';
const statuses = ['Open', 'In progress', 'Completed'] as const;
const field = 'h-10 w-full min-w-0 border border-zinc-700 bg-zinc-900 px-3 text-sm text-zinc-50 placeholder:text-zinc-500 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:opacity-60';
const primary = 'inline-flex min-h-10 items-center justify-center gap-2 bg-blue-700 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 disabled:cursor-not-allowed disabled:opacity-50';
const secondary = 'inline-flex min-h-10 items-center justify-center gap-2 border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm font-medium text-zinc-200 hover:bg-zinc-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-blue-600 disabled:opacity-50';

function statusStyle(status: string) {
  switch (status) {
    case 'Open': return 'border-zinc-700 bg-zinc-950 text-zinc-200';
    case 'In progress': return 'border-blue-200 bg-blue-50 text-blue-800';
    case 'Completed': return 'border-emerald-200 bg-emerald-50 text-emerald-800';
    default: return 'border-zinc-700 bg-zinc-950 text-zinc-200';
  }
}

export default function TechOperationsPanel() {
  const [items, setItems] = useState<Item[]>([]);
  const [view, setView] = useState<View>('projects');
  const [project, setProject] = useState('');
  const [title, setTitle] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [projectFilter, setProjectFilter] = useState('all');
  const [showCreate, setShowCreate] = useState(false);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [readError, setReadError] = useState('');
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const sequence = useRef(0);
  const saving = useRef(false);
  const draftId = useRef<string | null>(null);
  const createButton = useRef<HTMLButtonElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    setRefreshing(true);
    try {
      const rows = await apiJson<Item[]>(endpoint);
      if (current === sequence.current) {
        setItems(rows);
        setReadError('');
        setLastUpdated(new Date());
      }
    } catch (err) {
      if (current === sequence.current) setReadError(err instanceof Error ? err.message : 'Could not load operations.');
    } finally {
      if (current === sequence.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
    window.addEventListener('converge:tech-operations', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      sequence.current++;
      window.removeEventListener('converge:tech-operations', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);
  useEffect(() => {
    if (showCreate) titleInput.current?.focus();
  }, [showCreate]);

  const projects = items.filter(row => row.projectId === null);
  const orders = items.filter(row => row.projectId !== null);
  const isProject = view === 'projects';
  const rows = isProject ? projects : orders;
  const names = new Map(projects.map(row => [row.id, row.title]));
  const needle = search.trim().toLowerCase();
  const filtered = rows.filter(row => {
    const matchesSearch = !needle || row.title.toLowerCase().includes(needle) ||
      (!isProject && (names.get(row.projectId ?? '') ?? '').toLowerCase().includes(needle));
    return matchesSearch && (statusFilter === 'all' || row.status === statusFilter) &&
      (isProject || projectFilter === 'all' || row.projectId === projectFilter);
  });
  const inProgress = items.filter(row => row.status === 'In progress').length;
  const completed = items.filter(row => row.status === 'Completed').length;
  const summary = [
    { label: 'Total projects', value: projects.length, Icon: Folder, hint: 'Project management' },
    { label: 'Work orders', value: orders.length, Icon: ClipboardList, hint: 'Field service management' },
    { label: 'In progress', value: inProgress, Icon: Clock, hint: 'Across both modules' },
    { label: 'Completed', value: completed, Icon: CheckCircle2, hint: 'Across both modules' }
  ];
  const hasFilters = Boolean(search.trim()) || statusFilter !== 'all' || (!isProject && projectFilter !== 'all');

  function clearFilters() {
    setSearch('');
    setStatusFilter('all');
    setProjectFilter('all');
  }
  function resetDraft() {
    setTitle('');
    setProject('');
    draftId.current = null;
  }
  function changeView(next: View) {
    if (busy || next === view) return;
    setView(next);
    clearFilters();
    resetDraft();
    setShowCreate(false);
    setError('');
    setNotice('');
  }
  function closeCreate() {
    resetDraft();
    setShowCreate(false);
    setError('');
    createButton.current?.focus();
  }
  async function save(url: string, method: string, body: object) {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      await apiJson<void>(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
      return false;
    } finally {
      await refresh();
      saving.current = false;
      setBusy(false);
    }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy || loading || readError || !title.trim() || (!isProject && !projects.some(row => row.id === project))) return;
    // Retain the same id on retry; getRandomValues works on HTTP office LANs.
    if (!draftId.current) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
      draftId.current = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20), hex.slice(20)].join('-');
    }
    if (await save(endpoint, 'POST', { id: draftId.current, title: title.trim(), projectId: isProject ? null : project })) {
      closeCreate();
      clearFilters();
      setNotice(isProject ? 'Project created successfully.' : 'Work order created successfully.');
    }
  }
  async function updateStatus(row: Item, status: string) {
    if (status === row.status || busy || readError) return;
    if (await save(endpoint + '/' + (isProject ? 'projects' : 'orders') + '/' + row.id,
      'PATCH', { previous: row.status, status })) setNotice('Status updated successfully.');
  }

  return (
    <section aria-label="Converge Tech Operations" className="w-full min-w-0 space-y-5 text-zinc-50">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-700 pb-5">
        <div className="flex items-start gap-4">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center bg-blue-700 text-white">
            <Wrench className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <p className="mb-1 text-xs font-semibold uppercase tracking-widest text-blue-700">Operations workspace</p>
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Tech Operations</h1>
            <p className="mt-1 text-sm text-zinc-400">Manage projects and coordinate field service work orders.</p>
          </div>
        </div>
        <div className="flex flex-col items-start gap-1 sm:items-end">
          <button type="button" onClick={() => void refresh()} disabled={refreshing || busy} className={secondary}>
            <RefreshCw className={'h-4 w-4 ' + (refreshing ? 'motion-safe:animate-spin' : '')} aria-hidden="true" />
            {refreshing ? 'Refreshing…' : 'Refresh data'}
          </button>
          <p className="text-xs text-zinc-400" aria-live="polite">
            {readError ? 'Data may be outdated' : lastUpdated ? 'Updated ' + lastUpdated.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Waiting for data'}
          </p>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4" aria-label="Operations summary">
        {summary.map(({ label, value, Icon, hint }) => (
          <div key={label} className="border border-zinc-700 bg-zinc-900 p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-400 sm:text-sm">{label}</span>
              <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-blue-100 text-blue-700">
                <Icon className="h-5 w-5" aria-hidden="true" />
              </span>
            </div>
            <div className="mt-3 text-3xl font-bold tabular-nums">{lastUpdated ? value : '—'}</div>
            <p className="mt-1 text-xs text-zinc-400">{hint}</p>
          </div>
        ))}
      </div>

      {readError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <div><strong>Unable to refresh operations.</strong> {readError} {lastUpdated && 'Showing last loaded records.'}</div>
          <button type="button" onClick={() => void refresh()} disabled={refreshing} className="font-semibold underline disabled:opacity-50">Retry</button>
        </div>
      )}
      {error && <div role="alert" className="border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
      {notice && (
        <div role="status" className="flex items-center justify-between gap-3 border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
          <span className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />{notice}</span>
          <button type="button" onClick={() => setNotice('')} aria-label="Dismiss message" className="p-1"><X className="h-4 w-4" /></button>
        </div>
      )}

      <div className="border border-zinc-700 bg-zinc-900">
        <nav className="flex flex-wrap border-b border-zinc-700" aria-label="Operations modules">
          {([{ id: 'projects', label: 'Project Management', Icon: Folder, count: projects.length },
            { id: 'orders', label: 'Field Service Management', Icon: ClipboardList, count: orders.length }] as const).map(tab => (
            <button key={tab.id} type="button" disabled={busy} aria-pressed={view === tab.id}
              onClick={() => changeView(tab.id)}
              className={'flex min-h-14 flex-1 items-center justify-center gap-2 border-b-2 px-3 py-3 text-sm font-semibold transition-colors sm:flex-none sm:px-5 ' +
                (view === tab.id ? 'border-blue-600 bg-blue-50 text-blue-800' : 'border-transparent text-zinc-400 hover:bg-zinc-950 hover:text-zinc-50')}>
              <tab.Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              {tab.label}
              {lastUpdated && <span className="bg-zinc-800 px-2 py-0.5 text-xs tabular-nums text-zinc-200">{tab.count}</span>}
            </button>
          ))}
        </nav>

        <div className="flex flex-wrap items-start justify-between gap-3 p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-bold">{isProject ? 'Projects' : 'Work orders'}</h2>
            <p className="mt-1 text-sm text-zinc-400">{isProject ? 'Track operational projects and their progress.' : 'Manage field tasks linked to a project.'}</p>
          </div>
          <button ref={createButton} type="button" onClick={() => { setShowCreate(true); setError(''); setNotice(''); }}
            aria-expanded={showCreate} aria-controls={showCreate ? 'tech-create-form' : undefined}
            disabled={busy || loading || Boolean(readError) || showCreate || (!isProject && projects.length === 0)} className={primary}>
            <Plus className="h-4 w-4" aria-hidden="true" />{isProject ? 'New project' : 'New work order'}
          </button>
        </div>

        {!isProject && !loading && !readError && projects.length === 0 && (
          <div className="mx-4 mb-4 flex flex-wrap items-center justify-between gap-2 border border-blue-200 bg-blue-50 p-3 text-sm text-blue-800 sm:mx-5">
            Work orders require an existing project.
            <button type="button" className="font-semibold underline" onClick={() => { changeView('projects'); setShowCreate(true); }}>Create a project first</button>
          </div>
        )}

        {showCreate && (
          <form id="tech-create-form" onSubmit={create} className="mx-4 mb-4 border border-blue-200 bg-blue-50 p-4 sm:mx-5">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="font-semibold text-blue-900">{isProject ? 'Create project' : 'Create work order'}</h3>
              <button type="button" disabled={busy} aria-label="Cancel creation" onClick={closeCreate} className="p-1 text-blue-800 hover:bg-blue-100 disabled:opacity-50"><X className="h-5 w-5" /></button>
            </div>
            <div className={'grid gap-3 ' + (isProject ? '' : 'sm:grid-cols-2')}>
              <label className="space-y-1.5 text-sm font-medium text-zinc-200">
                <span>{isProject ? 'Project name' : 'Work order title'} <span aria-hidden="true">*</span></span>
                <input ref={titleInput} required maxLength={160} disabled={busy} className={field} placeholder={isProject ? 'e.g. Fiber network expansion' : 'e.g. Site inspection'} value={title}
                  onChange={e => { setTitle(e.target.value); draftId.current = null; }} />
                <span className="block text-right text-xs font-normal text-zinc-400">{title.length}/160</span>
              </label>
              {!isProject && <label className="space-y-1.5 text-sm font-medium text-zinc-200">
                <span>Parent project <span aria-hidden="true">*</span></span>
                <select required disabled={busy} className={field} value={project} onChange={e => { setProject(e.target.value); draftId.current = null; }}>
                  <option value="">Select project</option>
                  {projects.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
                </select>
              </label>}
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-zinc-400">New records start with Open status.</p>
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={closeCreate} className={secondary}>Cancel</button>
                <button type="submit" disabled={busy || Boolean(readError) || !title.trim() || (!isProject && !projects.some(row => row.id === project))} className={primary}>
                  {busy ? 'Saving…' : isProject ? 'Create project' : 'Create work order'}
                </button>
              </div>
            </div>
          </form>
        )}

        <div className="flex flex-wrap items-end gap-3 border-y border-zinc-800 bg-zinc-950 px-4 py-3 sm:px-5">
          <label className="min-w-[180px] flex-1 space-y-1 text-xs font-semibold text-zinc-400">
            <span>Search</span>
            <span className="relative block">
              <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-zinc-400" aria-hidden="true" />
              <input type="search" value={search} onChange={e => setSearch(e.target.value)} className={field + ' pl-9'} placeholder={isProject ? 'Search projects…' : 'Search work orders or projects…'} />
            </span>
          </label>
          <label className="min-w-[150px] flex-1 space-y-1 text-xs font-semibold text-zinc-400 sm:flex-none">
            <span>Status</span>
            <select value={statusFilter} onChange={e => setStatusFilter(e.target.value)} className={field}>
              <option value="all">All statuses</option>
              {statuses.map(status => <option key={status}>{status}</option>)}
            </select>
          </label>
          {!isProject && <label className="min-w-[150px] flex-1 space-y-1 text-xs font-semibold text-zinc-400 sm:max-w-[240px]">
            <span>Project</span>
            <select value={projectFilter} onChange={e => setProjectFilter(e.target.value)} className={field}>
              <option value="all">All projects</option>
              {projects.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
            </select>
          </label>}
          {hasFilters && <button type="button" onClick={clearFilters} className={secondary}>Clear filters</button>}
        </div>

        {loading ? (
          <div role="status" className="space-y-3 p-5">
            <span className="sr-only">Loading operations</span>
            {[0, 1, 2].map(n => <div key={n} className="h-12 bg-zinc-800 motion-safe:animate-pulse" />)}
          </div>
        ) : !lastUpdated && readError ? (
          <div className="px-5 py-12 text-center text-sm text-zinc-400">Records are unavailable. Retry the request above.</div>
        ) : filtered.length === 0 ? (
          <div className="flex flex-col items-center px-5 py-14 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center bg-blue-50 text-blue-600">
              {hasFilters ? <Search className="h-7 w-7" aria-hidden="true" /> : <ClipboardList className="h-7 w-7" aria-hidden="true" />}
            </div>
            <h3 className="font-semibold">{hasFilters ? 'No matching records' : isProject ? 'No projects yet' : 'No work orders yet'}</h3>
            <p className="mt-1 max-w-sm text-sm text-zinc-400">{hasFilters ? 'Try a different search or clear the filters.' : isProject ? 'Create your first project to start tracking operations.' : 'Create a work order to organize a field service task.'}</p>
            {hasFilters ? <button type="button" onClick={clearFilters} className={secondary + ' mt-4'}>Clear filters</button> :
              !showCreate && !readError && (isProject || projects.length > 0) &&
              <button type="button" onClick={() => setShowCreate(true)} disabled={busy} className={secondary + ' mt-4'}> <Plus className="h-4 w-4" />{isProject ? 'Create project' : 'Create work order'}</button>}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[540px] border-collapse text-left text-sm">
              <thead className="border-b border-zinc-700 bg-zinc-950 text-xs uppercase tracking-wide text-zinc-400">
                <tr>
                  <th scope="col" className="px-4 py-3 font-semibold sm:px-5">{isProject ? 'Project name' : 'Work order'}</th>
                  <th scope="col" className="px-4 py-3 font-semibold">{isProject ? 'Linked work orders' : 'Parent project'}</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Update status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800">
                {filtered.map(row => (
                  <tr key={row.id} className="hover:bg-zinc-950">
                    <th scope="row" className="max-w-xs break-words px-4 py-4 font-semibold sm:px-5">{row.title}</th>
                    <td className="max-w-xs break-words px-4 py-4 text-zinc-400">
                      {isProject ? orders.filter(order => order.projectId === row.id).length : names.get(row.projectId ?? '') ?? 'Unavailable project'}
                    </td>
                    <td className="px-4 py-4">
                      <span className={'inline-flex whitespace-nowrap border px-2 py-1 text-xs font-semibold ' + statusStyle(row.status)}>{row.status}</span>
                    </td>
                    <td className="px-4 py-3">
                      <select className={field + ' min-w-[130px]'} aria-label={'Status for ' + row.title} value={row.status} disabled={busy || Boolean(readError)}
                        onChange={e => void updateStatus(row, e.target.value)}>
                        {!statuses.some(s => s === row.status) && <option value={row.status} disabled>{row.status}</option>}
                        {statuses.map(status => <option key={status}>{status}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-700 px-4 py-3 text-xs text-zinc-400 sm:px-5">
          <span aria-live="polite">{lastUpdated ? 'Showing ' + filtered.length + ' of ' + rows.length + ' ' + (isProject ? 'projects' : 'work orders') : 'No records loaded'}</span>
          <span>{busy ? 'Saving changes…' : 'Changes sync through the ERP notification service'}</span>
        </footer>
      </div>
    </section>
  );
}
