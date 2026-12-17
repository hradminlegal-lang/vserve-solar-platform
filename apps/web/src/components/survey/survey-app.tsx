'use client';

import { Button, Card, Checkbox, Chip, NumberInput, WarningBanner } from '@vserve/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  completeSurveyAction,
  saveSurveyAction,
  uploadSurveyPhotoAction,
} from '@/lib/survey/actions';
import {
  cleanValue,
  type Item,
  missingItems,
  PHOTO_LABELS,
  type PhotoItem,
  REQUIRED_PHOTOS,
  SECTIONS,
  type ShadingObject,
} from '@/lib/survey/checklist';
import { compressPhoto, IdbStore } from '@/lib/survey/idb';
import type { Snapshot } from '@/lib/survey/merge';
import type { Survey } from '@/lib/survey/service';
import {
  backoffSeconds,
  combine,
  type QueuedPhoto,
  recordChange,
  type SurveyServer,
  syncOnce,
} from '@/lib/survey/sync';
import { TextArea } from '../crm/lead/text-area';

const CACHE = 'vserve-survey-v1';
type SyncState = 'starting' | 'offline' | 'syncing' | 'saved' | 'error';

const isNetworkError = (e: unknown) =>
  !navigator.onLine || e instanceof TypeError || String(e).includes('fetch');

const server: SurveyServer = {
  async save(leadId, changes) {
    try {
      const r = await saveSurveyAction(leadId, changes);
      return r.ok
        ? { ok: true, snapshot: r.snapshot, status: r.status }
        : { ok: false, offline: false, message: r.message };
    } catch (e) {
      return { ok: false, offline: isNetworkError(e), message: 'No connection.' };
    }
  },
  async upload(p) {
    const f = new FormData();
    f.set('leadId', p.leadId);
    f.set('id', p.id);
    f.set('item', p.item);
    f.set('takenAt', p.takenAt);
    f.set('file', new File([p.blob], `${p.id}.jpg`, { type: 'image/jpeg' }));
    try {
      const r = await uploadSurveyPhotoAction(f);
      return r.ok ? { ok: true } : { ok: false, offline: false, message: r.message };
    } catch (e) {
      return { ok: false, offline: isNetworkError(e), message: 'No connection.' };
    }
  },
};

/** Saves this page and its app files on the phone so it opens without a connection. */
async function keepOffline() {
  // Only production builds: in development the app file names do not change between edits.
  if (
    process.env.NODE_ENV !== 'production' ||
    !('serviceWorker' in navigator) ||
    !('caches' in window)
  )
    return;
  try {
    await navigator.serviceWorker.register('/sw.js');
    const c = await caches.open(CACHE);
    const files = performance
      .getEntriesByType('resource')
      .map((e) => e.name)
      .filter(
        (u) =>
          new URL(u).origin === location.origin && new URL(u).pathname.startsWith('/_next/static/'),
      );
    await Promise.all([
      c.add(location.origin + location.pathname),
      ...files.map((u) => c.match(u).then((hit) => (hit ? undefined : c.add(u)))),
    ]);
  } catch {
    // Offline use is a bonus; the survey still works online without it.
  }
}

