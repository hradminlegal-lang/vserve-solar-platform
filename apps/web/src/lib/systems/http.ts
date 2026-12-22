import { getSystemService } from './service';
import { zip, type ZipEntry } from './zip';

const PRIVATE = { 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex' };
export const htmlResponse = (html: string) =>
  new Response(html, { headers: { ...PRIVATE, 'content-type': 'text/html; charset=utf-8' } });
export const missing = () => new Response('Not found', { status: 404, headers: PRIVATE });

/** Streams the ZIP, so a record with many photos does not hit the host's response size limit. */
export function zipResponse(entries: AsyncIterable<ZipEntry>, name: string) {
  const it = zip(entries);
  const body = new ReadableStream<Uint8Array>({
    async pull(c) {
      const { done, value } = await it.next();
      if (done) c.close();
      else c.enqueue(value);
    },
    async cancel() {
      await it.return(undefined);
    },
  });
  return new Response(body, {
    headers: {
      ...PRIVATE,
      'content-type': 'application/zip',
      'content-disposition': `attachment; filename="${name}"`,
    },
  });
}
export const loader = () => {
  const svc = getSystemService()!;
  return (d: Parameters<typeof svc.download>[0]) => svc.download(d).catch(() => null);
};
