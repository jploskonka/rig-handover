import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { DigestRow, Night, ReadNight } from './types.js';

type RunEntry = {
  at: string;
  job: string;
  status: DigestRow['lastStatus'];
  owner: string | null;
  error?: string;
};

type Job = { row: DigestRow; first: number; last: number; lastError: number };

const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isRunEntry(value: unknown): value is RunEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false;
  const { at, job, status, owner, error } = value as Record<string, unknown>;
  return typeof at === 'string' && timestamp.test(at)
    && typeof job === 'string' && job.trim() !== ''
    && (status === 'ok' || status === 'retry' || status === 'fail')
    && (owner === null || typeof owner === 'string')
    && (error === undefined || typeof error === 'string');
}

function parseEntry(line: string): RunEntry | null {
  let value: unknown;
  try {
    value = JSON.parse(line);
  } catch (error) {
    if (error instanceof SyntaxError) return null;
    throw error;
  }
  return isRunEntry(value) ? value : null;
}

export const readNight: ReadNight = (runsDir, night) => {
  if (night.length !== 10 || !/^\d{4}-\d{2}-\d{2}$/.test(night)) return null;

  let log: string;
  try {
    log = readFileSync(join(runsDir, `${night}.jsonl`), 'utf8');
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw error;
  }

  const jobs = new Map<string, Job>();
  const counts: Night['counts'] = { ok: 0, retry: 0, fail: 0 };
  let badLines = 0;
  for (const line of log.split('\n')) {
    if (line.trim() === '') continue;
    const entry = parseEntry(line);
    const time = entry === null ? NaN : Date.parse(entry.at);
    if (entry === null || Number.isNaN(time)) {
      badLines++;
      continue;
    }

    const { at, job, status, owner, error } = entry;
    counts[status]++;
    const current = jobs.get(job);
    if (current === undefined) {
      jobs.set(job, {
        row: {
          job, owner, runs: 1, retries: Number(status === 'retry'), fails: Number(status === 'fail'),
          lastStatus: status, lastError: error ?? null, firstAt: at, lastAt: at,
        },
        first: time,
        last: time,
        lastError: error === undefined ? -Infinity : time,
      });
      continue;
    }

    const { row } = current;
    row.runs++;
    if (status === 'retry') row.retries++;
    if (status === 'fail') row.fails++;
    if (time < current.first) {
      current.first = time;
      row.firstAt = at;
    }
    if (time >= current.last) {
      current.last = time;
      row.lastAt = at;
      row.lastStatus = status;
      row.owner = owner;
    }
    if (error !== undefined && time >= current.lastError) {
      current.lastError = time;
      row.lastError = error;
    }
  }

  const rows = Array.from(jobs.values(), ({ row }) => row);
  rows.sort((a, b) => a.job < b.job ? -1 : a.job > b.job ? 1 : 0);
  return { night, rows, counts, badLines };
};
