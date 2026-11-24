// Loads Apple's MapKit JS once and signs in with a short-lived token from our server (/api/mapkit-token).
// Resolves to the `mapkit` global, or null when maps aren't set up yet (no Apple key) or can't load,
// so every page works without the map.
let loading: Promise<any | null> | null = null;

async function token(): Promise<string | null> {
  try {
    const r = await fetch('/api/mapkit-token', { credentials: 'same-origin' });
    if (!r.ok) return null;
    return (await r.json())?.received?.token || null;
  } catch { return null; }
}

export function loadMapKit(): Promise<any | null> {
  if (loading) return loading;
  loading = (async () => {
    const first = await token();
    if (!first) return null;                       // no key yet: no map, no script download
    const w = window as any;
    if (!w.mapkit) {
      await new Promise<void>((resolve, reject) => {
        const s = document.createElement('script');
        s.src = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js';
        s.crossOrigin = 'anonymous';
        s.dataset['libraries'] = 'map,annotations,overlays,services';
        s.dataset['callback'] = '__crawlrMapkitReady';
        w.__crawlrMapkitReady = () => resolve();
        s.onerror = () => reject(new Error('mapkit failed to load'));
        document.head.appendChild(s);
      }).catch(() => null);
    }
    if (!w.mapkit) return null;
    let next: string | null = first;
    w.mapkit.init({
      authorizationCallback: async (done: (t: string) => void) => {
        const t = next || await token(); next = null;
        if (t) done(t);
      },
      language: 'en-GB',
    });
    return w.mapkit;
  })();
  return loading;
}

export function appleMapsLink(lat: number, lng: number, name: string) {
  return `https://maps.apple.com/?daddr=${lat},${lng}&q=${encodeURIComponent(name)}&dirflg=w`;
}

export function googleMapsLink(lat: number, lng: number) {
  return `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=walking`;
}

export const isApple = (() => {
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod|Macintosh/.test(ua);
})();
