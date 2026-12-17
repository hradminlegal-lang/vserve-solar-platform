/**
 * The phone side of the survey: a local store (IndexedDB in the browser, memory in tests) and a
 * sync step that sends field changes, then queued photos. Photos leave the queue only after the
 * server confirms them, so none are lost when the connection drops.
 */
import { applyChanges, type Change, type Snapshot, stillPending } from './merge';

export interface Draft extends Snapshot {
  pending: Record<string, Change>;
  status: 'draft' | 'complete';
}
export interface QueuedPhoto {
  id: string;
  leadId: string;
  item: string;
  blob: Blob;
  bytes: number;
  takenAt: string;
  attempts: number;
  lastError?: string;
}
export interface SurveyStore {
  getDraft(leadId: string): Promise<Draft | null>;
  putDraft(leadId: string, d: Draft): Promise<void>;
  queued(leadId: string): Promise<QueuedPhoto[]>;
  putPhoto(p: QueuedPhoto): Promise<void>;
  removePhoto(id: string): Promise<void>;
}
export interface SurveyServer {
  save(
    leadId: string,
    changes: Record<string, Change>,
  ): Promise<
    | { ok: true; snapshot: Snapshot; status: 'draft' | 'complete' }
    | { ok: false; offline: boolean; message: string }
  >;
  upload(p: QueuedPhoto): Promise<{ ok: true } | { ok: false; offline: boolean; message: string }>;
}

/** Records one field change on the phone. */
export async function recordChange(
  store: SurveyStore,
  leadId: string,
  key: string,
  v: unknown,
  now = new Date(),
): Promise<Draft> {
  const d = (await store.getDraft(leadId)) ?? {
    values: {},
    stamps: {},
    pending: {},
    status: 'draft' as const,
  };
  const change = { v, at: now.toISOString() };
  const next = applyChanges(d, { [key]: change });
  const out: Draft = { ...next, pending: { ...d.pending, [key]: change }, status: d.status };
  await store.putDraft(leadId, out);
  return out;
}

/** Combines what the server has with what the phone still has to send. */
export function combine(server: Snapshot, local: Draft | null): Snapshot {
  return local ? applyChanges(server, local.pending) : server;
}

export interface SyncResult {
  draft: Draft;
  photosLeft: number;
  offline: boolean;
  error?: string;
}

export async function syncOnce(
  store: SurveyStore,
  server: SurveyServer,
  leadId: string,
  base: Snapshot,
): Promise<SyncResult> {
  let d: Draft = (await store.getDraft(leadId)) ?? { ...base, pending: {}, status: 'draft' };
  // 1. Field changes.
  const sent = d.pending;
  const res = await server.save(leadId, sent);
  if (!res.ok)
    return {
      draft: d,
      photosLeft: (await store.queued(leadId)).length,
      offline: res.offline,
      error: res.message,
    };
  // Changes made while the request was out stay pending.
  const latest = (await store.getDraft(leadId)) ?? d;
  const pending = stillPending(latest.pending, res.snapshot);
  d = { ...applyChanges(res.snapshot, pending), pending, status: res.status };
  await store.putDraft(leadId, d);

  // 2. Photos, oldest first. Stop at the first connection problem.
  for (const p of (await store.queued(leadId)).sort((a, b) => a.takenAt.localeCompare(b.takenAt))) {
    const up = await server.upload(p);
    if (up.ok) {
      await store.removePhoto(p.id);
      continue;
    }
    await store.putPhoto({ ...p, attempts: p.attempts + 1, lastError: up.message });
    if (up.offline)
      return {
        draft: d,
        photosLeft: (await store.queued(leadId)).length,
        offline: true,
        error: up.message,
      };
  }
  return { draft: d, photosLeft: (await store.queued(leadId)).length, offline: false };
}

/** Seconds to wait before the next try: 2, 4, 8 … up to 5 minutes. */
export const backoffSeconds = (attempt: number) => Math.min(300, 2 ** Math.max(1, attempt));

export class MemoryStore implements SurveyStore {
  drafts = new Map<string, Draft>();
  photos = new Map<string, QueuedPhoto>();
  async getDraft(id: string) {
    const d = this.drafts.get(id);
    return d ? structuredClone(d) : null;
  }
  async putDraft(id: string, d: Draft) {
    this.drafts.set(id, structuredClone(d));
  }
  async queued(leadId: string) {
    return [...this.photos.values()].filter((p) => p.leadId === leadId);
  }
  async putPhoto(p: QueuedPhoto) {
    this.photos.set(p.id, p);
  }
  async removePhoto(id: string) {
    this.photos.delete(id);
  }
}
