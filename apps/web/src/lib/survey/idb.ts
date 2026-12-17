/** IndexedDB copy of survey drafts and the photo queue, kept on the phone. Browser only. */
import type { Draft, QueuedPhoto, SurveyStore } from './sync';

const DB = 'vserve-survey';
const VERSION = 1;

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('drafts')) db.createObjectStore('drafts');
      if (!db.objectStoreNames.contains('photos'))
        db.createObjectStore('photos', { keyPath: 'id' }).createIndex('lead', 'leadId');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function run<T>(
  store: string,
  mode: IDBTransactionMode,
  fn: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return open().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        tx.oncomplete = () => {
          db.close();
          resolve(req.result);
        };
        tx.onerror = () => {
          db.close();
          reject(tx.error);
        };
      }),
  );
}

export class IdbStore implements SurveyStore {
  getDraft(leadId: string) {
    return run<Draft | undefined>('drafts', 'readonly', (s) => s.get(leadId)).then(
      (d) => d ?? null,
    );
  }
  putDraft(leadId: string, d: Draft) {
    return run('drafts', 'readwrite', (s) => s.put(d, leadId)).then(() => undefined);
  }
  queued(leadId: string) {
    return run<QueuedPhoto[]>('photos', 'readonly', (s) => s.index('lead').getAll(leadId));
  }
  putPhoto(p: QueuedPhoto) {
    return run('photos', 'readwrite', (s) => s.put(p)).then(() => undefined);
  }
  removePhoto(id: string) {
    return run('photos', 'readwrite', (s) => s.delete(id)).then(() => undefined);
  }
}

/** Shrinks a camera photo to at most 1600 px on the long side, as JPEG. */
export async function compressPhoto(file: Blob, max = 1600, quality = 0.8): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const w = Math.max(1, Math.round(bitmap.width * scale));
  const h = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('compress failed'))),
      'image/jpeg',
      quality,
    ),
  );
}
