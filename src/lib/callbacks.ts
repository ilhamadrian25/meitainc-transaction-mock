import { render } from "./template";
import type { RequestContext, RuleCallback } from "./types";

const MAX_DELAY_MS = 10 * 60_000;

export interface CallbackLogEntry {
  at: string;
  ruleId: string;
  method: string;
  url: string;
  status: number | null;
  error?: string;
}

const LOG_LIMIT = 100;
const callbackLog: CallbackLogEntry[] = [];

export function readCallbackLog(): CallbackLogEntry[] {
  return callbackLog;
}

function push(entry: CallbackLogEntry) {
  callbackLog.unshift(entry);
  if (callbackLog.length > LOG_LIMIT) callbackLog.length = LOG_LIMIT;
}

/**
 * Render callbacks now (so they capture the original request) and fire each
 * after its delay. Fire-and-forget: the mock response is never held up.
 */
export function scheduleCallbacks(ruleId: string, callbacks: RuleCallback[] | undefined, ctx: RequestContext): void {
  if (!callbacks?.length) return;
  for (const cb of callbacks) {
    const rendered = render(cb, ctx);
    const method = (rendered.method ?? "POST").toUpperCase();
    const delay = Math.min(Math.max(Number(rendered.delayMs ?? 5000), 0), MAX_DELAY_MS);
    setTimeout(async () => {
      const hasBody = rendered.body !== undefined && method !== "GET" && method !== "HEAD";
      try {
        const res = await fetch(rendered.url, {
          method,
          headers: { ...(hasBody ? { "content-type": "application/json" } : {}), ...(rendered.headers ?? {}) },
          body: hasBody ? JSON.stringify(rendered.body) : undefined,
          signal: AbortSignal.timeout(15_000),
        });
        push({ at: new Date().toISOString(), ruleId, method, url: rendered.url, status: res.status });
        console.log(`[mock-callback] ${ruleId} ${method} ${rendered.url} -> ${res.status}`);
      } catch (err) {
        push({ at: new Date().toISOString(), ruleId, method, url: rendered.url, status: null, error: (err as Error).message });
        console.error(`[mock-callback] ${ruleId} ${method} ${rendered.url} failed: ${(err as Error).message}`);
      }
    }, delay);
  }
}
