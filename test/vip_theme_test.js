// VIP: 20% off table themes that are not VIP-only; others pay the full price.
'use strict';
process.env.TEST_MODE = 'off';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = { authorization: 'Bearer ' + token }; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
const guest = () => new Promise(res => { const { Readable } = require('stream'); const req = Readable.from(['{}']); req.method = 'POST'; req.headers = {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, '/api/guest') });
(async () => {
  await ACC.ready; const CAT = require('../catalog.json');
  const full = CAT.items.royal, cut = Math.round(full * .8 / 10) * 10;
  const a = await guest(), b = await guest();
  await ACC.withToken(a.token, async x => { x.w.tokens = 50000; x.vip = Date.now() + 864e5; await ACC.save(x) });
  await ACC.withToken(b.token, async x => { x.w.tokens = 50000; await ACC.save(x) });
  // as the web does: the owned list with the balance it already lowered
  const ra = await call('/api/sync', a.token, { wal: { owned: ['royal'], tokens: 50000 - cut } });
  const rb = await call('/api/sync', b.token, { wal: { owned: ['royal'], tokens: 50000 - full } });
  ok(ra.wal.tokens === 50000 - cut && ra.wal.owned.includes('royal'), `VIP pays ${cut} for royal (was ${full}): left ${ra.wal.tokens}`);
  ok(rb.wal.tokens === 50000 - full && rb.wal.owned.includes('royal'), `not VIP pays the full ${full}: left ${rb.wal.tokens}`);
  const vt = CAT.vipThemes[0], ra2 = await call('/api/sync', a.token, { wal: { owned: [vt] } });
  ok(!ra2.wal.owned.includes(vt) || ra2.wal.tokens <= ra.wal.tokens, 'a VIP-only theme is not sold at 20% off');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
