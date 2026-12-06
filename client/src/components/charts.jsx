// Hand-built SVG charts (no chart library, works offline). Conventions: thin marks,
// 4px rounded data ends, hairline grid, one y-axis, a legend whenever there is more
// than one series, hover AND keyboard tooltips, and a table view under most charts so
// values are not reachable only by hovering. Text always uses text colours; only marks
// carry series colour (each series colour has at least 3:1 contrast with white).
import { useId, useRef, useState } from 'react';

export const SERIES = { blue: 'var(--series-1)', orange: 'var(--series-2)', aqua: 'var(--series-3)' };
export const DAY_TYPE_COLOR = { weekday: SERIES.blue, saturday: SERIES.orange, sunday: SERIES.aqua };

/** Axis scale with round tick values: returns { max, ticks }. */
function scaleFor(dataMax, target = 4) {
  if (!(dataMax > 0)) return { max: 1, ticks: [0, 1] };
  const raw = dataMax / target;
  const power = 10 ** Math.floor(Math.log10(raw));
  const candidates = power >= 1 && power < 10 ? [1, 2, 5, 10] : [1, 2, 2.5, 5, 10];
  const step = (candidates.find((c) => c * power >= raw) ?? 10) * power;
  const max = Math.ceil(dataMax / step - 1e-9) * step;
  const ticks = [];
  for (let t = 0; t <= max + step / 2; t += step) ticks.push(Math.round(t * 1000) / 1000);
  return { max, ticks };
}

function useMeasure() {
  const ref = useRef(null);
  const [width, setWidth] = useState(720);
  const attach = (node) => {
    if (ref.current?.observer) ref.current.observer.disconnect();
    if (!node) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(280, Math.round(entry.contentRect.width))));
    observer.observe(node);
    ref.current = { observer };
  };
  return [attach, width];
}

export function Legend({ items }) {
  return (
    <ul className="legend">
      {items.map((item) => (
        <li key={item.label}><span className={`legend-key ${item.line ? 'legend-line' : ''}`} style={{ background: item.color }} aria-hidden="true" />{item.label}</li>
      ))}
    </ul>
  );
}

export function ChartFrame({ title, subtitle, legend, children, table, note }) {
  return (
    <figure className="chart">
      <figcaption>
        <span className="chart-title">{title}</span>
        {subtitle && <span className="chart-subtitle">{subtitle}</span>}
      </figcaption>
      {legend && <Legend items={legend} />}
      {children}
      {note && <p className="chart-note">{note}</p>}
      {table && (
        <details className="chart-table">
          <summary>View as table</summary>
          {table}
        </details>
      )}
    </figure>
  );
}

function Tooltip({ x, width, children }) {
  const left = Math.min(Math.max(x, 90), width - 90);
  return <div className="chart-tip" style={{ left }} role="status">{children}</div>;
}

/**
 * Column chart for a sequence (days, hours).
 * data: [{ key, label, value, color?, tip: [{label, value}] , marker? }]
 */
