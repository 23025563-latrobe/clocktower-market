import { useEffect, useState } from 'react';
import { useApi } from './api.js';
import { focusElement, href, lastDay, navigate, runHref, useRoute } from './router.jsx';
import { ErrorState, Loading } from './components/ui.jsx';
import Overview from './pages/Overview.jsx';
import Setup from './pages/Setup.jsx';
import Declaration from './pages/Declaration.jsx';
import Performance from './pages/Performance.jsx';
import Operations from './pages/Operations.jsx';
import Findings from './pages/Findings.jsx';
import Assurance from './pages/Assurance.jsx';
import Daily from './pages/Daily.jsx';
import Runs from './pages/Runs.jsx';
import { EventDetail, OrderDetail, ProductLedger, TransactionDetail } from './pages/Evidence.jsx';

const NAV = [
  { group: 'Store', items: [
    { page: 'overview', label: 'Overview' },
    { page: 'setup', label: 'Store setup & catalogue' },
    { page: 'declaration', label: 'Model declaration' },
  ] },
  { group: '60-Day Commercial Report', items: [
    { page: 'performance', label: 'Business performance', part: '1' },
    { page: 'operations', label: 'Inventory & operations', part: '2' },
    { page: 'findings', label: 'Diagnosis & recommendations', part: '3' },
    { page: 'assurance', label: 'Commercial assurance', part: '4' },
  ] },
  { group: 'Audit trail', items: [
    { page: 'day', label: 'Daily reports', to: (runId) => runHref(runId, 'day', lastDay.get(runId)) },
  ] },
];
const EVIDENCE_PAGES = { product: 'day', txn: 'day', event: 'day', order: 'day' };

function Brand() {
  return (
    <a className="brand" href={href()} aria-label="Clocktower Market, home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" width="32" height="32"><rect x="1" y="1" width="30" height="30" rx="8" fill="currentColor" /><circle cx="16" cy="16" r="8.5" fill="none" stroke="#f6f1e4" strokeWidth="1.8" /><path d="M16 10.5V16l3.6 2.4" fill="none" stroke="#e0b25c" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </span>
      <span className="brand-text"><strong>Clocktower Market</strong><span>Autonomous store · Swanston St</span></span>
    </a>
  );
}

function RunBadge({ run, submittedRunId }) {
  if (!run) return null;
  const isSubmitted = run.runId === submittedRunId;
  return (
    <div className={`run-badge ${isSubmitted ? 'run-submitted' : 'run-other'}`}>
      <span className="run-badge-kind">{isSubmitted ? 'Submitted Run' : 'Verification run'}</span>
      <span className="run-badge-id" title="Run ID">{run.runId}</span>
      <a href={href('runs')}>All runs →</a>
    </div>
  );
}

function NotFound({ runId }) {
  return (
    <div className="state state-error" role="alert">
      <h2>Page not found</h2>
      <p>This address does not match any page of the console. It may be an old or mistyped link.</p>
      <p><a className="btn" href={runId ? runHref(runId, 'overview') : href('runs')}>{runId ? 'Go to the Submitted Run overview' : 'Go to runs'}</a></p>
    </div>
  );
}

