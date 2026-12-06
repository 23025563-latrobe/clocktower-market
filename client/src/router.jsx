import { useEffect, useState } from 'react';

// Minimal hash router: no dependency, works from a static file server and keeps
// every evidence view addressable by URL. Routes always start with "#/". Page
// sections are addressed with a "section" query parameter (never a bare "#id"
// fragment, which would replace the route), and list filters live in the query too,
// so a refresh, a shared link or the browser Back button restores the same view.
const parse = () => {
  const raw = window.location.hash.replace(/^#/, '') || '/';
  const [path, query = ''] = raw.split('?');
  return { path, hash: `#${raw}`, segments: path.split('/').filter(Boolean).map(decodeURIComponent), query: new URLSearchParams(query) };
};

const ROUTE_EVENT = 'app:route';
let lastRouteHash = window.location.hash.startsWith('#/') ? window.location.hash : null;

export function useRoute() {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const onChange = () => {
      const raw = window.location.hash.replace(/^#/, '');
      // A bare fragment such as "#main" (an old bookmark, an extension or a stray
      // in-page link) must not destroy the current route: restore the route and,
      // if the fragment names an element on the page, move to that element instead.
      if (raw && !raw.startsWith('/')) {
        if (lastRouteHash) window.history.replaceState(window.history.state, '', lastRouteHash);
        const target = document.getElementById(decodeURIComponent(raw));
        if (target) focusElement(target);
        setRoute(parse());
        return;
      }
      lastRouteHash = window.location.hash || null;
      setRoute(parse());
    };
    window.addEventListener('hashchange', onChange);
    window.addEventListener(ROUTE_EVENT, onChange);
    return () => { window.removeEventListener('hashchange', onChange); window.removeEventListener(ROUTE_EVENT, onChange); };
  }, []);
  return route;
}

export const href = (...parts) => `#/${parts.map((p) => encodeURIComponent(p)).join('/')}`;
export const runHref = (runId, ...parts) => href('run', runId, ...parts);

/** Go to a route. With replace, the current history entry is rewritten (used for filters). */
export const navigate = (target, { replace = false } = {}) => {
  const hash = `#${target.replace(/^#/, '')}`;
  if (replace) {
    window.history.replaceState(window.history.state, '', hash);
    lastRouteHash = hash;
    window.dispatchEvent(new Event(ROUTE_EVENT));
  } else {
    window.location.hash = hash.slice(1);
  }
};

/** The current route with some query parameters changed (null or '' removes one). */
export function withQuery(route, changes) {
  const query = new URLSearchParams(route.query);
  for (const [key, val] of Object.entries(changes)) {
    if (val === null || val === undefined || val === '') query.delete(key); else query.set(key, String(val));
  }
  const text = query.toString();
  return `#${route.path}${text ? `?${text}` : ''}`;
}

/** Moves keyboard focus and the viewport to an element without changing the route. */
export function focusElement(element, { smooth = true } = {}) {
  if (!element) return;
  if (!element.hasAttribute('tabindex') && !/^(A|BUTTON|INPUT|SELECT|TEXTAREA)$/.test(element.tagName)) element.setAttribute('tabindex', '-1');
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  element.scrollIntoView({ behavior: reduce || !smooth ? 'auto' : 'smooth', block: 'start' });
  element.focus({ preventScroll: true });
}

/** Link to a section of the current page, kept in the URL as ?section=id. */
export const sectionHref = (route, id) => withQuery(route, { section: id });

/**
 * Scrolls to the section named in the URL once the page content has rendered.
 * `ready` should become true when the data the section depends on has loaded.
 */
export function useSectionFocus(route, ready) {
  const section = route.query.get('section');
  useEffect(() => {
    if (!ready || !section) return undefined;
    let observer = null;
    let timer = null;
    const stop = () => {
      observer?.disconnect();
      clearTimeout(timer);
      for (const type of ['wheel', 'touchstart', 'keydown', 'mousedown']) window.removeEventListener(type, stop);
    };
    const frame = requestAnimationFrame(() => {
      const element = document.getElementById(section);
      if (!element) return;
      focusElement(element, { smooth: false });
      // Charts and tables above the section can still change height after the first
      // scroll. Keep the section aligned until the layout settles or the user scrolls.
      if (typeof ResizeObserver === 'function') {
        observer = new ResizeObserver(() => element.scrollIntoView({ block: 'start' }));
        observer.observe(document.body);
      }
      for (const type of ['wheel', 'touchstart', 'keydown', 'mousedown']) window.addEventListener(type, stop, { passive: true });
      timer = setTimeout(stop, 1500);
    });
    return () => { cancelAnimationFrame(frame); stop(); };
  }, [ready, section, route.path]);
}

/** Where an evidence link object from the API points. */
export function evidenceHref(runId, link) {
  if (!link) return null;
  if (link.kind === 'event') return runHref(runId, 'event', link.eventId);
  if (link.kind === 'order') return runHref(runId, 'order', link.orderId);
  if (link.kind === 'product') return link.day ? `${runHref(runId, 'product', link.productId)}?day=${link.day}` : runHref(runId, 'product', link.productId);
  if (link.kind === 'day') return runHref(runId, 'day', link.day);
  if (link.kind === 'txn') return runHref(runId, 'txn', link.txnId);
  if (link.kind === 'page') return link.section ? `${runHref(runId, link.page)}?section=${encodeURIComponent(link.section)}` : runHref(runId, link.page);
  return null;
}

/** Remembers the last Daily Report opened per run, so the sidebar returns to it. */
export const lastDay = {
  get: (runId) => Number(window.sessionStorage?.getItem(`lastDay:${runId}`)) || 1,
  set: (runId, day) => { try { window.sessionStorage.setItem(`lastDay:${runId}`, String(day)); } catch { /* storage unavailable */ } },
};