export function ColumnChart({ data, height = 220, format = String, onSelect, selectedKey, ariaLabel, xTick = (d) => d.label, xEvery, yLabel }) {
  const [attach, width] = useMeasure();
  const [active, setActive] = useState(null);
  const id = useId();
  const margin = { top: yLabel ? 24 : 12, right: 8, bottom: 26, left: 52 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const { max, ticks } = scaleFor(Math.max(...data.map((d) => d.value), 0), height < 130 ? 2 : 4);
  const band = innerW / Math.max(data.length, 1);
  const barW = Math.max(2, Math.min(24, band - 2));
  const y = (v) => innerH - (v / max) * innerH;
  const every = xEvery ?? Math.max(1, Math.ceil(data.length / Math.max(4, Math.floor(innerW / 46))));
  const current = active !== null ? data[active] : null;
  const move = (delta) => setActive((i) => Math.min(data.length - 1, Math.max(0, (i ?? (delta > 0 ? -1 : data.length)) + delta)));
  const onKey = (event) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); move(1); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); move(-1); }
    else if (event.key === 'Home') { event.preventDefault(); setActive(0); }
    else if (event.key === 'End') { event.preventDefault(); setActive(data.length - 1); }
    else if ((event.key === 'Enter' || event.key === ' ') && current && onSelect) { event.preventDefault(); onSelect(current); }
    else if (event.key === 'Escape') setActive(null);
  };
  return (
    <div className="chart-plot" ref={attach} tabIndex={0} role="group" aria-roledescription="chart" aria-describedby={`${id}-hint`}
      aria-label={ariaLabel} onKeyDown={onKey} onBlur={() => setActive(null)} onMouseLeave={() => setActive(null)}>
      <span id={`${id}-hint`} className="sr-only">Use left and right arrow keys to read values{onSelect ? ', Enter to open the record' : ''}.</span>
      <svg width={width} height={height} aria-hidden="true">
        <g transform={`translate(${margin.left},${margin.top})`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={innerW} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis-line' : 'grid-line'} />
              <text x={-8} y={y(t)} dy="0.32em" textAnchor="end" className="axis-text">{format(t)}</text>
            </g>
          ))}
          {data.map((d, i) => {
            const x = i * band + (band - barW) / 2;
            const h = Math.max(d.value > 0 ? 1 : 0, innerH - y(d.value));
            const r = Math.min(4, barW / 2, h);
            const top = innerH - h;
            const isActive = i === active;
            const isSelected = selectedKey !== undefined && d.key === selectedKey;
            return (
              <g key={d.key}>
                {h > 0 && <path d={`M${x},${innerH} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${innerH} Z`}
                  fill={d.color ?? SERIES.blue} opacity={active !== null && !isActive ? 0.55 : 1} />}
                {isSelected && <rect x={x - 2} y={-4} width={barW + 4} height={innerH + 4} className="selected-band" />}
                {d.marker && <circle cx={x + barW / 2} cy={Math.max(5, top - 7)} r={3.5} className="marker-dot" />}
                <rect x={i * band} y={0} width={band} height={innerH} fill="transparent" style={{ cursor: onSelect ? 'pointer' : 'default' }}
                  onMouseEnter={() => setActive(i)} onClick={() => onSelect?.(d)} />
                {i % every === 0 && <text x={i * band + band / 2} y={innerH + 17} textAnchor="middle" className="axis-text">{xTick(d)}</text>}
              </g>
            );
          })}
          {yLabel && <text x={-margin.left + 2} y={-12} className="axis-title">{yLabel}</text>}
        </g>
      </svg>
      {current && (
        <Tooltip x={margin.left + active * band + band / 2} width={width}>
          <strong>{current.tipTitle ?? current.label}</strong>
          {(current.tip ?? [{ label: yLabel ?? 'Value', value: format(current.value) }]).map((row) => (
            <span key={row.label} className="tip-row"><b>{row.value}</b> {row.label}</span>
          ))}
          {onSelect && <span className="tip-hint">Click or press Enter to open</span>}
        </Tooltip>
      )}
    </div>
  );
}

/** Multi-series line chart on a shared x (hours or days). series: [{ name, color, values: [{x, y}] }] */
export function LineChart({ series, height = 220, format = String, xFormat = String, ariaLabel, xEvery = 2, yLabel, markers = [], stepped = false }) {
  const [attach, width] = useMeasure();
  const [active, setActive] = useState(null);
  const margin = { top: yLabel ? 24 : 12, right: 14, bottom: 26, left: 52 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;
  const xs = series[0]?.values.map((v) => v.x) ?? [];
  const { max, ticks } = scaleFor(Math.max(...series.flatMap((s) => s.values.map((v) => v.y)), 0));
  const x = (i) => (xs.length > 1 ? (i / (xs.length - 1)) * innerW : innerW / 2);
  const y = (v) => innerH - (v / max) * innerH;
  const path = (values) => values.map((v, i) => {
    if (i === 0) return `M${x(i)},${y(v.y)}`;
    return stepped ? `H${x(i)} V${y(v.y)}` : `L${x(i)},${y(v.y)}`;
  }).join(' ');
  const onMove = (event) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const px = event.clientX - rect.left - margin.left;
    setActive(Math.min(xs.length - 1, Math.max(0, Math.round((px / innerW) * (xs.length - 1)))));
  };
  const onKey = (event) => {
    if (event.key === 'ArrowRight') { event.preventDefault(); setActive((i) => Math.min(xs.length - 1, (i ?? -1) + 1)); }
    else if (event.key === 'ArrowLeft') { event.preventDefault(); setActive((i) => Math.max(0, (i ?? xs.length) - 1)); }
    else if (event.key === 'Escape') setActive(null);
  };
  const tickEvery = Math.max(xEvery, Math.ceil(xs.length / Math.max(4, Math.floor(innerW / 46))));
  return (
    <div className="chart-plot" ref={attach} tabIndex={0} role="group" aria-roledescription="chart" aria-label={`${ariaLabel}. Use left and right arrow keys to read values.`}
      onKeyDown={onKey} onBlur={() => setActive(null)} onMouseLeave={() => setActive(null)} onMouseMove={onMove}>
      <svg width={width} height={height} aria-hidden="true">
        <g transform={`translate(${margin.left},${margin.top})`}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={0} x2={innerW} y1={y(t)} y2={y(t)} className={t === 0 ? 'axis-line' : 'grid-line'} />
              <text x={-8} y={y(t)} dy="0.32em" textAnchor="end" className="axis-text">{format(t)}</text>
            </g>
          ))}
          {xs.map((value, i) => (i % tickEvery === 0 ? <text key={value} x={x(i)} y={innerH + 17} textAnchor="middle" className="axis-text">{xFormat(value)}</text> : null))}
          {active !== null && <line x1={x(active)} x2={x(active)} y1={0} y2={innerH} className="crosshair" />}
          {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />)}
          {markers.map((m) => {
            const index = xs.indexOf(m.x);
            return index < 0 ? null : <circle key={`${m.x}-${m.label}`} cx={x(index)} cy={y(m.y)} r={4.5} className="marker-dot ringed" />;
          })}
          {active !== null && series.map((s) => <circle key={s.name} cx={x(active)} cy={y(s.values[active].y)} r={4} fill={s.color} className="ringed" />)}
          {yLabel && <text x={-margin.left + 2} y={-12} className="axis-title">{yLabel}</text>}
        </g>
      </svg>
      {active !== null && (
        <Tooltip x={margin.left + x(active)} width={width}>
          <strong>{xFormat(xs[active])}</strong>
          {series.map((s) => (
            <span key={s.name} className="tip-row"><span className="tip-key" style={{ background: s.color }} /><b>{format(s.values[active].y)}</b> {s.name}</span>
          ))}
          {markers.filter((m) => m.x === xs[active]).map((m) => <span key={m.label} className="tip-row tip-flag">{m.label}</span>)}
        </Tooltip>
      )}
    </div>
  );
}

