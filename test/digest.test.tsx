import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import type { Night } from '../src/digest/types.js';

const normalNight = '2026-10-28';
const emptyNight = '2026-10-29';
const damagedNight = '2026-10-30';
const missingNight = '2026-10-31';
const invalidNight = 'nope';
const firstAt = '2026-10-28T01:00:00+02:00';
const lastAt = '2026-10-28T01:05:00+02:00';

function dataRows(html: string) {
  return Array.from(html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi), ([, row]) => row)
    .filter((row) => /<td\b/i.test(row))
    .map((row) => Array.from(row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),
      ([, cell]) => cell.replace(/<[^>]+>/g, '').trim()));
}

describe('digest routes', () => {
  const config = { adapter: 'shim', installed: '2026-10-29T14:06:00+01:00', beatEverySeconds: 60, runsDir: '' };

  beforeAll(async () => {
    const runsDir = await mkdtemp(join(tmpdir(), 'rig-digest-'));
    config.runsDir = runsDir;
    const normalLog = [
      { at: firstAt, job: 'zulu-check', owner: 'Zoe', status: 'fail', error: 'disk unavailable' },
      { at: firstAt, job: 'middle-check', owner: 'Mel', status: 'retry' },
      { at: '2026-10-28T01:02:00+02:00', job: 'middle-check', owner: 'Mel', status: 'retry' },
      { at: '2026-10-28T01:04:00+02:00', job: 'middle-check', owner: 'Mel', status: 'retry' },
      { at: lastAt, job: 'alpha-check', owner: null, status: 'ok' },
      { at: lastAt, job: 'middle-check', owner: 'Mel', status: 'ok' },
    ].map((entry) => JSON.stringify(entry)).join('\n');
    const damagedLog = [
      JSON.stringify({ at: '2026-10-30T01:00:00+02:00', job: 'first-check', owner: 'Ari', status: 'ok' }),
      '{"at":"2026-10-30T01:01:00+02:00","job":',
      JSON.stringify({ at: '2026-10-30T01:02:00+02:00', job: 'second-check', owner: 'Bo', status: 'ok' }),
    ].join('\n');
    await writeFile(join(runsDir, `${normalNight}.jsonl`), normalLog);
    await writeFile(join(runsDir, `${emptyNight}.jsonl`), '');
    await writeFile(join(runsDir, `${damagedNight}.jsonl`), damagedLog);
    // An invalid night is rejected even when a file exists under that name.
    await writeFile(join(runsDir, `${invalidNight}.jsonl`), normalLog);
  });

  afterAll(async () => {
    if (config.runsDir !== '') await rm(config.runsDir, { recursive: true });
  });

  it('renders the normal night in JSON job order, with the lane banner and no script', async () => {
    const previousMarker = process.env.LANE_MARKER;
    process.env.LANE_MARKER = 'TEST-MARKER';
    try {
      const page = await createApp(config).request(`/digest/${normalNight}`);
      expect(page.status).toBe(200);
      expect(page.headers.get('content-type')).toMatch(/^text\/html\b/i);
      const json = await createApp(config).request(`/api/digest/${normalNight}`);
      expect(json.status).toBe(200);
      const night: Night = await json.json();
      const html = await page.text();
      const rows = dataRows(html);
      expect(rows.map(([job]) => job)).toEqual(night.rows.map(({ job }) => job));
      expect(rows.find(([job]) => job === 'alpha-check')?.[1]).toBe('—');
      const banner = html.match(/<header\b[^>]*>[\s\S]*?<\/header>/i)?.[0];
      expect(banner).toContain('lane-07');
      expect(banner).toContain('TEST-MARKER');
      expect(html).not.toMatch(/<script\b/i);
    } finally {
      if (previousMarker === undefined) delete process.env.LANE_MARKER;
      else process.env.LANE_MARKER = previousMarker;
    }
  });

  it('returns the normal night as JSON, with sorted rows and unchanged digest fields', async () => {
    const res = await createApp(config).request(`/api/digest/${normalNight}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toMatch(/^application\/json\b/i);
    expect(await res.json()).toEqual({
      night: normalNight,
      rows: [
        {
          job: 'alpha-check', owner: null, runs: 1, retries: 0, fails: 0,
          lastStatus: 'ok', lastError: null, firstAt: lastAt, lastAt,
        },
        {
          job: 'middle-check', owner: 'Mel', runs: 4, retries: 3, fails: 0,
          lastStatus: 'ok', lastError: null, firstAt, lastAt,
        },
        {
          job: 'zulu-check', owner: 'Zoe', runs: 1, retries: 0, fails: 1,
          lastStatus: 'fail', lastError: 'disk unavailable', firstAt, lastAt: firstAt,
        },
      ],
      counts: { ok: 2, retry: 3, fail: 1 },
      badLines: 0,
    } satisfies Night);
  });

  it.each([missingNight, invalidNight])('renders a 404 page for %s', async (night) => {
    const res = await createApp(config).request(`/digest/${night}`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/^text\/html\b/i);
    const html = await res.text();
    expect(html).toContain('no such night');
    expect(html.match(/<header\b[^>]*>[\s\S]*?<\/header>/i)?.[0]).toContain('lane-07');
  });

  it.each([missingNight, invalidNight])('returns a 404 JSON error for %s', async (night) => {
    const res = await createApp(config).request(`/api/digest/${night}`);
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toMatch(/^application\/json\b/i);
    expect(await res.json()).toEqual({ error: 'no such night' });
  });

  it('renders an empty night as nothing ran', async () => {
    const res = await createApp(config).request(`/digest/${emptyNight}`);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain('nothing ran');
  });

  it('returns an empty night as JSON without rows or bad lines', async () => {
    const res = await createApp(config).request(`/api/digest/${emptyNight}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ rows: [], badLines: 0 });
  });

  it('renders jobs on either side of a bad line and warns about it', async () => {
    const res = await createApp(config).request(`/digest/${damagedNight}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(dataRows(html).map(([job]) => job)).toEqual(['first-check', 'second-check']);
    expect(html).toContain('1 line could not be read');
  });

  it('returns jobs on either side of a bad line and counts it in JSON', async () => {
    const res = await createApp(config).request(`/api/digest/${damagedNight}`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      rows: [{ job: 'first-check' }, { job: 'second-check' }],
      badLines: 1,
    });
  });
});