function useObjectUrls(photos: QueuedPhoto[]) {
  const urls = useMemo(
    () => new Map(photos.map((p) => [p.id, URL.createObjectURL(p.blob)])),
    [photos],
  );
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

export function SurveyApp({
  slug,
  leadId,
  leadName,
  initial,
  canEdit,
}: {
  slug: string;
  leadId: string;
  leadName: string;
  initial: Survey | null;
  canEdit: boolean;
}) {
  const store = useMemo(() => (typeof indexedDB === 'undefined' ? null : new IdbStore()), []);
  const base: Snapshot = useMemo(
    () => ({ values: initial?.values ?? {}, stamps: initial?.stamps ?? {} }),
    [initial],
  );
  const [values, setValues] = useState<Record<string, unknown>>(base.values);
  const [text, setText] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(0);
  const [queue, setQueue] = useState<QueuedPhoto[]>([]);
  // Photos sent during this visit (shown from the phone's copy until the page reloads).
  const [sent, setSent] = useState<{ id: string; item: PhotoItem; url: string }[]>([]);
  const [status, setStatus] = useState<'draft' | 'complete'>(initial?.status ?? 'draft');
  const [sync, setSync] = useState<SyncState>('starting');
  const [message, setMessage] = useState<string | null>(null);
  const [completing, setCompleting] = useState(false);
  const attempts = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const running = useRef(false);
  const urls = useObjectUrls(queue);

  const refresh = useCallback(async () => {
    if (!store) return;
    const d = await store.getDraft(leadId);
    setValues(combine(base, d).values);
    setPending(Object.keys(d?.pending ?? {}).length);
    setQueue(await store.queued(leadId));
  }, [store, leadId, base]);

  const runSync = useCallback(async () => {
    if (!store || running.current) return;
    if (!navigator.onLine) {
      setSync('offline');
      return;
    }
    running.current = true;
    setSync('syncing');
    try {
      const before = await store.queued(leadId);
      const r = await syncOnce(store, server, leadId, base);
      const after = new Set((await store.queued(leadId)).map((p) => p.id));
      const gone = before.filter((p) => !after.has(p.id));
      if (gone.length)
        setSent((prev) => [
          ...prev,
          ...gone.map((p) => ({
            id: p.id,
            item: p.item as PhotoItem,
            url: URL.createObjectURL(p.blob),
          })),
        ]);
      setValues(r.draft.values);
      setPending(Object.keys(r.draft.pending).length);
      setStatus(r.draft.status);
      setQueue(await store.queued(leadId));
      if (r.error) {
        attempts.current += 1;
        setSync(r.offline ? 'offline' : 'error');
        if (!r.offline) setMessage(r.error);
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => void runSync(), backoffSeconds(attempts.current) * 1000);
      } else {
        attempts.current = 0;
        setSync(r.photosLeft ? 'error' : 'saved');
      }
    } finally {
      running.current = false;
    }
  }, [store, leadId, base]);

  useEffect(() => {
    void keepOffline();
    void refresh().then(runSync);
    const on = () => void runSync();
    const off = () => setSync('offline');
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    const every = setInterval(on, 30_000);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      clearInterval(every);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [refresh, runSync]);

  const commit = async (item: Item, raw: unknown) => {
    const r = cleanValue(item, raw);
    if ('error' in r) {
      setErrors((e) => ({ ...e, [item.key]: r.error }));
      return;
    }
    setErrors(({ [item.key]: _gone, ...rest }) => (void _gone, rest));
    setValues((v) => ({ ...v, [item.key]: r.value ?? undefined }));
    if (!store) return;
    const d = await recordChange(store, leadId, item.key, r.value);
    setPending(Object.keys(d.pending).length);
    void runSync();
  };

  const addPhotos = async (item: PhotoItem, files: FileList | null) => {
    if (!store || !files) return;
    for (const file of Array.from(files)) {
      let blob: Blob;
      try {
        blob = await compressPhoto(file);
      } catch {
        setMessage(`Could not read ${file.name}. Try taking the photo again.`);
        continue;
      }
      await store.putPhoto({
        id: crypto.randomUUID(),
        leadId,
        item,
        blob,
        bytes: blob.size,
        takenAt: new Date().toISOString(),
        attempts: 0,
      });
    }
    setQueue(await store.queued(leadId));
    void runSync();
  };

  const serverPhotos = initial?.photos ?? [];
  const photoItems = [
    ...serverPhotos.map((p) => p.item),
    ...sent.map((p) => p.item),
    ...queue.map((q) => q.item),
  ];
  const missing = missingItems(values, photoItems);
  const waiting = pending + queue.length;

  const complete = async () => {
    setMessage(null);
    if (missing.length) return setMessage(`Still needed: ${missing.join(', ')}.`);
    if (!navigator.onLine)
      return setMessage(
        'You are offline. Complete the survey when you have a connection; everything is saved on this phone.',
      );
    setCompleting(true);
    await runSync();
    const left = store
      ? Object.keys((await store.getDraft(leadId))?.pending ?? {}).length +
        (await store.queued(leadId)).length
      : 0;
    if (left) {
      setCompleting(false);
      return setMessage('Some changes or photos have not been sent yet. Try again in a moment.');
    }
    const r = await completeSurveyAction(slug, leadId).catch(() => ({
      ok: false as const,
      message: 'No connection.',
    }));
    setCompleting(false);
    if (r.ok) setStatus('complete');
    else setMessage(r.message);
  };

  const badge =
    sync === 'offline'
      ? {
          tone: 'warn' as const,
          text: `Offline. ${waiting ? `${waiting} change${waiting === 1 ? '' : 's'} saved on this phone.` : 'Saved on this phone.'}`,
        }
      : sync === 'syncing' || sync === 'starting'
        ? { tone: 'neutral' as const, text: 'Saving…' }
        : sync === 'error'
          ? { tone: 'warn' as const, text: `${waiting} waiting to send. Will retry.` }
          : { tone: 'good' as const, text: 'All saved.' };

  const field = (item: Item) => {
    const v = values[item.key];
    const label = `${item.label}${item.required ? ' (required)' : ''}`;
    const disabled = !canEdit;
    switch (item.kind) {
      case 'choice':
        return (
          <fieldset key={item.key} className="flex flex-col gap-1">
            <legend className="mb-1 text-sm font-bold">{label}</legend>
            {item.options!.map((o) => (
              <label
                key={o.value}
                className="flex min-h-12 items-center gap-3 rounded-[10px] border border-line px-3"
              >
                <input
                  type="radio"
                  name={item.key}
                  value={o.value}
                  checked={v === o.value}
                  disabled={disabled}
                  onChange={() => void commit(item, o.value)}
                  className="size-5"
                />
                {o.label}
              </label>
            ))}
            {errors[item.key] ? (
              <p className="text-xs font-bold text-bad">{errors[item.key]}</p>
            ) : null}
          </fieldset>
        );
      case 'number':
        return (
          <NumberInput
            key={item.key}
            label={label}
            unit={item.unit}
            step="any"
            inputMode="decimal"
            disabled={disabled}
            value={text[item.key] ?? (v === undefined || v === null ? '' : String(v))}
            onChange={(e) => setText((t) => ({ ...t, [item.key]: e.target.value }))}
            onBlur={(e) => void commit(item, e.target.value)}
            error={errors[item.key]}
          />
        );
      case 'text':
        return (
          <TextArea
            key={item.key}
            label={label}
            help={item.help}
            rows={2}
            disabled={disabled}
            value={text[item.key] ?? (typeof v === 'string' ? v : '')}
            onChange={(e) => setText((t) => ({ ...t, [item.key]: e.target.value }))}
            onBlur={(e) => void commit(item, e.target.value.trim())}
            error={errors[item.key]}
          />
        );
      case 'check':
        return (
          <div key={item.key}>
            <Checkbox
              label={item.label}
              checked={v === true}
              disabled={disabled}
              onChange={(e) => void commit(item, e.target.checked)}
            />
            {item.help ? <p className="mt-1 text-xs text-muted">{item.help}</p> : null}
          </div>
        );
      case 'shading': {
        const list = (Array.isArray(v) ? v : []) as ShadingObject[];
        const set = (next: ShadingObject[]) => void commit(item, next);
        return (
          <fieldset key={item.key} className="flex flex-col gap-2">
            <legend className="mb-1 text-sm font-bold">{item.label}</legend>
            {item.help ? <p className="text-xs text-muted">{item.help}</p> : null}
            {list.map((o, i) => (
              <div key={i} className="grid grid-cols-[1fr_7rem_auto] items-end gap-2">
                <label className="flex flex-col gap-1 text-sm">
                  What
                  <input
                    defaultValue={o.what}
                    disabled={disabled}
                    onBlur={(e) =>
                      set(list.map((x, j) => (j === i ? { ...x, what: e.target.value } : x)))
                    }
                    className="min-h-12 rounded-lg border border-line bg-bg px-3 text-base"
                  />
                </label>
                <label className="flex flex-col gap-1 text-sm">
                  Height (m)
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    defaultValue={o.heightM ?? ''}
                    disabled={disabled}
                    onBlur={(e) =>
                      set(
                        list.map((x, j) =>
                          j === i
                            ? {
                                ...x,
                                heightM: e.target.value === '' ? null : Number(e.target.value),
                              }
                            : x,
                        ),
                      )
                    }
                    className="min-h-12 rounded-lg border border-line bg-bg px-3 text-base"
                  />
                </label>
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => set(list.filter((_, j) => j !== i))}
                  className="min-h-12 px-3 text-sm font-bold text-bad underline"
                  aria-label={`Remove ${o.what || 'shading object'}`}
                >
                  Remove
                </button>
              </div>
            ))}
            {canEdit && list.length < 20 ? (
              <Button
                variant="secondary"
                onClick={() => set([...list, { what: 'Object', heightM: null }])}
              >
                Add a shading object
              </Button>
            ) : null}
          </fieldset>
        );
      }
    }
  };

  const photoBlock = (p: PhotoItem) => {
    const saved = [
      ...serverPhotos.filter((x) => x.item === p),
      ...sent.filter((x) => x.item === p && !serverPhotos.some((y) => y.id === x.id)),
    ];
    const local = queue.filter((x) => x.item === p);
    const required = REQUIRED_PHOTOS.includes(p);
    const inputId = `photo-${p}`;
    return (
      <div key={p} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-sm font-bold">
            Photo: {PHOTO_LABELS[p]}
            {required ? ' (required)' : ''}
          </span>
          {saved.length + local.length ? (
            <Chip tone="good">{saved.length + local.length} taken</Chip>
          ) : null}
        </div>
        <ul className="flex flex-wrap gap-2" aria-label={`Photos: ${PHOTO_LABELS[p]}`}>
          {saved.map((x) => (
            <li key={x.id}>
              {x.url ? (
                // eslint-disable-next-line @next/next/no-img-element -- small thumbnails of already-shrunk photos
                <img
                  src={x.url}
                  alt={`${PHOTO_LABELS[p]}, sent`}
                  className="size-20 rounded-lg object-cover"
                />
              ) : null}
            </li>
          ))}
          {local.map((x) => (
            <li key={x.id} className="relative">
              {/* eslint-disable-next-line @next/next/no-img-element -- photo still on the phone (blob: URL) */}
              <img
                src={urls.get(x.id)}
                alt={`${PHOTO_LABELS[p]}, waiting to send`}
                className="size-20 rounded-lg object-cover opacity-80"
              />
              <span className="absolute bottom-0 left-0 rounded-bl-lg rounded-tr-lg bg-surface px-1 text-xs">
                Waiting
              </span>
            </li>
          ))}
        </ul>
        {canEdit ? (
          <label
            htmlFor={inputId}
            className="inline-flex min-h-12 w-fit cursor-pointer items-center rounded-[10px] border border-line bg-surface px-4 font-bold"
          >
            Take or add photo
            <input
              id={inputId}
              type="file"
              accept="image/*"
              capture="environment"
              multiple
              className="sr-only"
              aria-label={`Add photo: ${PHOTO_LABELS[p]}`}
              onChange={(e) => {
                void addPhotos(p, e.target.files);
                e.target.value = '';
              }}
            />
          </label>
        ) : null}
      </div>
    );
  };

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-4">
      <header className="flex flex-col gap-2">
        <h1 className="font-display text-2xl font-extrabold">Site survey: {leadName}</h1>
        <div className="flex flex-wrap items-center gap-2" role="status" aria-live="polite">
          <Chip tone={badge.tone}>{badge.text}</Chip>
          {status === 'complete' ? <Chip tone="good">Completed</Chip> : null}
        </div>
        <p className="text-sm text-muted">
          Open this page once with a connection; after that it works offline on this phone.
        </p>
        {!canEdit ? (
          <WarningBanner title="View only">Viewers cannot change surveys.</WarningBanner>
        ) : null}
      </header>

      {SECTIONS.map((s) => (
        <Card as="section" key={s.title} className="flex flex-col gap-4" aria-label={s.title}>
          <h2 className="text-lg font-bold">{s.title}</h2>
          {s.items.map(field)}
          {s.photos.map(photoBlock)}
        </Card>
      ))}

      {canEdit ? (
        <Card as="section" className="flex flex-col gap-3" aria-label="Finish">
          <h2 className="text-lg font-bold">Finish</h2>
          {missing.length ? (
            <div>
              <p className="text-sm font-bold">Still needed before Complete:</p>
              <ul className="list-disc pl-5 text-sm">
                {missing.map((m) => (
                  <li key={m}>{m}</li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="text-sm">Every required item is done.</p>
          )}
          {message ? <WarningBanner tone="bad" title={message} /> : null}
          <Button onClick={complete} loading={completing} disabled={missing.length > 0}>
            {status === 'complete' ? 'Complete again with changes' : 'Complete survey'}
          </Button>
        </Card>
      ) : null}
    </div>
  );
}
