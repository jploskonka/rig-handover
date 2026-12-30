import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { readNight } from '../src/digest/read-night.js';

const night = '2026-10-28';
const logName = `${night}.jsonl`;
const run = { at: '2026-10-29T05:41:09+01:00', job: 'digest/render', status: 'ok', owner: null };

function withRunsDir(test: (runsDir: string) => void) {
  const runsDir = mkdtempSync(join(tmpdir(), 'rig-runs-'));
  try {
    test(runsDir);
  } finally {
    rmSync(runsDir, { recursive: true, force: true });
  }
}

it('summarizes the reference night, keeping offsets and errors after recovery', () => {
  const runsDir = fileURLToPath(new URL('../runs/', import.meta.url));
  const digest = readNight(runsDir, night);
  expect(digest).toMatchObject({ night, counts: { ok: 10, retry: 4, fail: 1 }, badLines: 1 });
  expect(digest?.rows.map(({ job }) => job)).toEqual([
    'digest/render', 'fixtures/refresh', 'lane/sync', 'notes/backup', 'rig/rotate-logs',
  ]);
  expect(digest?.rows[0]).toEqual({
    job: 'digest/render', owner: null, runs: 1, retries: 0, fails: 0,
    lastStatus: 'ok', lastError: null,
    firstAt: '2026-10-29T05:41:09+01:00', lastAt: '2026-10-29T05:41:09+01:00',
  });
  expect(digest?.rows[1]).toEqual({
    job: 'fixtures/refresh', owner: 'rook', runs: 4, retries: 3, fails: 0,
    lastStatus: 'ok', lastError: 'upstream 503',
    firstAt: '2026-10-29T01:30:00+01:00', lastAt: '2026-10-29T01:37:00+01:00',
  });
  expect(digest?.rows[3]).toEqual({
    job: 'notes/backup', owner: 'lane-07', runs: 1, retries: 0, fails: 1,
    lastStatus: 'fail', lastError: 'quota exceeded',
    firstAt: '2026-10-29T04:00:01+01:00', lastAt: '2026-10-29T04:00:01+01:00',
  });
});

it('returns null for a missing file or an invalid night', () => {
  withRunsDir((runsDir) => {
    expect(readNight(runsDir, night)).toBeNull();
    writeFileSync(join(runsDir, logName), '');
    expect(readNight(runsDir, `../${runsDir.split('/').at(-1)}/${night}`)).toBeNull();
    writeFileSync(join(runsDir, '2026-1-2.jsonl'), '');
    expect(readNight(runsDir, '2026-1-2')).toBeNull();
  });
});

it('returns an empty digest for an empty file', () => {
  withRunsDir((runsDir) => {
    writeFileSync(join(runsDir, logName), '');
    expect(readNight(runsDir, night)).toEqual({
      night, rows: [], counts: { ok: 0, retry: 0, fail: 0 }, badLines: 0,
    });
  });
});

it('counts wrong-shaped JSON and ignores blank lines without losing valid entries', () => {
  withRunsDir((runsDir) => {
    const lines = [
      null, [], {}, { ...run, at: 123 }, { ...run, at: 'yesterday' },
      { ...run, job: null }, { ...run, job: ' ' }, { ...run, status: 'done' },
      { ...run, owner: true }, { ...run, owner: undefined }, { ...run, error: [] },
      { ...run, error: null }, run,
    ].map((entry) => JSON.stringify(entry));
    writeFileSync(join(runsDir, logName), [...lines, '  ', '\t', ''].join('\r\n'));
    expect(readNight(runsDir, night)).toEqual({
      night,
      rows: [{
        job: run.job, owner: null, runs: 1, retries: 0, fails: 0,
        lastStatus: 'ok', lastError: null, firstAt: run.at, lastAt: run.at,
      }],
      counts: { ok: 1, retry: 0, fail: 0 }, badLines: 12,
    });
  });
});

it('uses timestamp order for runs and code-unit order for job names', () => {
  withRunsDir((runsDir) => {
    const entries = [
      { ...run, at: '2026-10-29T06:00:00+01:00', job: 'Z', owner: 'new' },
      { ...run, at: '2026-10-29T06:30:00+02:00', job: 'Z', status: 'retry', error: 'new error' },
      { ...run, at: '2026-10-29T04:00:00Z', job: 'Z', status: 'fail', error: 'old error' },
      { ...run, job: 'a' },
    ];
    writeFileSync(join(runsDir, logName), entries.map((entry) => JSON.stringify(entry)).join('\n'));
    const digest = readNight(runsDir, night);
    expect(digest?.rows.map(({ job }) => job)).toEqual(['Z', 'a']);
    expect(digest?.rows[0]).toEqual({
      job: 'Z', owner: 'new', runs: 3, retries: 1, fails: 1,
      lastStatus: 'ok', lastError: 'new error',
      firstAt: '2026-10-29T04:00:00Z', lastAt: '2026-10-29T06:00:00+01:00',
    });
  });
});

it('throws if the log path cannot be read as a file', () => {
  withRunsDir((runsDir) => {
    mkdirSync(join(runsDir, logName));
    expect(() => readNight(runsDir, night)).toThrow(/EISDIR/);
  });
});
