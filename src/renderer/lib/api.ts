import type { ApiIn, ApiName } from '@shared/api';
import type { ApiHandlers } from '../../main/ipc';

type Out<K extends ApiName> = Awaited<ReturnType<ApiHandlers[K]>>;
interface Bridge { invoke(name: string, arg?: unknown): Promise<{ ok: true; value: unknown } | { ok: false; error: string }>; on(event: string, cb: (v: never) => void): () => void; pathForFile(f: File): string }
declare global { interface Window { mayou: Bridge } }

export async function api<K extends ApiName>(name: K, ...a: undefined extends ApiIn<K> ? [ApiIn<K>?] : [ApiIn<K>]): Promise<Out<K>> {
  const r = await window.mayou.invoke(name, a[0]);
  if (!r.ok) throw new Error(r.error);
  return r.value as Out<K>;
}
export const on = <T,>(event: string, cb: (v: T) => void): (() => void) => window.mayou.on(event, cb as (v: never) => void);
export type { Out };
