// (23 Dec, team batch 51, 52, 67): a second report inside the hour still blocks; /api/me carries the blocked list; a compensation is shown once in the game
'use strict';
process.env.TEST_MODE = 'on'; process.env.ADMIN_KEY = 'k-test';
const ACC = require('../accounts'), SO = require('../social');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
const mk = (mod, url, token, body, hdr) => new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(hdr || {}) }; req.socket = { remoteAddress: '1.1.1.1' }; const out = { writeHead() {}, end: t => res(JSON.parse(t)) }; mod === SO ? mod.http(req, out, url, body || {}, null) : mod.http(req, out, url) });
(async () => {
  await ACC.ready; await (SO.ready || Promise.resolve());
  const A = await mk(ACC, '/api/guest', null, { local: {} }), B = await mk(ACC, '/api/guest', null, { local: {} });
  let r = await mk(SO, '/api/so/report', A.token, { id: B.me.id, reason: 'harass', chat: ['x'.repeat(200), 'خصم: كلام'] }); ok(r.ok && !r.dup, 'first report goes');
  let m = await mk(ACC, '/api/me', A.token); ok(Array.isArray(m.blocked) && !m.blocked.includes(B.me.id), '52: /api/me carries the blocked list (empty)');
  r = await mk(SO, '/api/so/report', A.token, { id: B.me.id, reason: 'harass', block: true }); ok(r.ok && r.dup, 'a second report inside the hour is a repeat');
  m = await mk(ACC, '/api/me', A.token); ok(m.blocked.includes(B.me.id), '51: and «احظره بعد» on it still blocks him');
  r = await mk(SO, '/api/so/block', A.token, { id: B.me.id, on: false }); m = await mk(ACC, '/api/me', A.token); ok(!m.blocked.includes(B.me.id), '53: lifting the block takes him off the list');
  // 67
  ok(m.comp === null, '67: no compensation waiting');
  r = await mk(ACC, '/api/admin/comp', null, { id: A.me.id, ref: 'r1', lost: 500 }, { 'x-admin-key': 'k-test' }); ok(r.n === 600, 'compensated 600');
  m = await mk(ACC, '/api/me', A.token); ok(m.comp && m.comp.n === 600 && m.comp.item === false, '67: /api/me carries it');
  m = await mk(ACC, '/api/me', A.token); ok(m.comp && m.comp.n === 600, '67: and keeps carrying it till he has seen it');
  r = await mk(ACC, '/api/comp/seen', A.token, {}); m = await mk(ACC, '/api/me', A.token); ok(r.ok && m.comp === null, '67: seen once, not shown again');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); setTimeout(() => process.exit(bad ? 1 : 0), 300);
})().catch(e => { console.error(e); process.exit(1) });
