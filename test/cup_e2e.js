// End to end: 8 real players over WebSockets sign up, are drawn into 4 teams, go to their cup tables, play (games ended early on
// purpose) the semi-finals and the final; the cup's clock is moved by hand.
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3993';
const real = require('../game'); const RealGame = real.Game || real;
class QuickEnd extends RealGame { constructor(...a) { super(...a); setTimeout(() => { try { this.S.phase = 'over'; this.hooks.over(this) } catch (e) { console.error('end', e) } }, 1500) } }
require.cache[require.resolve('../game')].exports = real.Game ? { ...real, Game: QuickEnd } : QuickEnd;
require('../server');
const ACC = require('../accounts'), CUP = require('../cup');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
const post = (u, b, t) => fetch('http://localhost:3993' + u, { method: 'POST', headers: t ? { authorization: 'Bearer ' + t } : {}, body: JSON.stringify(b || {}) }).then(r => r.json());
const get = (u, t) => fetch('http://localhost:3993' + u, { headers: t ? { authorization: 'Bearer ' + t } : {} }).then(r => r.json());
function client(tok) { return new Promise(res => { const ws = new WebSocket('ws://localhost:3993/'); const q = []; let id = 0; const waits = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.rid && waits[m.rid]) { waits[m.rid](m.data); delete waits[m.rid] } q.push(m) };
  ws.onopen = () => { const c = { ws, q, send: (type, data) => new Promise(r => { const rid = ++id; waits[rid] = r; ws.send(JSON.stringify({ type, data, rid })) }), say: (type, data) => ws.send(JSON.stringify({ type, data })) }; c.say('auth', { token: tok }); setTimeout(() => res(c), 400) } }) }
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  await wait(6000); // the cup's clock has started (every 5 s)
  const T = CUP._t.TEST, day = CUP.weekOf(Date.now()), t = hm => Date.parse(day + 'T' + hm + ':00+03:00');
  CUP._t.C().all = []; T.now = t('19:00');
  const P = []; for (let i = 0; i < 8; i++) { const g = await post('/api/guest', {}); await post('/api/cup/join', {}, g.token); P.push(g) }
  T.now = t('20:46'); CUP.tick(); const v = await get('/api/cup', P[0].token); ok(v.state === 'drawn' && v.size === 4 && v.nRounds === 2, '8 players: 4 teams, semi-finals and a final');
  const C = P.map(() => null); for (let i = 0; i < 8; i++) C[i] = await client(P[i].token);
  // a stranger cannot sit at a cup table
  T.now = t('22:00') + 1000; CUP.tick(); await wait(300);
  const codes = new Set(); for (const g of P) { const m = (await get('/api/cup', g.token)).me.match; if (m && m.room) codes.add(m.room) }
  ok(codes.size === 2, 'two semi-final tables open at 22:00');
  const X = await post('/api/guest', {}), cx = await client(X.token); const rx = await cx.send('join', { code: [...codes][0], name: 'غريب' }); ok(rx.ok === false && rx.err === 'cup', 'a stranger cannot sit at a cup table before it starts');
  for (let i = 0; i < 8; i++) { const m = (await get('/api/cup', P[i].token)).me.match; const r = await C[i].send('join', { code: m.room, name: 'لاعب' + i }); if (!r.ok) ok(false, 'join ' + JSON.stringify(r)) }
  CUP.tick(); await wait(3500);
  const c1 = CUP._t.current(); ok(c1.bracket[0].every(m => m.win != null && m.why === 'game'), 'both semi-finals played and decided by their games');
  const any = await ACC.load(P[0].token); ok(any.st.games >= 1, 'the games were counted for the players');
  T.now = t('22:30') + 1000; CUP.tick(); await wait(300);
  for (let i = 0; i < 8; i++) { const m = (await get('/api/cup', P[i].token)).me.match; if (m && m.room && m.r === 1) await C[i].send('join', { code: m.room, name: 'لاعب' + i }) }
  CUP.tick(); await wait(3500);
  const c2 = CUP._t.current(); ok(c2.state === 'done' && c2.champ != null, 'the final played: the cup is done');
  await wait(500);
  const champ = await ACC.byId(c2.teams[c2.champ].ids[0]); ok(champ.cupUntil > Date.now() && champ.w.cr >= 2000, 'the champions got 2,000 and the week\'s frame');
  const v2 = await get('/api/cup', P[0].token); ok(v2.champ === c2.champ && v2.bracket[1][0].win === c2.champ, 'the tree shows the champions');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
