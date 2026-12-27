const limits = { plus: [10, 100], pro: [25, 500] };
const free = { tier: 'free', single_local: true, batch_allowed: false, batch_max: 0, monthly_limit: 0, remaining: 0, reset_at: null, presets: false };
const reply = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const error = (code, status, extra = {}) => reply({ error: code, ...extra }, status);
const iso = value => new Date(value * 1000).toISOString();
const nowSeconds = () => Math.floor(Date.now() / 1000);
async function hash(text) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('');
}
async function session(request, db, now) {
  const token = request.headers.get('Cookie')?.match(/(?:^|;\s*)shipsite_session=([A-Za-z0-9_-]{32,128})(?:;|$)/)?.[1];
  if (!token) return null;
  return db.prepare('SELECT account_id FROM sessions WHERE token_hash = ? AND expires_at > ?').bind(await hash(token), now).first('account_id');
}
function windowFor(anchor, now) {
  const date = new Date(anchor * 1000), current = new Date(now * 1000);
  const offset = (current.getUTCFullYear() - date.getUTCFullYear()) * 12 + current.getUTCMonth() - date.getUTCMonth();
  const at = offset => {
    const month = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offset, 1));
    const last = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 0)).getUTCDate();
    month.setUTCDate(Math.min(last, date.getUTCDate()));
    month.setUTCHours(date.getUTCHours(), date.getUTCMinutes(), date.getUTCSeconds());
    return month.getTime() / 1000;
  };
  const index = at(offset) > now ? offset - 1 : offset;
  return [at(index), at(index + 1)];
}
const validPlan = "status = 'active' AND paid_from <= ? AND paid_until > ?";
const usage = "SELECT COALESCE(SUM(image_count),0) AS used FROM batch_exports WHERE account_id = ? AND quota_start = ? AND (status = 'confirmed' OR (status = 'reserved' AND expires_at > ?))";
async function entitlement(db, account, now) {
  const plan = await db.prepare(`SELECT * FROM plans WHERE account_id = ? AND ${validPlan}`).bind(account, now, now).first();
  if (!plan) return null;
  const [start, next] = windowFor(plan.quota_anchor, now);
  return { ...plan, start, end: Math.min(next, plan.paid_until) };
}
async function remaining(db, plan, now) {
  const used = await db.prepare(usage).bind(plan.account_id, plan.start, now).first('used');
  return Math.max(0, limits[plan.tier][1] - used);
}
export async function getPlan(request, env) {
  if (request.method !== 'GET') return error('method_not_allowed', 405);
  try {
    const now = nowSeconds(), account = await session(request, env.DB, now);
    const plan = account && await entitlement(env.DB, account, now);
    if (!plan) return reply(free);
    const [batch_max, monthly_limit] = limits[plan.tier];
    return reply({ tier: plan.tier, single_local: true, batch_allowed: true, batch_max, monthly_limit, remaining: await remaining(env.DB, plan, now), reset_at: iso(plan.end), presets: plan.tier === 'pro' });
  } catch { return error('plan_unavailable', 503); }
}
async function readBody(request) {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('Content-Type') || '') || !request.body) return null;
  const reader = request.body.getReader();
  const bytes = new Uint8Array(1024);
  let size = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    if (size + value.length > bytes.length) { await reader.cancel(); return null; }
    bytes.set(value, size);
    size += value.length;
  }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, size))); } catch { return null; }
}
const rate = `INSERT INTO rate_limit_windows(scope,subject_hash,window_start,hits,expires_at) VALUES(?,?,?,1,?)
ON CONFLICT(scope,subject_hash,window_start) DO UPDATE SET hits = hits + 1 WHERE hits < ? RETURNING hits`;
const reservationReply = row => reply({ request_id: row.request_id, count: row.image_count, status: row.status, expires_at: iso(row.expires_at) });
export async function batchExport(request, env) {
  if (request.method !== 'POST') return error('method_not_allowed', 405);
  if (request.headers.get('Origin') !== new URL(request.url).origin) return error('origin_denied', 403);
  try {
    const db = env.DB, now = nowSeconds();
    const account = await session(request, db, now);
    if (!account) return error('sign_in_required', 401);
    const input = await readBody(request);
    if (!input || Object.keys(input).length !== 3 || !['reserve', 'confirm', 'release'].includes(input.action) || typeof input.request_id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(input.request_id) || !Number.isInteger(input.count) || input.count < 2 || input.count > 25) return error('invalid_batch_request', 400);
    const { action, count } = input, id = input.request_id.toLowerCase();
    const minute = now - now % 60;
    const network = await hash(request.headers.get('CF-Connecting-IP') || 'local');
    const counters = await db.batch([
      db.prepare('DELETE FROM rate_limit_windows WHERE expires_at <= ?').bind(now),
      db.prepare(rate).bind('batch-network', network, minute, minute + 60, 60),
      db.prepare(rate).bind('batch-account', await hash(account), minute, minute + 60, 30),
    ]);
    if (!counters[1].results.length || !counters[2].results.length) return error('rate_limited', 429);
    const read = () => db.prepare('SELECT * FROM batch_exports WHERE account_id = ? AND request_id = ?').bind(account, id).first();
    const existing = await read();
    if (existing && existing.image_count !== count) return error('request_conflict', 409);
    if (existing?.status === 'confirmed') return action === 'release' ? error('request_conflict', 409) : reservationReply(existing);
    if (existing?.status === 'released') return action === 'release' ? reservationReply(existing) : error('request_conflict', 409);
    if (action !== 'reserve' && !existing) return error('request_conflict', 409);
    if (action === 'release') {
      const released = await db.prepare("UPDATE batch_exports SET status = 'released', finalized_at = ? WHERE account_id = ? AND request_id = ? AND status = 'reserved' RETURNING *").bind(now, account, id).first();
      if (released) return reservationReply(released);
      const row = await read();
      return row?.status === 'released' ? reservationReply(row) : error('request_conflict', 409);
    }
    if (existing && existing.expires_at <= now) return error('reservation_expired', 409);
    const plan = await entitlement(db, account, now);
    if (!plan) return error('paid_plan_required', 403);
    const [max, monthly] = limits[plan.tier];
    if (count > max) return error('batch_limit_exceeded', 422);
    const samePlan = `SELECT 1 FROM plans WHERE account_id = ? AND tier = ? AND quota_anchor = ? AND paid_until = ? AND ${validPlan}`;
    const snapshot = [account, plan.tier, plan.quota_anchor, plan.paid_until, now, now];
    if (action === 'confirm') {
      if (existing.quota_start !== plan.start) return error('reservation_expired', 409);
      const row = await db.prepare(`UPDATE batch_exports SET status = 'confirmed', finalized_at = ? WHERE account_id = ? AND request_id = ? AND status = 'reserved' AND expires_at > ? AND EXISTS (${samePlan}) RETURNING *`).bind(now, account, id, now, ...snapshot).first() || await read();
      return row?.status === 'confirmed' ? reservationReply(row) : error('request_conflict', 409);
    }
    const row = existing || await db.prepare(`INSERT INTO batch_exports(account_id,request_id,image_count,quota_start,quota_end,status,expires_at)
      SELECT ?,?,?,?,?,'reserved',? WHERE EXISTS (${samePlan}) AND (${usage}) + ? <= ?
      ON CONFLICT(account_id,request_id) DO NOTHING RETURNING *`).bind(account, id, count, plan.start, plan.end, Math.min(now + 600, plan.end), ...snapshot, account, plan.start, now, count, monthly).first() || await read();
    if (!row) {
      const current = await entitlement(db, account, now);
      return current ? error('quota_exceeded', 429, { remaining: await remaining(db, current, now), reset_at: iso(current.end) }) : error('paid_plan_required', 403);
    }
    if (row.image_count !== count || row.status === 'released') return error('request_conflict', 409);
    if (row.status === 'reserved' && (row.expires_at <= now || row.quota_start !== plan.start)) return error('reservation_expired', 409);
    return reservationReply(row);
  } catch { return error('batch_unavailable', 503); }
}
