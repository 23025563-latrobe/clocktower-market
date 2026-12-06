import { useId, useMemo, useRef, useState } from 'react';
import { focusElement, navigate, sectionHref } from '../router.jsx';

export function Loading({ label = 'Loading stored run history…' }) {
  return (
    <div className="state state-loading" role="status" aria-live="polite">
      <span className="spinner" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

export function ErrorState({ error, onRetry, title = 'This view could not be loaded' }) {
  return (
    <div className="state state-error" role="alert">
      <h2>{title}</h2>
      <p>{error?.message ?? 'Unknown error.'}</p>
      {error?.status !== 404 && <p className="muted">Check that the API server is running (see the terminal where you started it for its port), then try again.</p>}
      {onRetry && <button type="button" className="btn" onClick={onRetry}>Try again</button>}
    </div>
  );
}

export function Empty({ title, children }) {
  return (
    <div className="state state-empty">
      <p className="state-title">{title}</p>
      {children && <p className="muted">{children}</p>}
    </div>
  );
}

/**
 * Renders loading / error / data for a useApi result. Data is only shown stale while
 * a request for the same context (for example the next page of one list) loads.
 */
export function Async({ resource, children, loadingLabel }) {
  if (resource.status === 'error') return <ErrorState error={resource.error} onRetry={resource.retry} />;
  if (!resource.data) return <Loading label={loadingLabel} />;
  return <div className={resource.stale ? 'is-stale' : undefined} aria-busy={resource.stale}>{children(resource.data)}</div>;
}

export function PageHeader({ eyebrow, title, question, children, actions }) {
  return (
    <header className="page-header">
      <div>
        {eyebrow && <p className="eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        {question && <p className="client-question"><span>Client question</span>{question}</p>}
        {children && <div className="page-lede">{children}</div>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </header>
  );
}

export function Section({ title, description, children, id, aside }) {
  return (
    <section className="section" id={id} aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="section-head">
        <div>
          <h2 id={id ? `${id}-title` : undefined}>{title}</h2>
          {description && <p className="section-desc">{description}</p>}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Card({ title, subtitle, children, className = '', footer }) {
  return (
    <div className={`card ${className}`}>
      {(title || subtitle) && (
        <div className="card-head">
          {title && <h3>{title}</h3>}
          {subtitle && <p>{subtitle}</p>}
        </div>
      )}
      {children}
      {footer && <div className="card-foot">{footer}</div>}
    </div>
  );
}

/**
 * A headline figure. `href` opens another page; `section` + `route` instead move to a
 * section of the current page without leaving the route (kept as ?section= in the URL).
 */
export function Kpi({ label, value, note, href, section, route, tone, title }) {
  const target = section && route ? sectionHref(route, section) : href;
  const body = (
    <>
      <span className="kpi-label">{label}</span>
      <span className="kpi-value">{value}</span>
      {note && <span className="kpi-note">{note}</span>}
      {target && <span className="kpi-trace" aria-hidden="true">{section ? 'Show ↓' : 'Trace →'}</span>}
    </>
  );
  const className = `kpi ${tone ? `kpi-${tone}` : ''}`;
  if (!target) return <div className={className}>{body}</div>;
  const onClick = section ? (event) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
    event.preventDefault();
    navigate(target, { replace: true });
    focusElement(document.getElementById(section));
  } : undefined;
  return <a className={`${className} kpi-link`} href={target} onClick={onClick} title={title ?? (section ? 'Show the records behind this figure on this page' : 'Open the evidence behind this figure')}>{body}</a>;
}

export function KpiGrid({ children, columns }) {
  return <div className="kpi-grid" style={columns ? { '--kpi-cols': columns } : undefined}>{children}</div>;
}

const STATUS_ICON = { pass: '✓', fail: '✕', warn: '!', info: 'i', neutral: '•' };
export function Status({ tone = 'neutral', children }) {
  return <span className={`status status-${tone}`}><span className="status-icon" aria-hidden="true">{STATUS_ICON[tone]}</span>{children}</span>;
}

export function Tag({ children, tone }) {
  return <span className={`tag ${tone ? `tag-${tone}` : ''}`}>{children}</span>;
}

const BASIS = {
  constraint: { label: 'Client constraint', tone: 'constraint' },
  observed: { label: 'Observed evidence', tone: 'observed' },
  assumption: { label: 'Our assumption', tone: 'assumption' },
  measured: { label: 'Measured in this run', tone: 'measured' },
};
export function Basis({ kind }) {
  const b = BASIS[kind] ?? BASIS.assumption;
  return <span className={`basis basis-${b.tone}`}>{b.label}</span>;
}
export function BasisLegend() {
  return (
    <ul className="basis-legend" aria-label="How to read the basis labels">
      <li><Basis kind="constraint" /> fixed by the client brief</li>
      <li><Basis kind="observed" /> taken from a cited public source</li>
      <li><Basis kind="assumption" /> a modelling choice for this fictional store</li>
      <li><Basis kind="measured" /> a result recorded in this run</li>
    </ul>
  );
}

/**
 * Data table. columns: [{ key, label, align, render(row), sortValue(row), width }]
 * Sorting is client-side on already-loaded rows; it never changes stored data.
 */
export function DataTable({ columns, rows, caption, initialSort, rowKey, empty = 'No records.', dense, maxHeight, footer }) {
  const [sort, setSort] = useState(initialSort ?? null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    const column = columns.find((c) => c.key === sort.key);
    if (!column) return rows;
    const get = column.sortValue ?? ((row) => row[column.key]);
    return [...rows].sort((a, b) => {
      const x = get(a); const y = get(b);
      if (x === y) return 0;
      if (x === null || x === undefined) return 1;
      if (y === null || y === undefined) return -1;
      const result = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.dir === 'asc' ? result : -result;
    });
  }, [rows, sort, columns]);
  const toggle = (key) => setSort((current) => (current?.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }));
  if (rows.length === 0) return <Empty title={empty} />;
  return (
    <div className={`table-wrap ${dense ? 'table-dense' : ''}`} style={maxHeight ? { maxHeight } : undefined} tabIndex={maxHeight ? 0 : undefined} role={maxHeight ? 'region' : undefined} aria-label={maxHeight ? caption : undefined}>
      <table>
        {caption && <caption className="sr-only">{caption}</caption>}
        <thead>
          <tr>
            {columns.map((c) => {
              const active = sort?.key === c.key;
              return (
                <th key={c.key} scope="col" className={c.align === 'right' ? 'num' : undefined} style={c.width ? { width: c.width } : undefined}
                  aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sortable === false ? c.label : (
                    <button type="button" className="th-sort" onClick={() => toggle(c.key)}>
                      {c.label}<span aria-hidden="true" className="sort-mark">{active ? (sort.dir === 'asc' ? '▲' : '▼') : ''}</span>
                    </button>
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row, index) => (
            <tr key={rowKey ? rowKey(row) : index}>
              {columns.map((c) => <td key={c.key} className={c.align === 'right' ? 'num' : undefined}>{c.render ? c.render(row) : row[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
        {footer && <tfoot>{footer}</tfoot>}
      </table>
    </div>
  );
}

/**
 * WAI-ARIA tabs: one tab stop for the group, arrow keys / Home / End move between tabs,
 * and each tab controls the panel rendered by <TabPanel id={panelId}>.
 */
export function Tabs({ tabs, active, onChange, label, panelId }) {
  const listRef = useRef(null);
  const baseId = useId();
  const tabId = (id) => `${baseId}-tab-${id}`;
  const move = (event) => {
    const index = tabs.findIndex((t) => t.id === active);
    const next = { ArrowRight: index + 1, ArrowLeft: index - 1, Home: 0, End: tabs.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const tab = tabs[(next + tabs.length) % tabs.length];
    onChange(tab.id);
    requestAnimationFrame(() => listRef.current?.querySelector(`[data-tab="${tab.id}"]`)?.focus());
  };
  return (
    <div className="tabs" role="tablist" aria-label={label} ref={listRef} onKeyDown={move}>
      {tabs.map((tab) => (
        <button key={tab.id} id={tabId(tab.id)} data-tab={tab.id} type="button" role="tab" aria-selected={active === tab.id} aria-controls={panelId}
          tabIndex={active === tab.id ? 0 : -1} className={active === tab.id ? 'tab active' : 'tab'} onClick={() => onChange(tab.id)}>
          {tab.label}{tab.count !== undefined && <span className="tab-count">{tab.count}</span>}
        </button>
      ))}
    </div>
  );
}

/** The panel controlled by a <Tabs panelId=…> group. */
export function TabPanel({ id, label, children }) {
  return <div role="tabpanel" id={id} aria-label={label} tabIndex={-1} className="tab-panel">{children}</div>;
}

/** Wraps a dense table so a narrow screen scrolls the table, not the whole page. */
export function ScrollTable({ label, children }) {
  return <div className="table-scroll" role="region" aria-label={label} tabIndex={0}>{children}</div>;
}

/** Label / value pairs for record detail panels. */
export function Facts({ items, columns = 2 }) {
  return (
    <dl className="facts" style={{ '--fact-cols': columns }}>
      {items.filter(Boolean).map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Callout({ tone = 'info', title, children }) {
  return (
    <div className={`callout callout-${tone}`}>
      {title && <p className="callout-title">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

/** Equation strip used by the reconciliation views: a + b - c = d. */
export function Equation({ terms }) {
  return (
    <div className="equation" role="group" aria-label="Reconciliation">
      {terms.map((term, index) => (
        <div key={term.label} className={`eq-term ${term.result ? 'eq-result' : ''}`}>
          {index > 0 && <span className="eq-op" aria-hidden="true">{term.op ?? '+'}</span>}
          <span className="eq-body">
            <span className="eq-value">{term.value}</span>
            <span className="eq-label">{term.label}</span>
          </span>
        </div>
      ))}
    </div>
  );
}

export function Pager({ offset, limit, total, onChange }) {
  if (total <= limit) return null;
  const page = Math.floor(offset / limit) + 1;
  const pages = Math.ceil(total / limit);
  return (
    <nav className="pager" aria-label="Pages">
      <button type="button" className="btn btn-quiet" disabled={offset === 0} onClick={() => onChange(Math.max(0, offset - limit))}>← Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="btn btn-quiet" disabled={offset + limit >= total} onClick={() => onChange(offset + limit)}>Next →</button>
    </nav>
  );
}
