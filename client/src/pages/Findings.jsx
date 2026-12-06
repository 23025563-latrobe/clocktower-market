import { useApi } from '../api.js';
import { evidenceHref, focusElement, navigate, runHref, sectionHref, useSectionFocus } from '../router.jsx';
import { Async, Callout, Card, DataTable, PageHeader, Section, Status } from '../components/ui.jsx';
import { dateTime, decimal, money, moneyRound, number, percent } from '../format.js';

const KIND = { problem: 'Problem', tradeoff: 'Trade-off', limitation: 'Limitation', strength: 'Result', anomaly: 'Anomaly' };
const formatValue = (value, format, precision) => {
  if (value === null || value === undefined) return 'not found';
  if (format === 'money') return money(value);
  if (format === 'moneyRound') return moneyRound(value);
  if (format === 'percent') return percent(value);
  if (format === 'percent0') return percent(value, 0);
  if (format === 'percent2') return percent(value, 2);
  if (format === 'decimal') return decimal(value, precision ?? 2);
  if (format === 'text') return String(value);
  return number(value);
};

function Finding({ finding, index, runId }) {
  return (
    <article className="finding" id={finding.id}>
      <header>
        <span className="finding-number" aria-hidden="true">{index + 1}</span>
        <div>
          <p className="finding-kind">{KIND[finding.kind] ?? finding.kind}</p>
          <h2>{finding.title}</h2>
        </div>
      </header>
      <ol className="reasoning">
        <li>
          <h3>Observation</h3>
          <p>{finding.observation}</p>
        </li>
        <li>
          <h3>Evidence</h3>
          <ul className="evidence-list">
            {finding.evidence.map((item, i) => (
              <li key={i}>
                <span>{item.text}{item.verified !== undefined && <span className="evidence-source">Source: {item.metric}</span>}</span>
                {item.metric && item.verified !== undefined && (
                  <span className="evidence-check">
                    <strong>{formatValue(item.cited, item.format, item.precision)}</strong>
                    {item.verified
                      ? <Status tone="pass">matches stored history</Status>
                      : <Status tone="fail">stored history now gives {formatValue(item.current, item.format, item.precision)}</Status>}
                    {item.link && <a href={evidenceHref(runId, item.link)}>Evidence →</a>}
                  </span>
                )}
                {item.verified === undefined && item.link && <span className="evidence-check"><a href={evidenceHref(runId, item.link)}>Evidence →</a></span>}
              </li>
            ))}
          </ul>
        </li>
        <li>
          <h3>Diagnosis</h3>
          <p>{finding.diagnosis}</p>
        </li>
        <li>
          <h3>Business implication</h3>
          <p>{finding.implication}</p>
        </li>
        <li className="reasoning-recommendation">
          <h3>Recommendation</h3>
          <p>{finding.recommendation}</p>
          {finding.nextSteps && (
            <ul>
              {finding.nextSteps.map((step) => (typeof step === 'string' ? <li key={step}>{step}</li> : (
                <li key={step.action} className="step">
                  <p><strong>{step.action}</strong></p>
                  <dl className="step-detail">
                    <div><dt>Measure</dt><dd>{step.measure}</dd></div>
                    <div><dt>Trade-off</dt><dd>{step.tradeoff}</dd></div>
                    <div><dt>Limitation</dt><dd>{step.limitation}</dd></div>
                  </dl>
                </li>
              )))}
            </ul>
          )}
        </li>
      </ol>
      <Callout tone="warn" title="Model limitation that qualifies this finding"><p>{finding.limitation}</p></Callout>
    </article>
  );
}

