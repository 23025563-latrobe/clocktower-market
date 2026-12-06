import { useState } from 'react';
import { request } from '../api.js';
import { runHref } from '../router.jsx';
import { Callout, Card, DataTable, PageHeader, Section, Status, Tag } from '../components/ui.jsx';
import { dateTime, moneyRound, number } from '../format.js';

export default function Runs({ data, onCreated }) {
  const [label, setLabel] = useState('');
  const [seed, setSeed] = useState('');
  const [state, setState] = useState({ status: 'idle', error: null, result: null });

  const create = async (event) => {
    event.preventDefault();
    if (seed !== '' && (!/^\d+$/.test(seed) || Number(seed) > 2147483647)) {
      setState({ status: 'error', error: new Error('Seed must be a whole number between 0 and 2147483647, or left blank.'), result: null });
      return;
    }
    setState({ status: 'running', error: null, result: null });
    try {
      const result = await request('/api/runs', { method: 'POST', timeout: 60000, body: { label: label || undefined, seed: seed === '' ? undefined : Number(seed) } });
      setState({ status: 'done', error: null, result });
      setLabel(''); setSeed('');
      onCreated();
    } catch (error) {
      setState({ status: 'error', error, result: null });
    }
  };

  return (
    <>
      <PageHeader eyebrow="Simulation" title="Runs">
        <p>A run is one complete 60-day operating history from a frozen configuration. Runs are never edited or deleted: a change to the model means a new run.</p>
      </PageHeader>

      <Section id="new-run" title="Start a new 60-day simulation" description="Creates a separate verification run in the workspace database. The Submitted Run is stored in a read-only archive and is not affected.">
        <Card>
          <form className="run-form" onSubmit={create}>
            <label><span className="label-text">Label <span className="muted">(optional)</span></span>
              <input type="text" value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} placeholder="Verification run" />
            </label>
            <label><span className="label-text">Random seed <span className="muted">(optional)</span></span>
              <input type="text" inputMode="numeric" value={seed} onChange={(e) => setSeed(e.target.value.trim())} placeholder="Random if blank" aria-describedby="seed-help" />
            </label>
            <button type="submit" className="btn" disabled={state.status === 'running'}>{state.status === 'running' ? 'Simulating 60 days…' : 'Run 60-day simulation'}</button>
          </form>
          <p id="seed-help" className="fine">Uses the current model (version {data.modelVersion}), A$40,000 inventory budget and A$15,000 operating cash. Demand is random, so a new run will not repeat the Submitted Run's figures.</p>
          <div aria-live="polite">
            {state.status === 'running' && <p className="state-inline"><span className="spinner" aria-hidden="true" /> Operating the store for 60 days and storing the history…</p>}
            {state.status === 'error' && <Callout tone="bad" title="The run could not be created"><p>{state.error.message} A run is stored in one database transaction, so a failed run leaves no partial history. If the connection was lost after the server finished, the run may already exist: refresh the list below before trying again.</p></Callout>}
            {state.status === 'done' && (
              <Callout tone="good" title={`Run ${state.result.runId} completed in ${(state.result.durationMs / 1000).toFixed(2)} seconds`}>
                <p>60 days simulated and stored (seed {state.result.seed}). <a className="btn btn-quiet" href={runHref(state.result.runId, 'overview')}>Open this run</a> <a className="btn btn-quiet" href={runHref(state.result.runId, 'assurance')}>Check its assurance</a></p>
              </Callout>
            )}
          </div>
        </Card>
      </Section>

      <Section id="runs" title="Stored runs" description={`${data.runs.length} completed run(s).`}>
        {!data.submittedRunId && <Callout tone="warn" title="No Submitted Run database was found"><p>The application expects <code>submission/submitted-run.sqlite</code>. Runs you create here are still stored in the workspace database.</p></Callout>}
        <DataTable caption="Stored runs" rowKey={(r) => r.runId} empty="No runs yet. Start a simulation above."
          columns={[
            { key: 'runId', label: 'Run ID', sortable: false, render: (r) => <><a href={runHref(r.runId, 'overview')}><code>{r.runId}</code></a><span className="cell-sub">{r.label}</span></> },
            { key: 'kind', label: 'Role', sortable: false, render: (r) => (r.isSubmitted ? <Status tone="pass">Submitted Run</Status> : <Tag>Verification run</Tag>) },
            { key: 'createdAt', label: 'Created', sortable: false, render: (r) => dateTime(r.createdAt) },
            { key: 'modelVersion', label: 'Model', sortable: false },
            { key: 'seed', label: 'Seed', align: 'right', sortable: false },
            { key: 'customers', label: 'Customers', align: 'right', sortable: false, render: (r) => number(r.customers) },
            { key: 'revenueCents', label: 'Revenue', align: 'right', sortable: false, render: (r) => moneyRound(r.revenueCents) },
            { key: 'durationMs', label: 'Sim time', align: 'right', sortable: false, render: (r) => `${(r.durationMs / 1000).toFixed(2)} s` },
            { key: 'location', label: 'Stored in', sortable: false, render: (r) => (r.location === 'archive' ? 'Read-only archive' : 'Workspace') },
          ]} rows={data.runs} />
        {data.archive.present && <p className="fine">Submitted Run archive: <code>submission/submitted-run.sqlite</code> ({(data.archive.bytes / 1048576).toFixed(1)} MB), opened read-only. New runs are written to <code>data/workspace.sqlite</code>.</p>}
      </Section>
    </>
  );
}
