import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Boxes, CheckCircle2, ClipboardList, LineChart, Wrench } from 'lucide-react';

import TechOperationsPanel from './TechOperationsPanel';

const tileClass = "group flex h-24 w-24 flex-col items-center justify-center gap-1 border border-zinc-800 bg-zinc-900 text-zinc-400 transition-colors hover:border-zinc-500 hover:bg-zinc-800 hover:text-zinc-50";

const MODULES = [
  {
    label: 'Sales',
    to: '/sales/crm',
    Icon: LineChart
  },
  {
    label: 'Inventory',
    to: '/inventory',
    Icon: Boxes
  },
  {
    label: 'Purchasing',
    to: '/purchasing/purchase-requests',
    Icon: ClipboardList
  },
  {
    label: 'Approvals',
    to: '/engineer/approvals',
    Icon: CheckCircle2
  }
] as const;

export default function AdminHomePage() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();

  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-8 bg-zinc-950 px-6 py-12">
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
          {MODULES.map(({ label, to, Icon }) => (
            <button
              key={label}
              type="button"
              onClick={() => navigate(to)}
              title={label}
              aria-label={label}
              className={tileClass}
            >
              <Icon className="h-10 w-10" aria-hidden="true" />
              <span className="text-[10px] font-semibold uppercase tracking-wide">{label}</span>
            </button>
          ))}
          <button type="button" className={tileClass} aria-expanded={open} aria-controls="tech-operations"
            onClick={() => setOpen(previous => !previous)}>
            <Wrench className="h-10 w-10" aria-hidden="true" />
            <span className="text-[10px] font-semibold uppercase tracking-wide">Tech Operations</span>
          </button>
      </div>
      <div id="tech-operations" hidden={!open} className="w-full max-w-3xl">
        {open && <TechOperationsPanel />}
      </div>
    </div>
  );
}