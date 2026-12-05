import * as os from 'os';
import { app, ipcMain } from 'electron';
import type { BrowserWindow } from 'electron';
import {
  normalizeLogin,
  normalizeTailscaleSettings,
  TAILSCALE_PORT_HINT,
  validateTailscaleInput,
} from '../shared/tailscale';
import type { TailscaleResult, TailscaleSettings } from '../shared/tailscale';
import { isTrustedRendererUrl } from './commands/trust';
import { readConfig, writeConfig } from './config';

export function readTailscaleSettings(): TailscaleSettings {
  return normalizeTailscaleSettings(readConfig().tailscale, os.hostname());
}

/**
 * The settings screen reads and writes the setting through these handlers only. They are not on the
 * HTTP API (someone on the tailnet must not be able to widen their own access) and not offered to
 * the Assistant.
 */
export function registerTailscaleIpc(getWindow: () => BrowserWindow | null): void {
  const handle = <R>(channel: string, fn: (...args: unknown[]) => R) => {
    ipcMain.handle(channel, (event, ...args) => {
      const win = getWindow();
      if (!win || event.sender !== win.webContents || !isTrustedRendererUrl(event.senderFrame?.url, app.isPackaged)) {
        throw new Error('Tailscale settings can only be changed from the Hardpoint window.');
      }
      return fn(...args);
    });
  };

  handle('tailscale:get', () => ({
    ...readTailscaleSettings(),
    serveCommand: `tailscale serve --bg ${TAILSCALE_PORT_HINT}`,
  }));

  handle('tailscale:set', (raw): TailscaleResult => {
    const input = (raw && typeof raw === 'object' ? raw : {}) as { enabled?: unknown; allowedLogins?: unknown };
    const problem = validateTailscaleInput({ enabled: input.enabled, allowedLogins: input.allowedLogins });
    if (problem) return { status: 'error', message: problem };
    const current = readTailscaleSettings();
    const next: TailscaleSettings = {
      ...current,
      enabled: input.enabled as boolean,
      allowedLogins: [...new Set((input.allowedLogins as unknown[]).map((l) => normalizeLogin(l) as string))],
    };
    writeConfig({ ...readConfig(), tailscale: next });
    return { status: 'ok', settings: next };
  });
}
