// (19 Dec) compensation tool: +20% (23 Dec: the extra at least 100), an item +200, the same ref pays once, ADMIN_KEY only
'use strict';
process.env.TEST_MODE = 'on'; process.env.ADMIN_KEY = 'k-test';
const ACC = require('../accounts');
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; throw new Error(m) } console.log('ok -', m) };
function call(url, body, hdr = {}) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([JSON.stringify(body || {})]); req.method = 'POST'; req.headers = hdr; req.socket = { remoteAddress: '1.1.1.1' }; ACC.http(req, { writeHead(c) { this.c = c }, end(t) { res({ code: this.c, ...JSON.parse(t) }) } }, url) }) }
(async () => {
  await ACC.ready; const g = await call('/api/guest', { local: {} }); const id = g.me.id, K = { 'x-admin-key': 'k-test' };
  const b0 = (await ACC.load(g.token)).w.tokens;
  let r = await call('/api/admin/comp', { id, ref: 'a', lost: 500 }); assert(r.code === 403, 'no key: refused');
  r = await call('/api/admin/comp', { id, ref: 'a', lost: 500 }, K); assert(r.n === 600, '500 lost → 600');
  r = await call('/api/admin/comp', { id, ref: 'a', lost: 500 }, K); assert(r.err === 'dup', 'same ref pays once');
  r = await call('/api/admin/comp', { id, ref: 'b', lost: 30 }, K); assert(r.n === 130, '(23 Dec, 77) 30 lost → 130: the least extra is 100');
  r = await call('/api/admin/comp', { id, ref: 'b2', lost: 200 }, K); assert(r.n === 300, '(23 Dec, 77) 200 lost → 300, not 240');
  r = await call('/api/admin/comp', { id, ref: 'z', item: 'th-test' }, K); assert(r.err === 'item', 'an item the catalog does not have is refused');
  r = await call('/api/admin/comp', { id, ref: 'z2', item: 'constructor' }, K); assert(r.err === 'item', '«constructor» is not an item (game channel G2)');
  r = await call('/api/admin/comp', { id, ref: 'c', item: 'night' }, K); assert(r.n === 200 && r.item === 'night', 'an item back +200');
  const a = await ACC.load(g.token); assert(a.w.tokens === b0 + 1230 && a.w.owned.includes('night'), 'balance +1230 and the item is owned');
  const S = require('../social'); assert(typeof S.counts().reports === 'number', 'stats get report and feedback counts');
  console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED'); setTimeout(() => process.exit(), 300);
})().catch(e => { console.error(e); process.exit(1) });
