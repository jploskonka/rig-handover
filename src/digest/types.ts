export type DigestRow = {
  job: string
  owner: string | null
  runs: number
  retries: number
  fails: number
  lastStatus: 'ok' | 'retry' | 'fail'
  lastError: string | null
  firstAt: string
  lastAt: string
}

export type Night = {
  night: string
  rows: DigestRow[]
  counts: { ok: number; retry: number; fail: number }
  badLines: number
}

export type ReadNight = (runsDir: string, night: string) => Night | null
