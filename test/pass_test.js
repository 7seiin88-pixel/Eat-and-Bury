// The season pass: points from games (computer capped 100 a day), wins and tasks; levels of 400; free and gold rewards taken once.
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = { authorization: 'Bearer ' + token }; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
const guest = () => new Promise(res => { const { Readable } = require('stream'); const req = Readable.from(['{}']); req.method = 'POST'; req.headers = {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, '/api/guest') });
(async () => {
  await ACC.ready; const g = await guest(), tok = g.token;
  ok(g.me.pass && g.me.pass.pts === 0 && g.me.pass.levels === 30 && g.me.pass.per === 400 && !g.me.pass.gold, 'a new account: level 0 of 30, 400 a level, free track');
  for (let i = 0; i < 6; i++) await call('/api/offline', tok, { won: i < 2, wars: 1, best: 10 });
  const m1 = await call('/api/me', tok); ok(m1.pass.pts === 100, 'computer games: 2 wins + 4 games would be 100+, capped at 100 a day: ' + m1.pass.pts);
  await ACC.withToken(tok, async a => { a.pass.pts = 1250; await ACC.save(a) });
  const m2 = await call('/api/me', tok); ok(m2.pass.lv === 3, 'at 1,250 points: level 3');
  const r0 = await call('/api/pass/claim', tok, { lv: 31, track: 'f' }); ok(r0.note.pass.refused, 'past the last level: refused'); // (19 Dec) every level gives something now
  const before = (await ACC.load(tok)).w.tokens; const r1 = await call('/api/pass/claim', tok, { lv: 3, track: 'f' });
  ok(r1.note.pass.n === 50 && (await ACC.load(tok)).w.tokens - before === 50, 'free level 3: +50');
  ok((await call('/api/pass/claim', tok, { lv: 3, track: 'f' })).note.pass.refused === 'got', 'taken once');
  { // (20 Dec, team review 15) an item he already owns: half its price in rupees
    let pts0 = 0; await ACC.withToken(tok, async a => { pts0 = a.pass.pts; a.pass.pts = 400 * 10; if (!a.w.owned.includes('hit-coin')) a.w.owned.push('hit-coin'); await ACC.save(a) });
    const b0 = (await ACC.load(tok)).w.tokens, rd = await call('/api/pass/claim', tok, { lv: 10, track: 'f' }), b1 = (await ACC.load(tok)).w.tokens;
    ok(rd.note.pass.dup > 0 && b1 - b0 === rd.note.pass.n, 'an item he has: +' + rd.note.pass.dup + ' rupees instead (' + (b1 - b0) + ' in all)');
    await ACC.withToken(tok, async a => { a.pass.pts = pts0; a.pass.got.f = a.pass.got.f.filter(l => l !== 10); await ACC.save(a) }) }
  ok((await call('/api/pass/claim', tok, { lv: 1, track: 'g' })).note.pass.refused === 'gold', 'gold level 1 without gold: refused');
  ok((await call('/api/pass/claim', tok, { lv: 9, track: 'f' })).note.pass.refused === 'notyet', 'level 9 not reached: refused');
  const gb = await call('/api/pass/test', tok, {}); ok(gb.pass.gold === true, 'gold opened (test)');
  const r2 = await call('/api/pass/claim', tok, { lv: 1, track: 'g' }); ok(r2.note.pass.item === 'nblantern' && r2.wal.owned.includes('nblantern'), 'gold level 1: the card back is mine');
  const b2 = (await ACC.load(tok)).w.tokens; await Promise.all([2, 2, 2, 2, 3].map(lv => call('/api/pass/claim', tok, { lv, track: 'g' })));
  ok((await ACC.load(tok)).w.tokens - b2 === 200, 'gold 2 (×4 at once) and 3: +200 only');
  // a task gives 50
  await ACC.withToken(tok, async a => { a.st.daily = { d: new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10), games: 5, wins: 2, wars: 6, tauf: 4, dig: 2, hisn: 1, king: 1, jkGold: 1 }; await ACC.save(a) });
  const p0 = (await call('/api/me', tok)).pass.pts; const tk = (await call('/api/me', tok)).tasks.list[0].k; await call('/api/task/claim', tok, { k: tk });
  ok((await call('/api/me', tok)).pass.pts - p0 === 50, 'a task taken: +50 points');
  const sumG = Object.values((await call('/api/me', tok)).pass.goldR).reduce((s, r) => s + (r.n || 0), 0); ok(sumG === 3600, 'the gold track pays 3,600 rupees in all: ' + sumG);
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