function History({ commentary }) {
  if (!commentary.history || commentary.history.length < 2) return null;
  const { revision } = commentary;
  return (
    <Section id="versions" title="Versions of this commentary" description="Commentary is stored insert-only. A correction adds a new version; earlier versions are kept unchanged.">
      <DataTable caption="Stored versions" dense rowKey={(r) => r.version} initialSort={{ key: 'version', dir: 'desc' }}
        columns={[
          { key: 'version', label: 'Version', align: 'right' },
          { key: 'authoredAt', label: 'Stored', render: (r) => dateTime(r.authoredAt) },
          { key: 'location', label: 'Stored in', render: (r) => (r.location === 'run database' ? 'the run\'s own database' : 'the separate commentary database') },
          { key: 'title', label: 'Status', sortable: false, render: (r) => (r.version === commentary.version ? <Status tone="pass">shown on this page</Status> : 'superseded, kept unchanged') },
        ]} rows={commentary.history} />
      {revision && (
        <Card title={`What changed from version ${revision.from}`}>
          <p>{revision.reason}</p>
          <ul className="commentary-history">{revision.changes.map((c) => <li key={c}>{c}</li>)}</ul>
          {revision.authoredBy && <p className="fine">{revision.authoredBy}</p>}
        </Card>
      )}
    </Section>
  );
}

export default function Findings({ runId, route }) {
  const resource = useApi(`/api/runs/${runId}/findings`);
  useSectionFocus(route, Boolean(resource.data));
  return (
    <Async resource={resource}>
      {({ run, commentary, indicators, isSubmittedRun, submittedRunId }) => (
        <>
          <PageHeader eyebrow="60-Day Commercial Report · Part 3" title="Commercial diagnosis & recommendations" question="What should the client consider next?">
            {commentary
              ? <p>Three material findings written from the stored results of run <code>{run.runId}</code>. Each follows Observation → Evidence → Diagnosis → Business implication → Recommendation. Every cited figure names its source (a report measure or a single stored record) and is checked against that source. Report measures are computed from the sealed run history the first time they are requested and cached while the server runs, because sealed history cannot change.</p>
              : <p>Written findings are analyst commentary about one specific run. None has been written for run <code>{run.runId}</code>.</p>}
          </PageHeader>

          {commentary ? (
            <>
              <div className="commentary-meta">
                <Status tone={commentary.citations.allMatch ? 'pass' : 'fail'}>{commentary.citations.matched} of {commentary.citations.cited} cited figures match the stored run</Status>
                <span>Written for run <code>{commentary.runId}</code> · version {commentary.version}{commentary.history?.length > 1 ? <> of {commentary.history.length} (<a href={sectionHref(route, 'versions')}>see versions</a>)</> : null} · stored {dateTime(commentary.authoredAt)}</span>
              </div>
              {commentary.summary && <Callout tone="summary" title="In one paragraph"><p>{commentary.summary}</p></Callout>}
              <nav className="finding-index" aria-label="Findings">
                {commentary.findings.map((f, i) => (
                  <a key={f.id} href={sectionHref(route, f.id)} onClick={(e) => { e.preventDefault(); navigate(sectionHref(route, f.id), { replace: true }); focusElement(document.getElementById(f.id)); }}><span>{i + 1}</span>{f.title}</a>
                ))}
              </nav>
              {commentary.findings.map((finding, index) => <Finding key={finding.id} finding={finding} index={index} runId={runId} />)}
              {commentary.scope && <Callout tone="info" title="What these findings do and do not show"><p>{commentary.scope}</p></Callout>}
              <History commentary={commentary} />
            </>
          ) : (
            <>
              <Callout tone="warn" title="No written commentary for this run">
                <p>The three findings and recommendations were written for the Submitted Run{submittedRunId ? <> <code>{submittedRunId}</code></> : ''} and describe its results only. A new simulation produces different figures, so that commentary is not shown here.</p>
                {submittedRunId && !isSubmittedRun && <p><a className="btn" href={runHref(submittedRunId, 'findings')}>Open the Submitted Run's findings</a></p>}
              </Callout>
              <Section id="indicators" title="Automatic indicators for this run" description="Computed from this run's own history. These are pointers to evidence, not analysis.">
                <div className="grid-2">
                  {indicators.map((item) => (
                    <Card key={item.label} title={item.label}>
                      <p>{item.text}</p>
                      <p className="card-links"><a href={runHref(runId, item.link)}>Open the evidence →</a></p>
                    </Card>
                  ))}
                </div>
              </Section>
            </>
          )}
        </>
      )}
    </Async>
  );
}
