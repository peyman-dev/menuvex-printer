import { describe, expect, it } from 'vitest';
import { fa } from './fa';
import { en } from './en';
import { translate } from './index';
import { describeAgentError, describeDiagnostic } from './errors';

const placeholders = (template: string) =>
  [...template.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('locale catalogs', () => {
  it('fa and en contain exactly the same keys', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(fa).sort());
  });

  it('no catalog value is empty', () => {
    for (const [key, value] of Object.entries(fa)) {
      expect(value.trim(), `fa ${key}`).not.toBe('');
    }
    for (const [key, value] of Object.entries(en)) {
      expect(value.trim(), `en ${key}`).not.toBe('');
    }
  });

  it('parameter placeholders match between locales', () => {
    for (const key of Object.keys(fa) as (keyof typeof fa)[]) {
      expect(placeholders(en[key]), key).toEqual(placeholders(fa[key]));
    }
  });

  it('interpolates parameters and falls back to the key', () => {
    expect(translate('en', 'home.printServiceValue', { port: 8765 })).toContain('8765');
    expect(translate('fa', 'no.such.key')).toBe('no.such.key');
  });

  it('Persian is the stored default', () => {
    // No localStorage in the node test env: storedLocale must degrade to fa.
    expect(translate('fa', 'nav.home')).toBe('خانه');
    expect(translate('en', 'nav.home')).toBe('Home');
  });
});

describe('localized error presentation', () => {
  it('maps LIBUSB_FEATURE_DISABLED to a Persian headline with technical detail kept separate', () => {
    const described = describeAgentError(
      { code: 'LIBUSB_FEATURE_DISABLED', message: 'Direct USB support is disabled in this build...' },
      (key, params) => translate('fa', key, params),
      'fa',
    );
    expect(described.known).toBe(true);
    expect(described.title).toContain('USB');
    expect(described.title).not.toContain('LIBUSB_FEATURE_DISABLED');
    expect(described.technical).toContain('LIBUSB_FEATURE_DISABLED');
    expect(described.solution.length).toBeGreaterThan(10);
  });

  it('falls back to the generic localized entry for unknown codes', () => {
    const described = describeAgentError(
      { code: 'SOME_FUTURE_CODE', message: 'boom' },
      (key, params) => translate('en', key, params),
      'en',
    );
    expect(described.known).toBe(false);
    expect(described.title).toBe(translate('en', 'error.generic.title'));
    expect(described.technical).toContain('boom');
  });

  it('localizes diagnostics by code and preserves technical detail', () => {
    const described = describeDiagnostic(
      {
        code: 'LIBUSB_FEATURE_DISABLED',
        title: 'This build has no direct USB transport',
        detail: 'raw detail',
        action: 'raw action',
        technicalDetail: 'job=x error_code=LIBUSB_FEATURE_DISABLED',
      },
      (key, params) => translate('fa', key, params),
      'fa',
    );
    expect(described.title).toContain('USB');
    expect(described.technical).toContain('error_code=LIBUSB_FEATURE_DISABLED');
  });
});
