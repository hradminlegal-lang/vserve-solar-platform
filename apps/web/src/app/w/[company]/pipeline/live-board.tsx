'use client';

import { Button, Chip, KanbanBoard, type KanbanCard, Select, Sheet, useToast } from '@vserve/ui';
import Link from 'next/link';
import { useOptimistic, useState, useTransition } from 'react';
import { moveLeadAction } from '@/lib/crm/actions';
import { LOST_LABELS, LOST_REASONS } from '@/lib/crm/stages';

/** What the server already worked out for each card (overdue, score band, labels). */
export interface CardData {
  id: string;
  stage: string;
  name: string;
  place: string | null;
  detail: string | null;
  band: { text: string; tone: 'good' | 'sun' | 'neutral' } | null;
  overdueText: string | null;
  source: string;
  assignee: string | null;
}

export function LiveBoard({
  slug,
  columns,
  leads,
  canMove,
}: {
  slug: string;
  columns: { id: string; title: string }[];
  leads: CardData[];
  canMove: boolean;
}) {
  const toast = useToast();
  const [pending, start] = useTransition();
  const [optimistic, applyMove] = useOptimistic(leads, (state, m: { id: string; stage: string }) =>
    state.map((l) => (l.id === m.id ? { ...l, stage: m.stage, overdueText: null } : l)),
  );
  const [lost, setLost] = useState<{ id: string; name: string } | null>(null);
  const [reason, setReason] = useState<string>('price');
  const [note, setNote] = useState('');

  const move = (
    id: string,
    stage: string,
    lostReason: string | null = null,
    n: string | null = null,
  ) => {
    if (!canMove) {
      toast('Only the owner, an admin or sales can move leads.', 'bad');
      return;
    }
    start(async () => {
      applyMove({ id, stage });
      const res = await moveLeadAction({ slug, leadId: id, stage, lostReason, note: n });
      if (!res.ok) toast(res.message ?? 'Could not move the lead.', 'bad');
    });
  };

  const cards: KanbanCard[] = optimistic.map((l) => ({
    id: l.id,
    columnId: l.stage,
    title: l.name,
    titleNode: (
      <Link href={`/w/${slug}/leads/${l.id}`} className="underline underline-offset-4">
        {l.name}
      </Link>
    ),
    overdue: Boolean(l.overdueText),
    content: (
      <>
        <span>{[l.place, l.detail].filter(Boolean).join(' · ')}</span>
        <span className="flex flex-wrap gap-1">
          {l.overdueText ? <Chip tone="bad">{l.overdueText}</Chip> : null}
          {l.band ? <Chip tone={l.band.tone}>{l.band.text}</Chip> : null}
          <Chip tone="neutral">{l.source}</Chip>
        </span>
        {l.assignee ? <span>Assigned: {l.assignee}</span> : null}
      </>
    ),
  }));

  return (
    <>
      <p role="status" className="sr-only">
        {pending ? 'Moving lead' : ''}
      </p>
      <KanbanBoard
        label="Pipeline"
        columns={columns}
        cards={cards}
        cardHeight={164}
        onMove={(id, to) => {
          const lead = optimistic.find((l) => l.id === id);
          if (!lead || lead.stage === to) return;
          if (to === 'lost') {
            setLost({ id, name: lead.name });
            return;
          }
          move(id, to);
        }}
      />
      <Sheet
        open={lost !== null}
        onClose={() => setLost(null)}
        title={`Why was ${lost?.name ?? 'this lead'} lost?`}
      >
        <form
          className="flex flex-col gap-3 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            if (lost) move(lost.id, 'lost', reason, note);
            setLost(null);
            setNote('');
          }}
        >
          <Select
            label="Reason"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            options={LOST_REASONS.map((r) => ({ value: r, label: LOST_LABELS[r] }))}
          />
          <label className="flex flex-col gap-1">
            <span className="text-sm text-muted">Note (optional)</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              className="rounded-lg border border-line bg-bg p-3 text-base"
            />
          </label>
          <Button type="submit">Mark as lost</Button>
        </form>
      </Sheet>
    </>
  );
}
