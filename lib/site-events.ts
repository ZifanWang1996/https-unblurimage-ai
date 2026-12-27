type Scalar = string | number | boolean;
export function track(name: string, props: Record<string, Scalar> = {}, beacon = false) {
  const body = JSON.stringify({ name, path: location.pathname, props });
  const endpoint = '/api/_site/events';
  if (beacon && navigator.sendBeacon?.(endpoint, body)) return;
  void fetch(endpoint, { method: 'POST', body, keepalive: true, credentials: 'omit' }).catch(() => {});
}
