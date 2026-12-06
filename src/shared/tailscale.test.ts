import { describe, expect, it } from 'vitest';
import {
  machineNameFromComputerName,
  normalizeHostname,
  normalizeLogin,
  normalizeTailscaleSettings,
  validateTailscaleInput,
} from './tailscale';

describe('normalizeTailscaleSettings', () => {
  it('is off, with nobody allowed, when nothing is saved', () => {
    expect(normalizeTailscaleSettings(undefined, 'KGERP-PC')).toEqual({
      enabled: false,
      allowedLogins: [],
      hostnames: ['kgerp-pc'],
    });
  });

  it('only turns on for a real true, and cleans the lists', () => {
    expect(normalizeTailscaleSettings({ enabled: 'yes' }, 'pc').enabled).toBe(false);
    const s = normalizeTailscaleSettings(
      { enabled: true, allowedLogins: [' A@github ', 'a@github', 5, 'bad login', ''], hostnames: ['My-PC', 'x y'] },
      'pc'
    );
    expect(s.allowedLogins).toEqual(['a@github']);
    expect(s.hostnames).toEqual(['my-pc']);
  });
});

describe('machineNameFromComputerName', () => {
  it('matches how Tailscale names a PC', () => {
    expect(machineNameFromComputerName('kgerp_PC')).toBe('kgerp-pc');
    expect(machineNameFromComputerName('KGERP-PC')).toBe('kgerp-pc');
    expect(machineNameFromComputerName("Kaleb's  Desktop")).toBe('kaleb-s-desktop');
    expect(machineNameFromComputerName('__')).toBeNull();
    expect(machineNameFromComputerName('')).toBeNull();
  });

  it('is what the saved setting falls back to', () => {
    expect(normalizeTailscaleSettings({ enabled: true, hostnames: [] }, 'kgerp_PC').hostnames).toEqual(['kgerp-pc']);
  });
});

describe('normalizers', () => {
  it('rejects junk', () => {
    expect(normalizeLogin('a b')).toBeNull();
    expect(normalizeLogin('<script>')).toBeNull();
    expect(normalizeLogin(null)).toBeNull();
    expect(normalizeHostname('a.b')).toBeNull();
    expect(normalizeHostname('-a')).toBeNull();
  });
});

describe('validateTailscaleInput', () => {
  it('needs a login before access can be turned on', () => {
    expect(validateTailscaleInput({ enabled: true, allowedLogins: [] })).toMatch(/at least one/i);
    expect(validateTailscaleInput({ enabled: false, allowedLogins: [] })).toBeNull();
    expect(validateTailscaleInput({ enabled: true, allowedLogins: ['a@github'] })).toBeNull();
  });

  it('rejects malformed input', () => {
    expect(validateTailscaleInput({ enabled: 'x', allowedLogins: [] })).not.toBeNull();
    expect(validateTailscaleInput({ enabled: false, allowedLogins: 'a' })).not.toBeNull();
    expect(validateTailscaleInput({ enabled: false, allowedLogins: ['a b'] })).toMatch(/not a valid/);
  });
});
