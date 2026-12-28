const paths = new Set(['/', '/pricing/', '/contact/', '/privacy/', '/terms/', '/refund/']);
const names = new Set(['page_view', 'price_view', 'task_start', 'task_complete', 'task_error', 'download', 'export', 'tool_job']);
const choices = {
  tool: ['correct-photo'], lane: ['device'], reason: ['processing_failed'],
  outcome: ['ok', 'error', 'stopped'], next: ['play', 'download', 'adjust', 'retry', 'another', 'leave'],
  fmt: ['jpg', 'png', 'webp'], format: ['jpg'],
};

export async function storeEvent(request, env) {
  const respond = status => new Response(null, { status, headers: { 'Cache-Control': 'no-store' } });
  if (request.method !== 'POST') return respond(405);
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return respond(403);
  if (request.headers.get('DNT') === '1' || request.headers.get('Sec-GPC') === '1') return respond(204);
  const reader = request.body?.getReader();
  if (!reader) return respond(400);
  const decoder = new TextDecoder();
  let text = '', bytes = 0, event;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 2048) { await reader.cancel(); return respond(413); }
      text += decoder.decode(value, { stream: true });
    }
    event = JSON.parse(text + decoder.decode());
  } catch { return respond(400); }
  if (!names.has(event?.name) || !paths.has(event.path)) return respond(400);
  const input = event.props ?? {};
  const props = {};
  if (input.probe === 1 || request.headers.get('X-Shipsite-Probe') === '1' || request.headers.has('X-Shipsite-Qa-Visit')) props.probe = 1;
  if (typeof input.site_version_id === 'string' && /^ver_[A-Za-z0-9_.-]{1,124}$/.test(input.site_version_id)) props.site_version_id = input.site_version_id;
  for (const [key, allowed] of Object.entries(choices)) {
    if (allowed.includes(input[key])) props[key] = input[key];
  }
  if (typeof input.entrance === 'boolean') props.entrance = input.entrance;
  for (const [key, max] of [['ms', 3600000], ['megapixels', 24]]) {
    if (Number.isFinite(input[key]) && input[key] >= 0 && input[key] <= max) props[key] = input[key];
  }
  try {
    await env.DB.prepare('INSERT INTO shipsite_events (id, name, path, props, occurred_at, sid) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(crypto.randomUUID(), event.name === 'download' ? 'export' : event.name, event.path, JSON.stringify(props), new Date().toISOString(), '').run();
    return respond(204);
  } catch { return respond(503); }
}
