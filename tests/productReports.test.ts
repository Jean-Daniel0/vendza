import assert from 'node:assert/strict';
import express from 'express';
import { once } from 'node:events';
import { registerProductReports } from '../server/productReports';

const PID = '11111111-1111-4111-8111-111111111111';
const reports: any[] = [];
const supabase: any = { from: (t: string) => ({
  select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === 'products' ? { id: PID } : null }) }) }),
  upsert: async (r: any) => { reports.push(r); return { error: null }; },
}) };
(async () => {
  const app = express(); registerProductReports(app, { supabase, getAuthedUser: async req => (req.headers.authorization ? { id: 'u1' } : null) });
  const server = app.listen(0); await once(server, 'listening');
  const post = async (id: string, body: any, auth = true) => {
    const r = await fetch(`http://127.0.0.1:${(server.address() as any).port}/api/products/${id}/report`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { authorization: 'Bearer x' } : {}) }, body: JSON.stringify(body) });
    return r.status;
  };
  assert.equal(await post(PID, { reason: 'arnaque' }, false), 401);
  assert.equal(await post(PID, { reason: 'nimporte' }), 400);
  assert.equal(await post('pas-un-id', { reason: 'arnaque' }), 400);
  assert.equal(await post(PID, { reason: 'arnaque', details: 'x'.repeat(900) }), 201);
  assert.equal(reports.length, 1); assert.equal(reports[0].details.length, 500); assert.equal(reports[0].reporter_id, 'u1');
  server.close(); console.log('Signalement de produit : OK');
})().catch(e => { console.error(e); process.exit(1); });
