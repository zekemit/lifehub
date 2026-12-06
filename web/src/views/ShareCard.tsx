import { useState } from 'react';
import { useApp, brandOf } from '../app/context';
import { Alert, Button, Card } from '../components/ui';
import { ApiError, SHARE_CARD_URL } from '../lib/api';

/** Draws the SVG on a canvas so it can be shared or saved as a PNG (messaging apps do not take SVG). */
async function svgToPng(svgText: string, width: number, height: number): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml' }));
  try {
    const img = new Image();
    img.decoding = 'async';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('The card could not be drawn.'));
      img.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx === null) throw new Error('The card could not be drawn.');
    ctx.drawImage(img, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('The card could not be saved.'))), 'image/png'));
  } finally {
    URL.revokeObjectURL(url);
  }
}

function saveBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** The zero-PII achievement card (two bucketed numbers and the product name), with native share and download. */
export function ShareCard() {
  const { api, meta } = useApp();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'share' | 'download' | null>(null);
  const brand = brandOf(meta);

  const load = async (): Promise<{ svg: string; png: Blob }> => {
    const svg = await api.shareCardSvg();
    return { svg, png: await svgToPng(svg, 1200, 630) };
  };

  const download = async (): Promise<void> => {
    setBusy('download');
    setError(null);
    try {
      const { svg, png } = await load().catch(async (err: unknown) => {
        // if the canvas cannot draw it, the SVG itself is still a valid image to keep
        if (err instanceof ApiError) throw err;
        return { svg: await api.shareCardSvg(), png: null as unknown as Blob };
      });
      if (png) saveBlob(png, 'achievement-card.png');
      else saveBlob(new Blob([svg], { type: 'image/svg+xml' }), 'achievement-card.svg');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The card could not be saved.');
    } finally {
      setBusy(null);
    }
  };

  const share = async (): Promise<void> => {
    setBusy('share');
    setError(null);
    try {
      const { png } = await load();
      const file = new File([png], 'achievement-card.png', { type: 'image/png' });
      if (typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: brand });
      } else if (typeof navigator.share === 'function') {
        await navigator.share({ title: brand, text: `Look what ${brand} found for me.` });
      } else {
        saveBlob(png, 'achievement-card.png');
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) setError(err instanceof Error ? err.message : 'Sharing did not work. Try Download instead.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-base font-bold">Share your win</h2>
      <img src={SHARE_CARD_URL} alt="Your achievement card: money recovered, rounded down to the nearest $100, and the number of documents filed" className="w-full rounded-xl ring-1 ring-slate-200 dark:ring-slate-700" width={1200} height={630} />
      <p className="text-xs text-slate-500">The card shows only a rounded total and a count. No merchants, cards, dates or names.</p>
      {error ? <Alert tone="error">{error}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        <Button className="flex-1" busy={busy === 'share'} disabled={busy !== null} onClick={() => void share()}>Share</Button>
        <Button variant="secondary" busy={busy === 'download'} disabled={busy !== null} onClick={() => void download()}>Download image</Button>
      </div>
    </Card>
  );
}
