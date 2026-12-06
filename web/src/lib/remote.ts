/** web/src/lib/remote.ts — the three states every network-backed view has, as data (so a view can be rendered in any of them in a test). */

export type Remote<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; data: T };

export const loading = <T,>(): Remote<T> => ({ status: 'loading' });
export const failed = <T,>(err: unknown): Remote<T> => ({ status: 'error', message: err instanceof Error && err.message !== '' ? err.message : 'Something went wrong. Try again.' });
export const ready = <T,>(data: T): Remote<T> => ({ status: 'ready', data });