export default function App() {
  const route = useRoute();
  const runs = useApi('/api/runs');
  const [menuOpen, setMenuOpen] = useState(false);
  const [section, runId, page, param] = route.segments;

  // A new page starts at the top with focus on the main region. Changing only the query
  // (a filter, a page of results, a section link) keeps the reader where they are.
  useEffect(() => {
    setMenuOpen(false);
    if (route.query.get('section')) return;
    window.scrollTo(0, 0);
    document.getElementById('main')?.focus({ preventScroll: true });
  }, [route.path]);

  useEffect(() => {
    if (!runs.data || route.segments.length > 0) return;
    navigate(runs.data.submittedRunId ? runHref(runs.data.submittedRunId, 'overview') : href('runs'));
  }, [runs.data, route.segments.length]);

  const inRun = section === 'run' && runId;
  const run = inRun && runs.data ? runs.data.runs.find((r) => r.runId === runId) : null;
  const submittedRunId = runs.data?.submittedRunId ?? null;
  const contextRunId = inRun ? runId : submittedRunId ?? runs.data?.runs[0]?.runId ?? null;
  const activePage = inRun ? (EVIDENCE_PAGES[page] ?? page) : section;

  let content;
  if (runs.status === 'error') content = <ErrorState error={runs.error} onRetry={runs.retry} title="Unable to connect to the store database" />;
  else if (!runs.data) content = <Loading label="Connecting to the store database…" />;
  else if (section === 'runs') content = <Runs data={runs.data} onCreated={runs.retry} />;
  else if (inRun && !run) content = <ErrorState error={{ status: 404, message: `Run ${runId} is not in this database. It may have been created in a different workspace.` }} title="Run not found" />;
  else if (inRun) {
    const props = { runId, run, submittedRunId, route };
    content = {
      overview: <Overview {...props} />, setup: <Setup {...props} />, declaration: <Declaration {...props} />,
      performance: <Performance {...props} />, operations: <Operations {...props} />, findings: <Findings {...props} />,
      assurance: <Assurance {...props} />, day: <Daily {...props} day={Number(param) || 1} />,
      product: <ProductLedger {...props} productId={param} />, txn: <TransactionDetail {...props} txnId={param} />,
      event: <EventDetail {...props} eventId={param} />, order: <OrderDetail {...props} orderId={param} />,
    }[page] ?? <ErrorState error={{ status: 404, message: 'That page does not exist.' }} title="Page not found" />;
  } else if (route.segments.length === 0) content = <Loading label="Opening the Submitted Run…" />;
  else content = <NotFound runId={contextRunId} />;

  return (
    <div className="app">
      <a className="skip-link" href={route.hash} onClick={(e) => { e.preventDefault(); focusElement(document.getElementById('main')); }}>Skip to content</a>
      <aside className={`sidebar ${menuOpen ? 'open' : ''}`}>
        <div className="sidebar-top">
          <Brand />
          <button type="button" className="menu-toggle" aria-expanded={menuOpen} aria-controls="primary-nav" onClick={() => setMenuOpen((v) => !v)}>
            <span aria-hidden="true">{menuOpen ? '✕' : '☰'}</span><span className="sr-only">Menu</span>
          </button>
        </div>
        <nav id="primary-nav" aria-label="Primary">
          <RunBadge run={run ?? runs.data?.runs.find((r) => r.runId === contextRunId)} submittedRunId={submittedRunId} />
          {contextRunId && NAV.map((group) => (
            <div className="nav-group" key={group.group}>
              <p className="nav-heading">{group.group}</p>
              <ul>
                {group.items.map((item) => (
                  <li key={item.page}>
                    <a href={item.to ? item.to(contextRunId) : runHref(contextRunId, item.page)} aria-current={activePage === item.page ? 'page' : undefined}>
                      {item.part && <span className="nav-part" aria-hidden="true">{item.part}</span>}
                      <span>{item.part && <span className="sr-only">Part {item.part}: </span>}{item.label}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
          <div className="nav-group">
            <p className="nav-heading">Simulation</p>
            <ul><li><a href={href('runs')} aria-current={section === 'runs' ? 'page' : undefined}><span>Runs & new simulation</span></a></li></ul>
          </div>
        </nav>
        <p className="sidebar-foot">Fictional educational prototype. Not affiliated with IGA or any retailer.</p>
      </aside>
      <div className="content">
        {inRun && run && submittedRunId && runId !== submittedRunId && (
          <div className="run-banner" role="note">
            <strong>Verification run {runId}.</strong> This is not the Submitted Run; its figures are its own.
            <a href={runHref(submittedRunId, page === 'day' ? 'overview' : (NAV.flatMap((g) => g.items).some((i) => i.page === page) ? page : 'overview'))}>Open the Submitted Run</a>
          </div>
        )}
        <main id="main" tabIndex={-1}>{content}</main>
        <footer className="page-foot">
          <span>Clocktower Market · remote manager console</span>
          {contextRunId && <span>Run <code>{contextRunId}</code></span>}
        </footer>
      </div>
    </div>
  );
}
