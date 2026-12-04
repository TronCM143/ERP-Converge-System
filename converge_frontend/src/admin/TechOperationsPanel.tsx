import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { apiJson } from '../shared/api';

type Item = { id: string; title: string; status: string; projectId: string | null };
const endpoint = '/api/admin/tech-operations';
const statuses = ['Open', 'In progress', 'Completed'];
const field = 'rounded border border-zinc-600 bg-zinc-900 px-3 py-2 text-sm text-white';

export default function TechOperationsPanel() {
  const [items, setItems] = useState<Item[]>([]);
  const [view, setView] = useState<'Projects' | 'Work orders'>('Projects');
  const [project, setProject] = useState('');
  const [title, setTitle] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [readError, setReadError] = useState('');
  const sequence = useRef(0);
  const draftId = useRef<string | null>(null);
  const refresh = useCallback(async () => {
    const current = ++sequence.current;
    try {
      const rows = await apiJson<Item[]>(endpoint);
      if (current === sequence.current) { setItems(rows); setReadError(''); }
    } catch (err) {
      if (current === sequence.current) setReadError(err instanceof Error ? err.message : 'Could not load operations.');
    } finally {
      if (current === sequence.current) setLoading(false);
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

  const projects = items.filter(row => row.projectId === null);
  const isProject = view === 'Projects';
  const rows = isProject ? projects : items.filter(row => row.projectId !== null);
  const names = new Map(projects.map(row => [row.id, row.title]));
  async function save(url: string, method: string, body: object) {
    setBusy(true);
    setError('');
    try {
      await apiJson<void>(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
      return false;
    } finally { await refresh(); setBusy(false); }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    if (busy || !title.trim() || (!isProject && !project)) return;
    // getRandomValues also works on an HTTP office LAN.
    if (!draftId.current) {
      const bytes = crypto.getRandomValues(new Uint8Array(16));
      bytes[6] = (bytes[6] & 15) | 64;
      bytes[8] = (bytes[8] & 63) | 128;
      const hex = Array.from(bytes, b => b.toString(16).padStart(2,'0')).join('');
      draftId.current = [hex.slice(0,8), hex.slice(8,12), hex.slice(12,16), hex.slice(16,20), hex.slice(20)].join('-');
    }
    if (await save(endpoint, 'POST', { id: draftId.current, title: title.trim(), projectId: isProject ? null : project })) {
      draftId.current = null;
      setTitle('');
    }
  }
  return (
    <section aria-label="Converge Tech Operations" className="w-full max-w-3xl rounded-lg border border-zinc-700 bg-zinc-900 p-5 text-zinc-100">
      <h2 className="text-xl font-semibold">Converge Tech Operations</h2>
      <div className="my-4 flex flex-wrap gap-2">
        {(['Projects', 'Work orders'] as const).map(tab => (
          <button key={tab} disabled={busy} aria-pressed={tab === view}
            className={tab === view ? field + ' border-blue-400' : field}
            onClick={() => { if (tab !== view) { setView(tab); setTitle(''); setError(''); draftId.current = null; } }}>{tab}</button>
        ))}
      </div>
      <form onSubmit={create} className="mb-4 flex flex-wrap gap-2">
        { !isProject && <select required disabled={busy} className={field} aria-label="Project" value={project}
          onChange={e => { setProject(e.target.value); draftId.current = null; }}>
          <option value="">Select project</option>
          {projects.map(row => <option key={row.id} value={row.id}>{row.title}</option>)}
        </select> }
        <input required maxLength={160} disabled={busy} className={field + ' min-w-0 flex-1'}
          aria-label={isProject ? 'Project name' : 'Work order title'} placeholder={isProject ? 'Project name' : 'Work order title'}
          value={title} onChange={e => { setTitle(e.target.value); draftId.current = null; }} />
        <button disabled={loading || busy || !title.trim() || (!isProject && !project)}
          className="rounded bg-blue-700 px-3 py-2 text-sm text-white disabled:opacity-50">Add {isProject ? 'project' : 'work order'}</button>
      </form>
      {error && <p role="alert">{error}</p>}
      {readError && <p role="alert">{readError} <button className="underline" onClick={refresh}>Retry</button></p>}
      {loading ? <p>Loading…</p> : !readError && rows.length === 0 && <p>No {view.toLowerCase()} yet.</p>}
      <ul className="divide-y divide-zinc-700">{rows.map(row => (
        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <div>{row.title}{row.projectId && <div className="text-xs text-zinc-400">{names.get(row.projectId)}</div>}</div>
          <select className={field} aria-label={'Status for ' + row.title} value={row.status} disabled={busy}
            onChange={e => void save(endpoint + '/' + (isProject ? 'projects' : 'orders') + '/' + row.id,
              'PATCH', { previous: row.status, status: e.target.value })}>
            {statuses.map(s => <option key={s}>{s}</option>)}
          </select>
        </li>
      ))}</ul>
    </section>
  );
}
