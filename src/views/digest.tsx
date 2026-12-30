import type { Night } from '../digest/types.js';
import { lane } from '../lane.js';
import { Layout } from './layout.js';

export function DigestPage({ digest }: { digest: Night }) {
  const { night, rows, counts, badLines } = digest;
  return (
    <Layout title={`digest ${night}`} lane={lane()}>
      <h1>digest {night}</h1>
      <p>{counts.ok} ok · {counts.retry} retry · {counts.fail} fail</p>
      {badLines > 0 && (
        <p class="warn">{badLines} {badLines === 1 ? 'line' : 'lines'} could not be read</p>
      )}
      {rows.length === 0 ? (
        <p class="mute">nothing ran</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">job</th>
              <th scope="col">owner</th>
              <th scope="col">runs</th>
              <th scope="col">retries</th>
              <th scope="col">fails</th>
              <th scope="col">last status</th>
              <th scope="col">last error</th>
              <th scope="col">first</th>
              <th scope="col">last</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const warnRetries = row.retries >= 3;
              const warnFails = row.fails > 0;
              const warnStatus = row.lastStatus === 'fail';
              return (
                <tr>
                  <td>{row.job}</td>
                  <td>{row.owner ?? '—'}</td>
                  <td>{row.runs}</td>
                  <td class={warnRetries ? 'warn' : undefined}>{warnRetries && '! '}{row.retries}</td>
                  <td class={warnFails ? 'warn' : undefined}>{warnFails && '! '}{row.fails}</td>
                  <td class={warnStatus ? 'warn' : undefined}>{warnStatus && '! '}{row.lastStatus}</td>
                  <td>{row.lastError ?? '—'}</td>
                  <td>{row.firstAt}</td>
                  <td>{row.lastAt}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Layout>
  );
}
