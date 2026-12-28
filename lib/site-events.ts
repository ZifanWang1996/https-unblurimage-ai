import { automated, mayReport } from './shipsite-events';
type Scalar = string | number | boolean;
export function track(name: string, props: Record<string, Scalar> = {}, beacon = false) {
  // Keep this site's existing events first-party only and let the SDK detect this report.
  try {
    if (!mayReport()) return;
    const version = process.env.NEXT_PUBLIC_SHIPSITE_VERSION_ID;
    const data = { ...props, ...(automated() ? { probe: 1 } : {}), ...(version ? { site_version_id: version } : {}) };
    const body = JSON.stringify({ name: name === 'download' ? 'export' : name, path: location.pathname, props: data });
    const endpoint = '/api/_site/events';
    if (beacon && navigator.sendBeacon?.(endpoint, body)) return;
    void window.fetch(endpoint, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(() => {});
  } catch { /* Measurement must not interrupt a photo export. */ }
}
