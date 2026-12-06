import { useState } from 'react';
import { request, useApi } from '../api.js';
import { runHref } from '../router.jsx';
import { Async, Callout, Card, Equation, ErrorState, Kpi, KpiGrid, PageHeader, Section, Status } from '../components/ui.jsx';
import { money, number } from '../format.js';

const figureValue = (f) => (f.cents !== undefined ? money(f.cents) : f.number !== undefined ? number(f.number) : f.text);

function exceptionHref(runId, e) {
  if (e.txnId) return runHref(runId, 'txn', e.txnId);
  if (e.productId && e.day) return `${runHref(runId, 'product', e.productId)}?day=${e.day}`;
  if (e.productId) return runHref(runId, 'product', e.productId);
  if (e.day) return runHref(runId, 'day', e.day);
  return null;
}

function Check({ check, runId }) {
  const equation = check.figures.length >= 3 && check.figures.some((f) => f.label.startsWith('='));
  return (
    <li className={`check check-${check.status.toLowerCase()}`}>
      <div className="check-head">
        <Status tone={check.status === 'PASS' ? 'pass' : 'fail'}>{check.status}</Status>
        <div>
          <h3><span className="check-id">{check.id}</span>{check.title}</h3>
          <p>{check.rule}</p>
        </div>
        <span className="check-count">{number(check.tested)} tested{check.failures > 0 ? ` · ${number(check.failures)} failed` : ''}</span>
      </div>
      {equation && <Equation terms={check.figures.filter((f) => !f.label.startsWith('Ledger')).map((f, i) => ({ label: f.label.replace(/^[+\-=] /, ''), value: figureValue(f), op: f.label.startsWith('-') ? '−' : f.label.startsWith('=') ? '=' : '+', result: f.label.startsWith('='), first: i === 0 }))} />}
      {!equation && check.figures.length > 0 && (
        <dl className="check-figures">{check.figures.map((f) => <div key={f.label}><dt>{f.label}</dt><dd>{figureValue(f)}</dd></div>)}</dl>
      )}
      {equation && check.figures.filter((f) => f.label.startsWith('Ledger')).map((f) => <p className="fine" key={f.label}>{f.label}: <strong>{figureValue(f)}</strong></p>)}
      {check.exceptions.length > 0 && (
        <ul className="exceptions">
          {check.exceptions.map((e, i) => {
            const link = exceptionHref(runId, e);
            return <li key={i}>{e.message} {link && <a href={link}>Open record →</a>}</li>;
          })}
          {check.failures > check.exceptions.length && <li className="muted">…and {check.failures - check.exceptions.length} more.</li>}
        </ul>
      )}
    </li>
  );
}

