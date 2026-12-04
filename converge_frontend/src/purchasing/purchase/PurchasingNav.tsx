import { useLocation, useNavigate } from 'react-router-dom';

/* The purchasing department's sections, as a tab row at the top of every
   purchasing page — the counterpart of Odoo Purchase's top menu (Orders,
   Products, Reporting, Configuration). Same look as the CRM's section tabs:
   uppercase, the current one underlined in orange. */
const SECTIONS = [
  { label: 'Requests', to: '/purchasing/purchase-requests' },
  { label: 'Purchase Orders', to: '/purchasing/purchase-orders' },
  { label: 'Vendor Bills', to: '/purchasing/bills' },
  { label: 'Vendors', to: '/purchasing/suppliers' },
  { label: 'Reporting', to: '/purchasing/reporting' },
  { label: 'Sales Orders', to: '/purchasing/orders' }
];

export default function PurchasingNav({ className = '' }: { className?: string }) {
  const navigate = useNavigate();
  const { pathname } = useLocation();

  return (
    <nav className={`flex items-end gap-5 overflow-x-auto ${className}`} aria-label="Purchasing sections">
      {SECTIONS.map((s) => {
        const active = pathname === s.to || pathname.startsWith(`${s.to}/`);
        return (
          <button
            key={s.to}
            type="button"
            onClick={() => navigate(s.to)}
            aria-current={active ? 'page' : undefined}
            className={`-mb-px shrink-0 border-b-2 px-0.5 pb-2 text-[12px] font-bold uppercase tracking-[0.1em] transition-colors duration-150 ${
              active ? 'border-orange-500 text-zinc-50' : 'border-transparent text-zinc-400 hover:text-zinc-50'
            }`}
          >
            {s.label}
          </button>
        );
      })}
    </nav>
  );
}
