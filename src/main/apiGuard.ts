/**
 * Who may talk to the Hardpoint API and UI on 127.0.0.1:3921.
 *
 * Binding to loopback keeps other machines out, but not web pages in the user's browser or other
 * local programs. Two checks close that:
 *  - Host must be a loopback name on our port (stops DNS rebinding: a hostile site pointing its own
 *    name at 127.0.0.1 would otherwise be treated as same-origin).
 *  - A request that changes anything must come from no browser at all (no Origin header: Node, Python,
 *    Electron main) or from a page served from loopback (the embedded UI). Any other Origin, including
 *    `null` (sandboxed iframes, data: URLs), is refused.
 * Reads may also come from `null` (packaged host apps load their renderer from file://).
 *
 * Tailscale access is a separate, opt-in path. `tailscale serve` runs on this PC, so tailnet requests
 * still arrive from loopback, with the caller's identity in `Tailscale-User-Login` and the original
 * Host. A request that carries that header is judged only by the tailnet rules below (never by the
 * loopback rules): access must be switched on, the login must be on the allow list, the Host must be
 * one of this PC's tailnet names (so a rebinding site cannot borrow the header), and any Origin must
 * be the page's own. Funnel traffic carries no identity header, so it never gets in.
 */

import type { TailscaleSettings } from '../shared/tailscale';

const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '[::1]']);

export interface GuardInput {
  method: string | undefined;
  host: string | undefined;
  origin: string | undefined;
  port: number;
  /** Value of the `Tailscale-User-Login` request header, when present. */
  tailscaleLogin?: string;
  /** Current Tailscale settings. Absent means access is off. */
  tailscale?: TailscaleSettings;
}

export type GuardResult = { ok: true; via: 'loopback' | 'tailscale' } | { ok: false; status: number; message: string };

function hostAllowed(host: string | undefined, port: number): boolean {
  if (!host) return false;
  try {
    const url = new URL(`http://${host}`);
    return LOOPBACK_HOSTS.has(url.hostname) && url.port === String(port);
  } catch {
    return false;
  }
}

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (url.protocol === 'http:' || url.protocol === 'https:') && LOOPBACK_HOSTS.has(url.hostname);
  } catch {
    return false;
  }
}

/** `kgerp-pc`, `kgerp-pc:8080` or `kgerp-pc.some-tailnet.ts.net` for a configured machine name. */
export function tailnetHostAllowed(host: string | undefined, hostnames: string[]): boolean {
  if (!host) return false;
  try {
    const { hostname } = new URL(`http://${host}`);
    const labels = hostname.toLowerCase().split('.');
    if (!hostnames.includes(labels[0])) return false;
    return labels.length === 1 || hostname.toLowerCase().endsWith('.ts.net');
  } catch {
    return false;
  }
}

function sameOrigin(origin: string, host: string): boolean {
  try {
    return new URL(origin).host === new URL(`http://${host}`).host;
  } catch {
    return false;
  }
}

function decodeLogin(raw: string): string {
  try {
    return decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return raw.trim().toLowerCase();
  }
}

function guardTailnet(input: GuardInput, login: string): GuardResult {
  const settings = input.tailscale;
  if (!settings?.enabled) {
    return { ok: false, status: 403, message: 'Forbidden: Tailscale access is turned off in Hardpoint.' };
  }
  if (!settings.allowedLogins.includes(decodeLogin(login))) {
    // Tailscale itself told us this login, so showing it back helps the owner add it exactly.
    const shown = decodeLogin(login).replace(/[^\x21-\x7e]/g, '?').slice(0, 100);
    return {
      ok: false,
      status: 403,
      message: `Forbidden: the Tailscale login "${shown}" is not on Hardpoint's allowed list (Remote tab).`,
    };
  }
  if (!tailnetHostAllowed(input.host, settings.hostnames)) {
    const shown = (input.host ?? '').replace(/[^\x21-\x7e]/g, '?').slice(0, 100);
    return {
      ok: false,
      status: 403,
      message: `Forbidden: Hardpoint does not answer to the name "${shown}" over Tailscale.`,
    };
  }
  if (input.origin !== undefined && !sameOrigin(input.origin, input.host as string)) {
    return { ok: false, status: 403, message: 'Forbidden: this page may not use the Hardpoint API.' };
  }
  return { ok: true, via: 'tailscale' };
}

export function guardRequest(input: GuardInput): GuardResult {
  const login = input.tailscaleLogin?.trim();
  if (login) return guardTailnet(input, login);

  if (!hostAllowed(input.host, input.port)) {
    return { ok: false, status: 403, message: 'Forbidden: unexpected Host header.' };
  }
  const { origin } = input;
  if (origin === undefined) return { ok: true, via: 'loopback' };

  const method = (input.method ?? 'GET').toUpperCase();
  const readOnly = method === 'GET' || method === 'HEAD' || method === 'OPTIONS';
  if (isLoopbackOrigin(origin) || (readOnly && origin === 'null')) return { ok: true, via: 'loopback' };
  return { ok: false, status: 403, message: 'Forbidden: this page may not use the Hardpoint API.' };
}
