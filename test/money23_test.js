// (23 Dec, team batch, stage 1 «الفلوس»): 60 VIP price on every sold theme, 61 a refused buy keeps the rupees,
// 62 rent on every sold theme, 11 what is worn must be his, 68 a new account at launch takes only the name and picture
'use strict';
process.env.TEST_MODE = process.argv[2] === 'launch' ? 'off' : 'on';
const ACC = require('../accounts'), CAT = require('../catalog.json');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = { authorization: 'Bearer ' + token }; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
const guest = local => new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([JSON.stringify({ local: local || {} })]); req.method = 'POST'; req.headers = {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, '/api/guest') });
const set = (g, f) => ACC.withToken(g.token, async x => { f(x); await ACC.save(x) });
(async () => {
  await ACC.ready;
  if (process.argv[2] === 'launch') { // 68
    const g = await guest({ prof: { name: 'سالم', av: 'p:3', xp: 900000, games: 500, wins: 400, rp: 90000, streak: 50, ach: { first: 1 }, frame: 'gold', prefs: { theme: 'storm' } }, wal: { tokens: 999999, owned: ['storm', 'fr-gold'], slams: 300 } });
    const m = g.me; ok(m.prof.name === 'سالم' && m.prof.av === 'p:3', '68: the name and the picture come from the phone');
    ok(m.st.xp === 0 && m.st.games === 0 && m.st.wins === 0 && m.st.rp === 0 && m.st.streak === 0 && !Object.keys(m.st.ach || {}).length, '68: no xp, games, wins, rank points, streak or achievements from the phone');
    ok(m.wal.owned.length === 0 && m.wal.tokens >= 1000 && m.wal.tokens <= 1200 && m.wal.slams === 0, `68: no items, 1,000 rupees and the day's gift (${m.wal.tokens}), no slams`);
    ok(m.prof.frame === 'none' && !m.prof.prefs.theme, '68: nothing worn that is not his');
    console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); return process.exit(bad ? 1 : 0) }
  ok(Array.isArray(CAT.themes) && CAT.themes.length >= 63 && CAT.themes.every(t => CAT.items[t] != null), `the themes list: ${CAT.themes.length} themes, each with a price`);
  // 60: «ليلة مطر» 8,000 → VIP 6,400
  const full = CAT.items.rain, cut = Math.round(full * .8 / 10) * 10;
  const v = await guest(), n = await guest();
  await set(v, x => { x.w.tokens = cut + 100; x.vip = Date.now() + 864e5 }); await set(n, x => { x.w.tokens = 50000 });
  let r = await call('/api/sync', v.token, { wal: { owned: ['rain'], tokens: 100 } });
  ok(r.wal.owned.includes('rain') && r.wal.tokens === 100, `60: VIP buys «ليلة مطر» at ${cut} (was ${full})`);
  r = await call('/api/sync', n.token, { wal: { owned: ['rain'], tokens: 50000 - full } });
  ok(r.wal.owned.includes('rain') && r.wal.tokens === 50000 - full, `60: not VIP pays the full ${full}`);
  // 61: a refused buy does not eat the rupees
  const p = await guest(); await set(p, x => { x.w.tokens = 6500 });
  r = await call('/api/sync', p.token, { wal: { owned: ['storm'], tokens: 100 } });
  ok(!r.wal.owned.includes('storm') && r.wal.tokens === 6500 && r.note && r.note.refused.includes('cant:storm'), `61: refused buy: balance stays 6,500 (got ${r.wal.tokens})`);
  r = await call('/api/sync', p.token, { wal: { owned: [], tokens: 6000 } });
  ok(r.wal.tokens === 6000, '61: ordinary spending is still taken (6,500 → 6,000)');
  // 62: rent works on the 21 themes, at 20% (VIP: 20% of the VIP price)
  const q = await guest(); await set(q, x => { x.w.tokens = 50000 });
  r = await call('/api/rent', q.token, { id: 'storm' }); const rp = Math.round(CAT.items.storm * .2 / 10) * 10;
  ok(r.note && r.note.rent && r.note.rent.n === rp && r.wal.rent.storm > Date.now(), `62: «storm» rents for ${rp}`);
  await set(v, x => { x.w.tokens = 50000 }); r = await call('/api/rent', v.token, { id: 'goldpal' }); const vp = Math.round(Math.round(CAT.items.goldpal * .8 / 10) * 10 * .2 / 10) * 10;
  ok(r.note && r.note.rent && r.note.rent.n === vp, `62: VIP rents «goldpal» for ${vp}`);
  r = await call('/api/rent', q.token, { id: CAT.vipThemes[0] }); ok(r.note.rent.refused === 'theme', '62: a VIP-only theme is still not rented');
  r = await call('/api/rent', q.token, { id: 'frost30' }); ok(r.note.rent.refused === 'theme', '62: a season prize is still not rented');
  // (23 Dec, team) every season table: never rented, never bought out of a rent, never bought through a sync
  for (const id of ['kashta', 'summer', 'wasm']) { r = await call('/api/rent', q.token, { id }); ok(r.note.rent.refused === 'theme', `season table «${id}» is not rented`) }
  await set(q, x => { x.w.rent = { ...(x.w.rent || {}), kashta: Date.now() + 86400000 }; x.w.tokens = 90000 }); r = await call('/api/rentbuy', q.token, { id: 'kashta' });
  ok(r.note && r.note.rentBuy && r.note.rentBuy.refused === 'nosale' && !r.wal.owned.includes('kashta'), 'a season table is not bought out of a rent, even when a rent is on the account');
  await set(q, x => { const t = { ...(x.w.rent || {}) }; delete t.kashta; x.w.rent = t });
  r = await call('/api/sync', q.token, { wal: { owned: ['kashta', 'bks1winter'], tokens: 1 } }); ok(!r.wal.owned.includes('kashta') && !r.wal.owned.includes('bks1winter'), 'a season item is not bought through a sync');
  ok(CAT.items.bks1winter === 1800 && CAT.items.bks2kashta === 1800 && CAT.items.bks3summer === 1800 && CAT.items.bks4autumn === 1800, 'the season backs are valued at 1,800');
  // 11: what is worn must be his
  const w = await guest(); await set(w, x => { x.w.tokens = 0 });
  r = await call('/api/sync', w.token, { wal: { owned: [] }, prof: { prefs: { theme: 'diamhall', back: 'bkpin', face: 'pkroyal', joker: 'jmedal', lang: 'en' } } });
  ok(!r.prof.prefs.theme && !r.prof.prefs.back && !r.prof.prefs.face && !r.prof.prefs.joker && r.prof.prefs.lang === 'en', '11: a table, back, face and joker he does not own go back to the default; the language stays');
  r = await call('/api/sync', w.token, { wal: { owned: [] }, prof: { prefs: { theme: 'house', back: 'red', face: 'fbig', joker: 'jauto' } } });
  ok(r.prof.prefs.theme === 'house' && r.prof.prefs.back === 'red' && r.prof.prefs.face === 'fbig' && r.prof.prefs.joker === 'jauto', '11: the free ones are kept');
  r = await call('/api/sync', q.token, { wal: { owned: [] }, prof: { prefs: { theme: 'storm' } } }); ok(r.prof.prefs.theme === 'storm', '11: a rented table is worn');
  r = await call('/api/sync', v.token, { wal: { owned: [] }, prof: { prefs: { theme: CAT.vipThemes[0] } } }); ok(r.prof.prefs.theme === CAT.vipThemes[0], '11: a VIP table is worn by a VIP member');
  r = await call('/api/sync', n.token, { wal: { owned: [] }, prof: { prefs: { theme: CAT.vipThemes[0] } } }); ok(!r.prof.prefs.theme, '11: and not by others');
  r = await call('/api/sync', n.token, { wal: { owned: [] }, prof: { prefs: { theme: 'rain' } } }); ok(r.prof.prefs.theme === 'rain', '11: an owned table is worn');
  // 68 while testing: nothing changes for a new guest
  const t = await guest({ prof: { name: 'x', xp: 5000, games: 7 }, wal: { owned: ['rain'], tokens: 200000 } });
  ok(t.me.st.xp === 5000 && t.me.st.games === 7 && t.me.wal.owned.includes('rain') && t.me.wal.tokens >= 200000, '68: with TEST_MODE on a new guest still brings his phone (unchanged)');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
