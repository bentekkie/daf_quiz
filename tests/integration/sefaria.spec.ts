import { test, expect } from '@playwright/test';
import { getSefariaHeaders, getTodaysSefariaData } from '@/lib/sefaria';

test.describe('Sefaria API client', () => {
  const originalFetch = globalThis.fetch;
  const originalApiKey = process.env.SEFARIA_API_KEY;

  test.afterEach(() => {
    globalThis.fetch = originalFetch;
    if (originalApiKey === undefined) {
      delete process.env.SEFARIA_API_KEY;
    } else {
      process.env.SEFARIA_API_KEY = originalApiKey;
    }
  });

  test('getSefariaHeaders omits x-api-key when unset or blank', () => {
    delete process.env.SEFARIA_API_KEY;
    expect(getSefariaHeaders()).toEqual({ accept: 'application/json' });
    expect(getSefariaHeaders('   ')).toEqual({ accept: 'application/json' });
  });

  test('getSefariaHeaders includes trimmed x-api-key when set', () => {
    process.env.SEFARIA_API_KEY = '  sfr_test_key_123  ';
    expect(getSefariaHeaders()).toEqual({
      accept: 'application/json',
      'x-api-key': 'sfr_test_key_123',
    });
  });

  test('getTodaysSefariaData sends x-api-key header on calendar and text requests', async () => {
    process.env.SEFARIA_API_KEY = 'sfr_test_key_456';

    const calls: Array<{ url: string; headers: Headers }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, headers: new Headers(init?.headers) });

      if (url.includes('/api/calendars')) {
        return new Response(
          JSON.stringify({
            calendar_items: [
              {
                title: { en: 'Daf Yomi' },
                ref: 'Berakhot 2',
                displayValue: { en: 'Berakhot 2', he: 'ברכות ב' },
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          versions: [
            {
              text: [['Line A1'], ['Line B1']],
            },
          ],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    const result = await getTodaysSefariaData(
      'Daf Yomi',
      { year: 2026, month: 12, day: 16 },
      'en',
    );

    expect(result.sefariaRef).toBe('Berakhot 2');
    expect(result.text).toContain('Line A1');
    expect(calls).toHaveLength(2);
    expect(calls[0].url).toContain('/api/calendars');
    expect(calls[1].url).toContain('/api/v3/texts/Berakhot 2');
    for (const call of calls) {
      expect(call.headers.get('accept')).toBe('application/json');
      expect(call.headers.get('x-api-key')).toBe('sfr_test_key_456');
    }
  });

  test('getTodaysSefariaData omits x-api-key when SEFARIA_API_KEY is unset', async () => {
    delete process.env.SEFARIA_API_KEY;

    const calls: Array<{ url: string; headers: Headers }> = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input.toString();
      calls.push({ url, headers: new Headers(init?.headers) });

      if (url.includes('/api/calendars')) {
        return new Response(
          JSON.stringify({
            calendar_items: [
              {
                title: { en: '929' },
                ref: 'Isaiah 5',
              },
            ],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }

      return new Response(
        JSON.stringify({
          versions: [{ text: ['Verse 1'] }],
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      );
    }) as typeof fetch;

    await getTodaysSefariaData('929', { year: 2026, month: 12, day: 16 }, 'en');

    expect(calls).toHaveLength(2);
    for (const call of calls) {
      expect(call.headers.get('x-api-key')).toBeNull();
    }
  });

  test('getTodaysSefariaData warns when x-sefaria-key-status header is returned', async () => {
    process.env.SEFARIA_API_KEY = 'sfr_bad_key';
    const warnings: string[] = [];
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      warnings.push(args.map(String).join(' '));
    };

    try {
      globalThis.fetch = (async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.includes('/api/calendars')) {
          return new Response(
            JSON.stringify({
              calendar_items: [{ title: { en: '929' }, ref: 'Isaiah 5' }],
            }),
            {
              status: 200,
              headers: {
                'content-type': 'application/json',
                'x-sefaria-key-status': 'not_accepted',
              },
            },
          );
        }
        return new Response(
          JSON.stringify({ versions: [{ text: ['Verse 1'] }] }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        );
      }) as typeof fetch;

      await getTodaysSefariaData('929', { year: 2026, month: 12, day: 16 }, 'en');

      expect(warnings).toHaveLength(1);
      expect(warnings[0]).toContain('not_accepted');
      expect(warnings[0]).not.toContain('sfr_bad_key');
    } finally {
      console.warn = originalWarn;
    }
  });
});
