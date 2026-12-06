import { describe, expect, it } from 'vitest';
import { apiRoot } from './api';

describe('apiRoot', () => {
  it('uses the loopback API from loopback pages, files and unknown places', () => {
    expect(apiRoot({ protocol: 'http:', hostname: 'localhost' })).toBe('http://127.0.0.1:3921');
    expect(apiRoot({ protocol: 'http:', hostname: '127.0.0.1' })).toBe('http://127.0.0.1:3921');
    expect(apiRoot({ protocol: 'file:', hostname: '' })).toBe('http://127.0.0.1:3921');
    expect(apiRoot(undefined)).toBe('http://127.0.0.1:3921');
  });

  it('uses its own origin when Hardpoint served the page to another machine', () => {
    expect(apiRoot({ protocol: 'https:', hostname: 'kgerp-pc.tail1234.ts.net' })).toBe('');
    expect(apiRoot({ protocol: 'http:', hostname: 'kgerp-pc' })).toBe('');
  });
});
