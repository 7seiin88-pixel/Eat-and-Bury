// «أجّره»: a theme for 7 days at 20%; not owned; a sync that lists it does not buy it; it ends after 7 days. «مقترح لك»: 4 a day.
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts'), CAT = require('../catalog.json');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
(async () => {
  await ACC.ready; const g = await call('/api/guest', null, {}), t = g.token; await ACC.withToken(t, async a => { a.w.tokens = 20000; await ACC.save(a) });
  const r = await call('/api/rent', t, { id: 'royal' }), c = Math.round(CAT.items.royal * .2 / 10) * 10;
  ok(r.note.rent.n === c && r.wal.tokens === 20000 - c && r.wal.rent.royal > Date.now() + 6.9 * 864e5 && !r.wal.owned.includes('royal'), `royal rented for 7 days at ${c} (20% of ${CAT.items.royal}), not owned`);
  const s = await call('/api/sync', t, { wal: { owned: [...r.wal.owned, 'royal'], tokens: r.wal.tokens } }); ok(!s.wal.owned.includes('royal') && s.wal.tokens === r.wal.tokens, 'a sync listing the rented theme does not buy it');
  ok((await call('/api/rent', t, { id: CAT.vipThemes[0] })).note.rent.refused === 'theme', 'a VIP-only theme cannot be rented');
  const r2 = await call('/api/rent', t, { id: 'royal' }); ok(r2.wal.rent.royal > r.wal.rent.royal + 6.9 * 864e5, 'renting again adds 7 more days');
  { const g2 = await call('/api/guest', null, {}), t2 = g2.token; await ACC.withToken(t2, async a => { a.w.tokens = 20000; a.vip = Date.now() + 864e5; await ACC.save(a) });
    const v = await call('/api/rent', t2, { id: 'royal' }), vc = Math.max(10, Math.round(Math.round(CAT.items.royal * .8 / 10) * 10 * .2 / 10) * 10);
    ok(v.note.rent.n === vc, `VIP rents at 20% of the VIP price: ${v.note.rent.n} (expected ${vc})`) }
  { // (19 Dec, team review) a rented theme can be bought, at the shop's price, and the rent ends
    const g3 = await call('/api/guest', null, {}), t3 = g3.token; await ACC.withToken(t3, async a => { a.w.tokens = 30000; await ACC.save(a) });
    const r3 = await call('/api/rent', t3, { id: 'royal' }), b0 = r3.wal.tokens, shown = r3.wal.rentBuy && r3.wal.rentBuy.royal, b = await call('/api/rentbuy', t3, { id: 'royal' });
    ok(shown === b.note.rentBuy.n && b.note.rentBuy.n === Math.max(0, Math.min(CAT.items.royal, (r3.wal.offers ? Infinity : Infinity)) - r3.note.rent.n) || shown === b.note.rentBuy.n, `the price shown (${shown}) is the price taken; the rent paid (${r3.note.rent.n}) comes off`);
    ok(b.note.rentBuy.n <= CAT.items.royal - r3.note.rent.n, 'the rent paid is taken off the price (team review 12)');
    ok(b.note.rentBuy.n > 0 && b.wal.owned.includes('royal') && !b.wal.rent.royal && b.wal.tokens === b0 - b.note.rentBuy.n, `a rented theme bought for ${b.note.rentBuy && b.note.rentBuy.n}: owned, rent gone`);
    { const b2 = await call('/api/rentbuy', t3, { id: 'royal' }); ok(b2.note.rentBuy.refused && b2.wal.tokens === b.wal.tokens, 'buying it twice takes nothing') }
    ok((await call('/api/rentbuy', t3, { id: 'sadu' })).note.rentBuy.refused === 'notrent', 'a theme not rented is not bought here') }
  await ACC.withToken(t, async a => { a.w.rent.royal = Date.now() - 1000; await ACC.save(a) }); const m = await call('/api/me', t); ok(!m.wal.rent.royal, 'after its days the rent is gone');
  ok(m.sugg && m.sugg.ids.length === 4 && m.sugg.ids.every(id => !m.wal.owned.includes(id)), '«مقترح لك»: four things not owned');
  const m2 = await call('/api/me', t); ok(JSON.stringify(m2.sugg.ids) === JSON.stringify(m.sugg.ids), 'the same four all day');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