/** Ranked horizontal bars in plain HTML: label, bar, value. rows: [{ key, label, sub, value, href, note }] */
export function BarList({ rows, format = String, color = SERIES.blue, max, valueLabel = 'Value', labelHeader = 'Item' }) {
  const top = max ?? Math.max(...rows.map((r) => r.value), 0);
  return (
    <table className="barlist">
      <thead className="sr-only"><tr><th scope="col">{labelHeader}</th><th scope="col">{valueLabel}</th></tr></thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.key ?? row.label}>
            <th scope="row">
              {row.href ? <a href={row.href}>{row.label}</a> : row.label}
              {row.sub && <span className="barlist-sub">{row.sub}</span>}
            </th>
            <td>
              <span className="barlist-track" aria-hidden="true">
                <span className="barlist-fill" style={{ width: `${top > 0 ? Math.max(row.value > 0 ? 1.5 : 0, (row.value / top) * 100) : 0}%`, background: row.color ?? color }} />
              </span>
              <span className="barlist-value">{format(row.value)}{row.note && <span className="barlist-note"> {row.note}</span>}</span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/** One whole split into labelled parts (budget used / unused, mission mix). parts: [{ label, value, color, display }] */
export function SegmentedBar({ parts, ariaLabel, tall = true }) {
  const total = parts.reduce((a, p) => a + p.value, 0);
  return (
    <div className="segbar-wrap">
      <div className={`segbar ${tall ? 'segbar-tall' : ''}`} role="img" aria-label={`${ariaLabel}: ${parts.map((p) => `${p.label} ${p.display}`).join(', ')}`}>
        {parts.filter((p) => p.value > 0).map((p) => {
          const share = total > 0 ? (p.value / total) * 100 : 0;
          return (
            <span key={p.label} className="segbar-part" style={{ width: `${share}%`, background: p.color, color: p.ink ?? '#fff' }} title={`${p.label}: ${p.display}`}>
              {tall && share > 14 && <span>{p.display}</span>}
            </span>
          );
        })}
      </div>
      <Legend items={parts.map((p) => ({ label: `${p.label} · ${p.display}`, color: p.color }))} />
    </div>
  );
}

/** Tiny inline trend used inside tables and tiles. */
export function Sparkline({ values, width = 96, height = 24, color = 'var(--ink-3)' }) {
  if (!values.length) return null;
  const max = Math.max(...values, 1);
  const step = values.length > 1 ? width / (values.length - 1) : width;
  const d = values.map((v, i) => `${i === 0 ? 'M' : 'L'}${(i * step).toFixed(1)},${(height - 2 - (v / max) * (height - 4)).toFixed(1)}`).join(' ');
  return <svg width={width} height={height} className="sparkline" aria-hidden="true"><path d={d} fill="none" stroke={color} strokeWidth={1.5} strokeLinejoin="round" /></svg>;
}
