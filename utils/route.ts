import { useCallback, useEffect, useState } from 'react';

/** The four sections in the menu. Words comes later. */
export const SECTIONS = ['practice', 'journey', 'history', 'profile'] as const;
export type Section = typeof SECTIONS[number];

export const SECTION_LABELS: Record<Section, string> = {
  practice: 'Practice',
  journey: 'Journey',
  history: 'History',
  profile: 'Profile',
};

/** A place in the app that has its own address, so the back button and links work. */
export type Route =
  | { name: Section }
  | { name: 'session'; id: string };

export const routeHref = (route: Route) =>
  route.name === 'session' ? `#/session/${encodeURIComponent(route.id)}` : `#/${route.name}`;

export const parseRoute = (hash: string): Route => {
  const [, first, second] = hash.replace(/^#/, '').split('/');
  if (first === 'session' && second) return { name: 'session', id: decodeURIComponent(second) };
  return (SECTIONS as readonly string[]).includes(first) ? { name: first as Section } : { name: 'practice' };
};

/** The current route from the address bar, and a way to move to another one. */
export const useHashRoute = () => {
  const [route, setRoute] = useState<Route>(() => parseRoute(window.location.hash));

  useEffect(() => {
    const onChange = () => setRoute(parseRoute(window.location.hash));
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);

  const go = useCallback((next: Route) => {
    const href = routeHref(next);
    if (window.location.hash !== href) window.location.hash = href;
    setRoute(next);
    window.scrollTo(0, 0);
  }, []);

  return { route, go };
};