function Drill() {
  const [state, setState] = useState({ status: 'idle', data: null, error: null });
  const run = async () => {
    setState({ status: 'loading', data: null, error: null });
    try { setState({ status: 'ready', data: await request('/api/assurance/drill', { method: 'POST', timeout: 60000 }), error: null }); }
    catch (error) { setState({ status: 'error', data: null, error }); }
  };
  return (
    <Card title="Tamper drill: do the checks actually catch errors?" subtitle="Shows that each check can fail, so it is not comparing a number with itself.">
      <p>The drill simulates a separate short run in memory, corrupts one piece of evidence at a time (for example, inflating a transaction or selling from an expired batch) and reports whether the matching check turns to FAIL. Each scenario is a known kind of error; passing the drill shows these checks react to these errors, not that every possible corruption would be caught. The drill cannot reach any stored run: the Submitted Run is never read or changed.</p>
      <button type="button" className="btn" onClick={run} disabled={state.status === 'loading'}>{state.status === 'loading' ? 'Running drill…' : state.data ? 'Run the drill again' : 'Run the tamper drill'}</button>
      {state.status === 'error' && <ErrorState error={state.error} onRetry={run} title="The drill could not be run" />}
      {state.data && (
        <div className="drill" aria-live="polite">
          <p><Status tone={state.data.detected === state.data.total ? 'pass' : 'fail'}>{state.data.detected} of {state.data.total} corruptions detected</Status> <span className="muted">Clean fixture: {state.data.baseline.status} on {state.data.baseline.checksRun} checks · restored afterwards: {state.data.restored} · {state.data.durationMs} ms</span></p>
          <div className="table-wrap table-dense">
            <table>
              <thead><tr><th scope="col">Corruption applied to the fixture</th><th scope="col">Checks that failed</th><th scope="col">First exception reported</th><th scope="col">Result</th></tr></thead>
              <tbody>
                {state.data.scenarios.map((s) => (
                  <tr key={s.id}>
                    <td>{s.title}</td>
                    <td><code>{s.failedChecks.join(' ') || 'none'}</code></td>
                    <td>{s.firstException}</td>
                    <td><Status tone={s.detected ? 'pass' : 'fail'}>{s.detected ? 'Detected' : 'Missed'}</Status></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="fine">{state.data.fixture.description}</p>
        </div>
      )}
    </Card>
  );
}

export default function Assurance({ runId }) {
  const resource = useApi(`/api/runs/${runId}/assurance`);
  return (
    <Async resource={resource} loadingLabel="Reconciling the stored history…">
      {(data) => (
        <>
          <PageHeader eyebrow="60-Day Commercial Report · Part 4" title="Commercial assurance" question="Can the client trust the report?"
            actions={<Status tone={data.status === 'PASS' ? 'pass' : 'fail'}>{data.status === 'PASS' ? 'All checks pass' : `${data.checksFailed} check(s) failed`}</Status>}>
            <p>{data.checksRun} reconciliation checks on run <code>{data.runId}</code>, making {number(data.recordChecks)} individual comparisons against its stored records. The checks run on the sealed history the first time they are requested and the result is cached while the server runs, because sealed history cannot change. {data.method}</p>
            {data.scope && <p className="fine">{data.scope}</p>}
          </PageHeader>

          <KpiGrid columns={4}>
            <Kpi tone={data.status === 'PASS' ? 'good' : 'bad'} label="Overall result" value={data.status} note={`${data.checksPassed} of ${data.checksRun} checks pass`} />
            <Kpi label="Run ID" value={<code className="kpi-code">{data.runId}</code>} note={data.run.isSubmitted ? 'Submitted Run' : 'Verification run'} />
            <Kpi label="Days retained" value={data.areas.flatMap((a) => a.checks).find((c) => c.id === 'H2')?.figures[0]?.text ?? '—'} note="one stored Daily Report per day" href={runHref(runId, 'day', 1)} />
            <Kpi tone={data.exceptions.length ? 'bad' : undefined} label="Integrity exceptions" value={number(data.exceptions.length)} note={data.exceptions.length ? 'disclosed below' : 'none to disclose'} />
          </KpiGrid>

          <Section id="exceptions" title="Exceptions" description="Material integrity failures are disclosed here first.">
            {data.exceptions.length === 0
              ? <Callout tone="good" title="No integrity failures or unexplained exceptions"><p>Every check below found no contradiction: no negative stock, no overselling, no sale of expired product, no unexplained cash movement, and every reported total tested agrees with the stored records. This is a consistency test of the stored evidence, not an independent audit of the model's assumptions.</p></Callout>
              : (
                <Callout tone="bad" title={`${data.exceptions.length} integrity exception(s): figures that depend on these records should not be relied on`}>
                  <ul>{data.exceptions.slice(0, 30).map((e, i) => <li key={i}><strong>{e.checkId}</strong> {e.message}</li>)}</ul>
                </Callout>
              )}
            <Card title="Business conditions: recorded outcomes, not integrity failures" className="conditions">
              <p className="fine">Stock-outs, expiry, slow movers and low cash are legitimate results of the simulated store. They are recorded correctly and analysed in Parts 2 and 3.</p>
              <dl className="check-figures">
                {data.businessConditions.map((c) => <div key={c.label}><dt>{c.label}</dt><dd><a href={runHref(runId, c.link)}>{number(c.value)}{c.cents !== undefined ? ` · ${money(c.cents)}` : ''}</a></dd></div>)}
              </dl>
            </Card>
          </Section>

          {data.areas.map((area) => (
            <Section key={area.area} id={area.area.toLowerCase().replace(/[^a-z]+/g, '-')} title={area.area}
              aside={<Status tone={area.status === 'PASS' ? 'pass' : 'fail'}>{area.status}</Status>}>
              <ul className="checks">{area.checks.map((check) => <Check key={check.id} check={check} runId={runId} />)}</ul>
            </Section>
          ))}

          <Section id="immutability" title="How the history is protected" description="Completed runs cannot be edited through the application.">
            <div className="grid-2">
              <Card title="Append-only by construction">
                <ul className="plain-list">
                  <li>The application has one write action: create a new run. No screen or API route edits or deletes a run.</li>
                  <li>SQLite triggers abort any UPDATE or DELETE on configuration and history tables, and any INSERT into a run once it is sealed.</li>
                  <li>{data.archive ? <>The Submitted Run database is opened <strong>read-only</strong>. New runs are written to a separate workspace file.</> : 'This run is stored in the workspace database, separate from the Submitted Run archive.'}</li>
                </ul>
                {data.archive?.sha256 && <p className="fine">Archive file fingerprint (SHA-256) at startup: <code className="wrap">{data.archive.sha256}</code></p>}
              </Card>
              <Drill />
            </div>
          </Section>
        </>
      )}
    </Async>
  );
}
