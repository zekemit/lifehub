/** web/src/lib/pushKey.ts — the VAPID public key arrives as base64url text; the Push API wants bytes. Pure, so it is tested without a browser. */

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(value.length / 4) * 4, '=');
  const raw = atob(padded);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

/** Files the statement uploader accepts: CSV, or statement text already extracted from a PDF. A binary PDF is refused by the Worker (415). */
export function statementFileProblem(name: string, size: number, head?: string): string | null {
  const lower = name.toLowerCase();
  if (size === 0) return 'That file is empty.';
  if (size > 25 * 1024 * 1024) return 'Files may be at most 25 MB.';
  if (head !== undefined && head.startsWith('%PDF-')) return 'That is a PDF. Export a CSV from your bank or Monarch, or paste the statement text into a .txt file.';
  if (!lower.endsWith('.csv') && !lower.endsWith('.txt')) return 'Upload a .csv export, or a .txt file with the statement text.';
  return null;
}
