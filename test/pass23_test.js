// (23 Dec, team batch 1,2,4,6,8,10,26-30,89): each season's own set on the pass, the four seasons' dates, what is never sold, and unclaimed rewards given when the season changes
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts'), CAT = require('../catalog.json'), P = ACC._pass;
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
const SETS = { s1: ['bks1winter', 'fr-s1winter', 'efx-s1snow', 'jks1winter', 'pks1winter', 'sfx-s1ember', 'frost30'], s2: ['bks2kashta', 'fr-s2kashta', 'efx-s2spark', 'jks2kashta', 'pks2kashta', 'sfx-s2fire', 'kashta'], s3: ['bks3summer', 'fr-s3summer', 'efx-s3mirage', 'jks3summer', 'pks3summer', 'sfx-s3sun', 'summer'], s4: ['bks4autumn', 'fr-s4autumn', 'efx-s4rain', 'jks4autumn', 'pks4autumn', 'sfx-s4storm', 'wasm'] };
const D = s => Date.parse(s + 'T00:00:00+03:00');
(async () => {
  await ACC.ready;
  const S = P.SEASONS; ok(S.length === 4 && S.map(x => x.id).join() === 's1,s2,s3,s4', 'four seasons');
  ok(S[0].start === D('2026-12-15') && S[0].end === D('2027-02-26') && S[1].end === D('2027-05-07') && S[2].start === D('2027-05-07') && S[2].end === D('2027-08-06') && S[3].start === D('2027-08-06') && S[3].end === D('2027-11-05'), '89: the dates (Makkah time), each season starting the moment the one before ends');
  ok(S[2].ar === 'موسم القيظ' && S[2].en === 'Summer season' && S[3].ar === 'موسم الوسم' && S[3].en === 'Autumn season' && S.every(x => x.per === 400 && x.levels === 30 && x.cpuDay === 100), '89: names, 400 a level, 30 levels, 100 a day from the computer');
  for (const x of S) { const f = P.passTof(x, 'f'), g = P.passTof(x, 'g'), [bk, fr, efx, jk, pk, sfx, tb] = SETS[x.id];
    ok(f[20].item === bk && f[20].kind === 'b' && f[30].item === fr && g[10].item === efx && g[10].kind === 'e' && g[15].item === jk && g[15].kind === 'j' && g[20].item === pk && g[20].kind === 'f' && g[25].item === sfx && g[25].kind === 's' && g[30].item === tb && g[30].kind === 't', `30: ${x.id} gives its own back, frame, eat effect, joker, face, fire button and table`);
    ok(f[10].item === 'hit-coin' && g[1].item === 'nblantern' && g[5].item === 'jmagic' && g[29].n === 300 && f[1].n === 50 && g[11].n === 150, `30: ${x.id}: the rest of the track is unchanged`);
    ok(SETS[x.id].every(id => CAT.items[id] > 0 && CAT.passOnly.includes(id)), `${x.id}: each of the seven has a value above zero and is never sold`) }
  ok(!CAT.passOnly.includes('cabin') && CAT.items.cabin === 9000 && CAT.themes.includes('cabin'), '2: the cabin is back in the shop at 9,000');
  ok(CAT.items.tarab === 4500 && CAT.themes.includes('tarab') && !CAT.passOnly.includes('tarab'), '96: «ليلة طرب» is sold at 4,500');
  const g = await call('/api/guest', null, { local: {} }), t = g.token; let m = await call('/api/me', t);
  const all = Object.values(SETS).flat();
  const s = await call('/api/sync', t, { wal: { owned: [...m.wal.owned, ...all], tokens: m.wal.tokens } }); ok(all.every(id => !s.wal.owned.includes(id)) && s.wal.tokens === m.wal.tokens, '8: a sync cannot buy any season item');
  ok(![...(m.offers ? m.offers.ids : []), ...(m.sugg ? m.sugg.all : [])].some(id => CAT.passOnly.includes(id)), '7: none in today\'s offers or «مقترح لك»');
  let r = await call('/api/rent', t, { id: 'kashta' }); ok(r.note.rent.refused === 'theme', 'a season table is not rented');
  r = await call('/api/sync', t, { wal: { owned: [...s.wal.owned, 'cabin', 'tarab'], tokens: s.wal.tokens - 13500 } }); ok(r.wal.owned.includes('cabin') && r.wal.owned.includes('tarab') && r.wal.tokens === s.wal.tokens - 13500, '2/96: the cabin and «ليلة طرب» are bought (9,000 + 4,500)');
  // 10: the season changes with rewards reached and not taken
  await ACC.withToken(t, async a => { a.pass = { s: 's1', pts: 400 * 21, gold: true, got: { f: [1, 2], g: [1] }, cpu: { d: '', n: 0 } }; await ACC.save(a) });
  const b0 = (await call('/api/me', t)).wal.tokens;
  P.set('s2'); m = await call('/api/me', t);
  // free 3..21: 3-9 → 7×50, 10 hit-coin, 11-19 → 9×75, 20 back, 21 → 100 ; gold 2..21: 2-4 → 3×100, 5 jmagic, 6-9 → 4×100, 10 efx, 11-14 → 4×150, 15 joker, 16-19 → 4×150, 20 face, 21 → 200
  const want = 7 * 50 + 9 * 75 + 100 + 3 * 100 + 4 * 100 + 4 * 150 + 4 * 150 + 200;
  ok(m.pass.id === 's2' && m.pass.pts === 0, '10: the new season starts from zero');
  ok(['hit-coin', 'bks1winter', 'jmagic', 'efx-s1snow', 'jks1winter', 'pks1winter'].every(id => m.wal.owned.includes(id)), '10: every item he reached is his');
  ok(!m.wal.owned.includes('sfx-s1ember') && !m.wal.owned.includes('frost30'), '10: nothing above his level');
  ok(m.wal.tokens === b0 + want, `10: and the rupees of the levels he did not take (+${want}, got +${m.wal.tokens - b0})`);
  ok(m.note && m.note.passEnd && m.note.passEnd.s === 's1' && m.note.passEnd.n === want, '10: he is told once');
  const m2 = await call('/api/me', t); ok(m2.wal.tokens === m.wal.tokens && !(m2.note && m2.note.passEnd), '10: given once only');
  ok(m.pass.goldR[30].item === 'kashta' && m.pass.top.item === 'kashta' && m.pass.free[20].item === 'bks2kashta', '1: Kashta\'s gold level 30 is the Kashta table');
  // a free player gets the free track only
  P.set('s1'); const h = await call('/api/guest', null, { local: {} });
  await ACC.withToken(h.token, async a => { a.pass = { s: 's1', pts: 400 * 30, gold: false, got: { f: [], g: [] }, cpu: { d: '', n: 0 } }; await ACC.save(a) });
  P.set('s2'); const hm = await call('/api/me', h.token);
  ok(hm.wal.owned.includes('fr-s1winter') && hm.wal.owned.includes('bks1winter') && !hm.wal.owned.includes('frost30') && !hm.wal.owned.includes('efx-s1snow'), '10: without the gold pass, the free track only');
  // 11 with season items: worn only when won
  r = await call('/api/sync', h.token, { wal: { owned: [] }, prof: { prefs: { back: 'bks1winter', face: 'pks1winter', theme: 'frost30' } } }); ok(r.prof.prefs.back === 'bks1winter' && !r.prof.prefs.face && !r.prof.prefs.theme, '11: a season item is worn only by who won it');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
