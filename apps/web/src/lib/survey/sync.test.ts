import { describe, expect, it } from 'vitest';
import { cleanValue, ITEMS, missingItems, REQUIRED_FIELDS, REQUIRED_PHOTOS } from './checklist';
import { applyChanges, type Change, type Snapshot } from './merge';
import {
  backoffSeconds,
  combine,
  MemoryStore,
  type QueuedPhoto,
  recordChange,
  type SurveyServer,
  syncOnce,
} from './sync';

/** A server that behaves like save_survey / add_survey_photo, and can be switched offline. */
function fakeServer() {
  let snap: Snapshot = { values: {}, stamps: {} };
  const photos = new Map<string, number>();
  const state = { online: true, failNextUpload: false };
  const server: SurveyServer = {
    async save(_lead, changes: Record<string, Change>) {
      if (!state.online) return { ok: false, offline: true, message: 'offline' };
      snap = applyChanges(snap, changes);
      return { ok: true, snapshot: structuredClone(snap), status: 'draft' };
    },
    async upload(p) {
      if (!state.online) return { ok: false, offline: true, message: 'offline' };
      if (state.failNextUpload) {
        state.failNextUpload = false;
        return { ok: false, offline: true, message: 'connection dropped' };
      }
      photos.set(p.id, (photos.get(p.id) ?? 0) + 1);
      return { ok: true };
    },
  };
  return { server, state, photos, snap: () => snap };
}
const photo = (id: string, item = 'roof', at = '2026-12-01T01:00:00Z'): QueuedPhoto => ({
  id,
  leadId: 'L',
  item,
  blob: new Blob(['x']),
  bytes: 1,
  takenAt: at,
  attempts: 0,
});

describe('offline survey', () => {
  it('a survey done offline syncs later with nothing lost', async () => {
    const store = new MemoryStore();
    const { server, state, photos, snap } = fakeServer();
    state.online = false;
    await recordChange(store, 'L', 'roof_material', 'metal', new Date('2026-12-01T01:00:00Z'));
    await recordChange(store, 'L', 'roof_length_m', 8.5, new Date('2026-12-01T01:01:00Z'));
    await store.putPhoto(photo('p1'));
    await store.putPhoto(photo('p2', 'meter', '2026-12-01T01:02:00Z'));
    const off = await syncOnce(store, server, 'L', { values: {}, stamps: {} });
    expect(off).toMatchObject({ offline: true, photosLeft: 2 });
    expect(Object.keys(off.draft.pending)).toEqual(['roof_material', 'roof_length_m']);

    state.online = true;
    const on = await syncOnce(store, server, 'L', { values: {}, stamps: {} });
    expect(on).toMatchObject({ offline: false, photosLeft: 0 });
    expect(on.draft.pending).toEqual({});
    expect(snap().values).toEqual({ roof_material: 'metal', roof_length_m: 8.5 });
    expect([...photos.keys()]).toEqual(['p1', 'p2']);
  });

  it('a photo whose upload drops stays queued and is sent once on the next try', async () => {
    const store = new MemoryStore();
    const { server, state, photos } = fakeServer();
    await store.putPhoto(photo('p1'));
    state.failNextUpload = true;
    const r1 = await syncOnce(store, server, 'L', { values: {}, stamps: {} });
    expect(r1.photosLeft).toBe(1);
    expect((await store.queued('L'))[0]!.attempts).toBe(1);
    await syncOnce(store, server, 'L', { values: {}, stamps: {} });
    expect(await store.queued('L')).toHaveLength(0);
    expect(photos.get('p1')).toBe(1);
  });

  it('last write wins per field between two phones', async () => {
    const { server, snap } = fakeServer();
    const a = new MemoryStore();
    const b = new MemoryStore();
    await recordChange(a, 'L', 'roof_material', 'metal', new Date('2026-12-01T02:00:00Z'));
    await recordChange(b, 'L', 'roof_material', 'tile', new Date('2026-12-01T01:00:00Z'));
    await recordChange(b, 'L', 'inverter_location', 'garage', new Date('2026-12-01T01:00:00Z'));
    await syncOnce(a, server, 'L', { values: {}, stamps: {} });
    const rb = await syncOnce(b, server, 'L', { values: {}, stamps: {} });
    expect(snap().values).toEqual({ roof_material: 'metal', inverter_location: 'garage' });
    expect(rb.draft.values).toEqual({ roof_material: 'metal', inverter_location: 'garage' });
  });

  it('pending local changes show over an older server copy', () => {
    const merged = combine(
      { values: { roof_material: 'tile' }, stamps: { roof_material: '2026-12-01T01:00:00Z' } },
      {
        values: {},
        stamps: {},
        status: 'draft',
        pending: { roof_material: { v: 'metal', at: '2026-12-01T02:00:00Z' } },
      },
    );
    expect(merged.values.roof_material).toBe('metal');
  });

  it('backs off up to five minutes', () => {
    expect([0, 1, 3, 20].map(backoffSeconds)).toEqual([2, 2, 8, 300]);
  });
});

describe('checklist', () => {
  it('matches the database lists of required items', () => {
    expect(REQUIRED_FIELDS).toEqual([
      'roof_material',
      'roof_condition',
      'roof_access',
      'roof_length_m',
      'roof_width_m',
      'main_panel_rating_a',
      'main_panel_free_slots',
      'meter_type',
      'inverter_location',
      'cable_route_m',
    ]);
    expect(REQUIRED_PHOTOS).toEqual(['roof', 'main_breaker', 'meter']);
  });
  it('lists what is missing', () => {
    expect(missingItems({ roof_material: 'metal' }, ['roof'])).toContain('Photo: Utility meter');
    expect(missingItems({ roof_material: 'metal' }, ['roof'])).not.toContain('Roof material');
  });
  it('checks values', () => {
    const num = ITEMS.find((i) => i.key === 'main_panel_rating_a')!;
    expect(cleanValue(num, '60')).toEqual({ value: 60 });
    expect(cleanValue(num, '60.5')).toEqual({ error: 'Enter a whole number.' });
    expect(cleanValue(num, '-1')).toHaveProperty('error');
    const shade = ITEMS.find((i) => i.key === 'shading')!;
    expect(
      cleanValue(shade, [
        { what: 'Mango tree', heightM: '4' },
        { what: '', heightM: null },
      ]),
    ).toEqual({
      value: [{ what: 'Mango tree', heightM: 4 }],
    });
    expect(cleanValue(ITEMS.find((i) => i.key === 'meter_type')!, 'solar')).toHaveProperty('error');
  });
});
