/**
 * Tailscale access: who on the tailnet may use the Hardpoint web UI and API.
 *
 * Hardpoint stays bound to 127.0.0.1. `tailscale serve` (on this PC) forwards tailnet requests to it
 * and adds the caller's identity as `Tailscale-User-Login`. Access is off by default and, when on,
 * only the logins listed here get in.
 */

export interface TailscaleSettings {
  enabled: boolean;
  /** Tailscale logins allowed in, lower case (for example `someone@github`). */
  allowedLogins: string[];
  /**
   * Machine names the UI may be reached by (the first DNS label: `kgerp-pc` for
   * `kgerp-pc.tailnet-name.ts.net`). Defaults to this PC's own name.
   */
  hostnames: string[];
}

export type TailscaleResult = { status: 'ok'; settings: TailscaleSettings } | { status: 'error'; message: string };

export interface TailscaleApi {
  get: () => Promise<TailscaleSettings & { serveCommand: string }>;
  set: (input: { enabled: boolean; allowedLogins: string[] }) => Promise<TailscaleResult>;
}

const MAX_LOGINS = 20;
const LOGIN_PATTERN = /^[^\s,;<>"'/\\]{1,254}$/;
const HOSTNAME_PATTERN = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export const TAILSCALE_PORT_HINT = 3921;

export function normalizeLogin(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const login = raw.trim().toLowerCase();
  return LOGIN_PATTERN.test(login) ? login : null;
}

export function normalizeHostname(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const name = raw.trim().toLowerCase();
  return HOSTNAME_PATTERN.test(name) ? name : null;
}

function uniqueValid(raw: unknown, normalize: (value: unknown) => string | null, max: number): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const item of raw) {
    const value = normalize(item);
    if (value && !out.includes(value)) out.push(value);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * The name Tailscale gives a PC: its computer name made DNS-safe (lower case, anything else becomes
 * a hyphen). `kgerp_PC` is reached as `kgerp-pc`.
 */
export function machineNameFromComputerName(computerName: string): string | null {
  const dashed = computerName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '');
  return normalizeHostname(dashed);
}

/** Read the saved setting; anything missing or malformed means "off, nobody allowed". */
export function normalizeTailscaleSettings(raw: unknown, computerName: string): TailscaleSettings {
  const source = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const hostnames = uniqueValid(source.hostnames, normalizeHostname, 5);
  const fallback = machineNameFromComputerName(computerName);
  return {
    enabled: source.enabled === true,
    allowedLogins: uniqueValid(source.allowedLogins, normalizeLogin, MAX_LOGINS),
    hostnames: hostnames.length > 0 ? hostnames : fallback ? [fallback] : [],
  };
}

/** Validate what the settings screen sends. Returns the problem, or null when it can be saved. */
export function validateTailscaleInput(input: { enabled: unknown; allowedLogins: unknown }): string | null {
  if (typeof input.enabled !== 'boolean') return 'Invalid setting.';
  if (!Array.isArray(input.allowedLogins)) return 'Invalid list of logins.';
  if (input.allowedLogins.length > MAX_LOGINS) return `At most ${MAX_LOGINS} logins.`;
  const bad = input.allowedLogins.find((l) => normalizeLogin(l) === null);
  if (bad !== undefined) return `"${String(bad)}" is not a valid Tailscale login (for example someone@github).`;
  if (input.enabled && input.allowedLogins.length === 0) {
    return 'Add at least one allowed login before turning Tailscale access on.';
  }
  return null;
}
