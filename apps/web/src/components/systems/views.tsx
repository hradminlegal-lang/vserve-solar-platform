import { Card, Chip } from '@vserve/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { day } from '@/lib/delivery/types';
import { SYSTEM_TYPE_LABEL } from '@/lib/quotes/types';
import { removeAssetAction } from '@/lib/systems/actions';
import {
  ASSET_KIND,
  CATEGORY,
  DOC_KIND,
  type RecordDoc,
  type SystemDetail,
  type Ticket,
  ticketStatus,
} from '@/lib/systems/types';
import { WARRANTY_NOTE, type WarrantyLine } from '@/lib/systems/warranty';
import { ActionForm } from '../services/action-form';
import { SubmitButton } from '../submit-button';

export const linkClass = 'inline-flex min-h-12 items-center underline underline-offset-4';

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <Card as="section" aria-labelledby={id} className="flex flex-col gap-2">
      <h2 id={id} className="text-lg font-bold">
        {title}
      </h2>
      {children}
    </Card>
  );
}
export function More({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details>
      <summary className="flex min-h-12 cursor-pointer items-center underline underline-offset-4">
        {label}
      </summary>
      {children}
    </details>
  );
}

export function SystemHeader({ s }: { s: SystemDetail }) {
  return (
    <header className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-2xl font-extrabold [overflow-wrap:anywhere]">{s.name}</h1>
        {s.source === 'owner_entered' ? (
          <Chip>Owner-entered</Chip>
        ) : (
          <Chip tone="good">Installed through VServe</Chip>
        )}
      </div>
      <p className="text-sm">
        {[
          s.kwp > 0 ? `${s.kwp} kWp` : null,
          s.systemType ? SYSTEM_TYPE_LABEL[s.systemType] : null,
          s.address,
          s.city,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      <p className="text-sm text-muted [overflow-wrap:anywhere]">
        Installed by {s.installer.name ?? 'an installer you did not name'}
        {s.installer.contact ? `, ${s.installer.contact}` : ''}
        {s.startedOn ? ` · running since ${day(s.startedOn)}` : ''}
        {s.installer.engineer
          ? ` · engineer: ${s.installer.engineer.name}, ${s.installer.engineer.type} No. ${s.installer.engineer.no}`
          : ''}
      </p>
    </header>
  );
}

export function AssetList({ s, back }: { s: SystemDetail; back: string }) {
  if (!s.assets.length) return <p className="text-sm text-muted">No equipment yet.</p>;
  return (
    <ul className="flex flex-col">
      {s.assets.map((a) => (
        <li key={a.id} className="border-t border-line py-2 text-sm [overflow-wrap:anywhere]">
          <p>
            <strong>{ASSET_KIND[a.kind]}:</strong> {a.item}
          </p>
          <p>
            Serial <span className="font-mono">{a.serial}</span>
            {a.replacedAt
              ? `, replaced ${day(a.replacedAt)}${a.replacedBy ? ` by ${a.replacedBy}` : ''}`
              : ''}
          </p>
          <p className="text-muted">
            {a.warrantyUntil
              ? `Warranty on paper until ${day(a.warrantyUntil)}`
              : 'No warranty date on file'}
            {a.supplier ? ` · from ${a.supplier}` : ''}
            {a.purchasedOn ? ` · ${day(a.purchasedOn)}` : ''}
          </p>
          {a.warning ? (
            <p className="font-bold text-bad">Check this serial number: {a.warning}</p>
          ) : null}
          {s.side === 'owner' && a.addedBy === 'owner' ? (
            <ActionForm
              action={removeAssetAction}
              hidden={{ assetId: a.id, back }}
              label={`Remove ${a.serial}`}
            >
              <SubmitButton variant="ghost">Remove {a.serial}</SubmitButton>
            </ActionForm>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

export function WarrantyList({
  lines,
  performance,
}: {
  lines: WarrantyLine[];
  performance?: string;
}) {
  return (
    <>
      <ul className="flex flex-col text-sm">
        {lines.map((l) => (
          <li
            key={l.label + l.until}
            className="flex flex-wrap justify-between gap-x-3 border-t border-line py-2"
          >
            <span className="[overflow-wrap:anywhere]">
              <strong>{l.label}</strong>
              <br />
              Ask: {l.holder}
            </span>
            <span>
              {l.state === 'not_on_file'
                ? 'Not on file'
                : l.state === 'ended'
                  ? `Ended ${day(l.until!)}`
                  : `Until ${day(l.until!)}`}
            </span>
          </li>
        ))}
      </ul>
      {performance ? <p className="text-sm">Panel performance: {performance}</p> : null}
      <p className="text-sm text-muted">{WARRANTY_NOTE}</p>
    </>
  );
}

export function DocList({ docs, urls }: { docs: RecordDoc[]; urls: Map<string, string> }) {
  if (!docs.length) return <p className="text-sm text-muted">No documents yet.</p>;
  return (
    <ul className="flex flex-col text-sm">
      {docs.map((d) => {
        const url = urls.get(d.id);
        return (
          <li key={d.id} className="border-t border-line [overflow-wrap:anywhere]">
            {url ? (
              <a href={url} target="_blank" rel="noreferrer" className={linkClass}>
                {DOC_KIND[d.kind]}: {d.name}
              </a>
            ) : (
              <span className="inline-flex min-h-12 items-center">
                {DOC_KIND[d.kind]}: {d.name}
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

const monthName = (m: string) =>
  new Date(`${m}T00:00:00Z`).toLocaleDateString('en-PH', {
    timeZone: 'UTC',
    month: 'short',
    year: 'numeric',
  });
export function ProductionTable({ s }: { s: SystemDetail }) {
  if (!s.production.length) return <p className="text-sm text-muted">No months yet.</p>;
  const started = s.startedOn?.endsWith('-01') ? null : s.startedOn?.slice(0, 7);
  return (
    <>
      <table className="w-full text-left text-sm">
        <caption className="sr-only">Energy made each month against the design</caption>
        <thead>
          <tr>
            <th scope="col">Month</th>
            <th scope="col">Made</th>
            <th scope="col">Expected</th>
            <th scope="col">Share</th>
          </tr>
        </thead>
        <tbody>
          {[...s.production].reverse().map((p) => {
            const e = s.expectedKwh?.[Number(p.month.slice(5, 7)) - 1];
            const part = p.month.slice(0, 7) === started;
            return (
              <tr key={p.month} className="border-t border-line">
                <th scope="row" className="py-2 font-normal">
                  {monthName(p.month)}
                </th>
                <td>{p.kwh.toLocaleString('en-PH')} kWh</td>
                <td>{e ? `${Math.round(e).toLocaleString('en-PH')} kWh` : 'Not on file'}</td>
                <td>{part ? 'Part month' : e ? `${Math.round((p.kwh / e) * 100)}%` : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {s.expectedKwh ? (
        <p className="text-sm text-muted">
          Expected is the design’s average for that month. Weather changes real months. Design
          estimate. Final design verified on site and signed by a licensed engineer.
        </p>
      ) : null}
    </>
  );
}

export function TicketList({ tickets }: { tickets: Ticket[] }) {
  if (!tickets.length) return <p className="text-sm text-muted">No service requests yet.</p>;
  return (
    <ul className="flex flex-col">
      {tickets.map((t) => (
        <li
          key={t.id}
          className="flex flex-wrap items-center justify-between gap-2 border-t border-line py-1"
        >
          <Link href={`/service-requests/${t.id}`} className={linkClass}>
            {CATEGORY[t.category]}, {day(t.createdAt)}
          </Link>
          <Chip tone={t.status === 'closed' ? 'neutral' : 'sun'}>{ticketStatus(t)}</Chip>
        </li>
      ))}
    </ul>
  );
}
