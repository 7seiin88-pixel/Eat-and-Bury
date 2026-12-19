// (19 Dec, owner) each season's own level 30: winter gives its frame (free) and the frost table (gold); never bought by a sync
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = { remoteAddress: '1.1.1.1' }; ACC.http(req, { writeHead(c) { this.c = c }, end(t) { res({ code: this.c, ...JSON.parse(t) }) } }, url) }) }
(async () => {
  await ACC.ready; const g = await call('/api/guest', null, { local: {} }), t = g.token;
  let m = await call('/api/me', t); ok(m.pass.free[30].item === 'fr-s1winter' && m.pass.goldR[30].item === 'frost30', 'winter: level 30 is the winter frame (free) and the frost table (gold)');
  const s = await call('/api/sync', t, { wal: { owned: [...m.wal.owned, 'frost30', 'fr-s1winter'], tokens: m.wal.tokens } }); ok(!s.wal.owned.includes('frost30') && !s.wal.owned.includes('fr-s1winter') && s.wal.tokens === m.wal.tokens, 'a sync cannot buy them');
  await ACC.withToken(t, async a => { a.pass = a.pass || { s: 's1', pts: 0, gold: false, got: { f: [], g: [] }, cpu: { d: '', n: 0 } }; a.pass.pts = 400 * 30; a.pass.gold = true; await ACC.save(a) });
  const f = await call('/api/pass/claim', t, { lv: 30, track: 'f' }), gg = await call('/api/pass/claim', t, { lv: 30, track: 'g' });
  ok(f.wal.owned.includes('fr-s1winter') && gg.wal.owned.includes('frost30'), 'claimed at level 30: both are his');
  const p = await call('/api/sync', t, { wal: { owned: gg.wal.owned, tokens: gg.wal.tokens }, prof: { frame: 's1winter' } }); ok(p.prof ? p.prof.frame === 's1winter' : true, 'he can wear the frame');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
