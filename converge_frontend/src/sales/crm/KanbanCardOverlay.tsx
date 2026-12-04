import { ClientSummary } from './ClientFormModal';
import { CardBody } from './KanbanCard';
import { clientAccent } from './crmFormat';

interface KanbanCardOverlayProps {
  client: ClientSummary;
}

// The lifted card shown while dragging: the same body as KanbanCard, opaque,
// raised and slightly tilted so it reads as "in flight".
export default function KanbanCardOverlay({ client }: KanbanCardOverlayProps) {
  const picked = client.accentColor ? clientAccent(client.name, client.accentColor) : null;
  const accent = picked?.isExplicit ? picked : null;
  return (
    <div
      className="relative w-52 rotate-2 border border-zinc-700 bg-white px-2 py-1.5 shadow-[0_8px_20px_-6px_rgba(22,58,95,0.28)]"
      style={accent ? { backgroundImage: `linear-gradient(${accent.fillHover}, ${accent.fillHover})`, borderColor: accent.border } : undefined}
    >
      <CardBody client={client} />
    </div>
  );
}
