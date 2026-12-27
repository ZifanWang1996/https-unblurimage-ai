const reply = (status, body) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

export async function storeContact(request, env) {
  if (request.method !== 'POST') return reply(405, { error: 'method_not_allowed' });
  const origin = request.headers.get('Origin');
  if (origin && origin !== new URL(request.url).origin) return reply(403, { error: 'invalid_origin' });
  if (!env.DB) return reply(503, { error: 'contact_unavailable' });
  let data;
  try {
    const reader = request.body?.getReader();
    if (!reader) return reply(400, { error: 'invalid_message' });
    let size = 0;
    const decoder = new TextDecoder();
    let text = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32768) {
        await reader.cancel();
        return reply(413, { error: 'message_too_large' });
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    const type = request.headers.get('Content-Type') || '';
    data = type.includes('application/json') ? JSON.parse(text) : Object.fromEntries(new URLSearchParams(text));
  } catch {
    return reply(400, { error: 'invalid_message' });
  }
  const field = (key) => typeof data?.[key] === 'string' ? data[key].trim() : '';
  const email = field('email'), message = field('message'), name = field('name');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || !message || message.length > 5000 || name.length > 200) {
    return reply(400, { error: 'invalid_message' });
  }
  const visitor = (env.SHIPSITE_ENVIRONMENT === 'preview' && request.headers.get('x-shipsite-qa-visit')) || request.headers.get('CF-Connecting-IP') || 'unknown';
  const hex = bytes => Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  const visitorKey = hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(visitor.slice(0, 256)))));
  const id = `msg_${hex(crypto.getRandomValues(new Uint8Array(8)))}`;
  const now = new Date();
  try {
    const result = await env.DB.prepare(`INSERT INTO shipsite_contact_messages (id, path, payload, created_at, visitor_key)
      SELECT ?, ?, ?, ?, ? WHERE (SELECT COUNT(*) FROM shipsite_contact_messages WHERE visitor_key = ? AND created_at >= ?) < 3`)
      .bind(id, '/contact/', JSON.stringify({ name, email, message }), now.toISOString(), visitorKey, visitorKey, new Date(now.getTime() - 86400000).toISOString()).run();
    return result.meta.changes ? reply(201, { ok: true, id }) : reply(429, { error: 'rate_limited' });
  } catch {
    return reply(503, { error: 'contact_unavailable' });
  }
}
