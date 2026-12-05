import { describe, expect, it } from 'vitest';
import { guardRequest, tailnetHostAllowed } from './apiGuard';
import type { TailscaleSettings } from '../shared/tailscale';

const PORT = 3921;
const ON: TailscaleSettings = { enabled: true, allowedLogins: ['gerp93@github'], hostnames: ['kgerp-pc'] };
const OFF: TailscaleSettings = { ...ON, enabled: false };

function call(
  over: Partial<{ method: string; host: string; origin: string; login: string; settings: TailscaleSettings | undefined }>
) {
  return guardRequest({
    method: over.method ?? 'GET',
    host: over.host ?? 'kgerp-pc.tail1234.ts.net',
    origin: over.origin,
    port: PORT,
    tailscaleLogin: 'login' in over ? over.login : 'gerp93@github',
    tailscale: 'settings' in over ? over.settings : ON,
  });
}

describe('guardRequest over Tailscale', () => {
  it('lets an allowed login in by the machine name, short or full', () => {
    expect(call({}).ok).toBe(true);
    expect(call({ host: 'kgerp-pc' }).ok).toBe(true);
    expect(call({ host: 'kgerp-pc:8443' }).ok).toBe(true);
    expect(call({ host: 'KGERP-PC.Tail1234.ts.net' }).ok).toBe(true);
  });

  it('reports which path let the request in', () => {
    expect(call({})).toEqual({ ok: true, via: 'tailscale' });
    expect(guardRequest({ method: 'GET', host: '127.0.0.1:3921', origin: undefined, port: PORT })).toEqual({
      ok: true,
      via: 'loopback',
    });
  });

  it('is closed when access is off, unset, or the list is empty', () => {
    expect(call({ settings: OFF }).ok).toBe(false);
    expect(call({ settings: undefined }).ok).toBe(false);
    expect(call({ settings: { ...ON, allowedLogins: [] } }).ok).toBe(false);
  });

  it('compares logins case-insensitively and decodes them, but only allows listed ones', () => {
    expect(call({ login: 'GERP93@GitHub' }).ok).toBe(true);
    expect(call({ login: 'gerp93%40github' }).ok).toBe(true);
    expect(call({ login: 'someone@github' }).ok).toBe(false);
    expect(call({ login: 'gerp93@github.evil' }).ok).toBe(false);
    expect(call({ login: 'gerp93' }).ok).toBe(false);
  });

  it('tells the owner which login or name was refused', () => {
    const wrongLogin = call({ login: 'gerp93@github.com' });
    expect(wrongLogin.ok === false && wrongLogin.message).toContain('"gerp93@github.com"');
    const wrongHost = call({ host: 'kgerp_pc.example' });
    expect(wrongHost.ok === false && wrongHost.message).toContain('"kgerp_pc.example"');
  });

  it('treats a blank identity header as no identity (and so judges by the loopback rules)', () => {
    expect(call({ login: '   ' }).ok).toBe(false);
    expect(call({ login: '   ', host: '127.0.0.1:3921' }).ok).toBe(true);
  });

  it('refuses a Host that is not this PC on the tailnet (a rebinding site borrowing the header)', () => {
    expect(call({ host: 'evil.example' }).ok).toBe(false);
    expect(call({ host: 'kgerp-pc.evil.example' }).ok).toBe(false);
    expect(call({ host: 'other-pc.tail1234.ts.net' }).ok).toBe(false);
    expect(call({ host: '127.0.0.1:3921' }).ok).toBe(false);
    expect(call({ host: '100.67.76.0' }).ok).toBe(false);
    expect(
      guardRequest({ method: 'GET', host: undefined, origin: undefined, port: PORT, tailscaleLogin: 'gerp93@github', tailscale: ON })
        .ok
    ).toBe(false);
  });

  it('only accepts the page itself as Origin, for reads and writes', () => {
    const own = 'https://kgerp-pc.tail1234.ts.net';
    expect(call({ method: 'POST', origin: own }).ok).toBe(true);
    expect(call({ method: 'GET', origin: own }).ok).toBe(true);
    expect(call({ method: 'POST', host: 'kgerp-pc:8443', origin: 'http://kgerp-pc:8443' }).ok).toBe(true);
    expect(call({ method: 'POST', origin: 'https://evil.example' }).ok).toBe(false);
    expect(call({ method: 'POST', origin: 'null' }).ok).toBe(false);
    expect(call({ method: 'GET', origin: 'http://127.0.0.1:5174' }).ok).toBe(false);
    expect(call({ method: 'POST', origin: 'https://other.tail1234.ts.net' }).ok).toBe(false);
  });
});

describe('tailnetHostAllowed', () => {
  it('needs a configured machine name, with nothing after it but a .ts.net suffix', () => {
    expect(tailnetHostAllowed('kgerp-pc', ['kgerp-pc'])).toBe(true);
    expect(tailnetHostAllowed('kgerp-pc.tail1.ts.net:443', ['kgerp-pc'])).toBe(true);
    expect(tailnetHostAllowed('kgerp-pc.example.com', ['kgerp-pc'])).toBe(false);
    expect(tailnetHostAllowed('kgerp-pc', [])).toBe(false);
    expect(tailnetHostAllowed('', ['kgerp-pc'])).toBe(false);
    expect(tailnetHostAllowed('not a host', ['kgerp-pc'])).toBe(false);
  });
});
