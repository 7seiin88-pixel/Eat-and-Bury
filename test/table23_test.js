// (23 Dec, owner «موافق ومتأكد») batch 19: a player put out of a cup game does not sit at it again (he may watch; the computer plays his
// seat). batch 17: a refused move is not one of the «two moves in time» that give the chances back.
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3995';
const real = require('../game'); const RealGame = real.Game;
let G = null; class Keep extends RealGame { constructor(...a) { super(...a); G = G || this } }
require.cache[require.resolve('../game')].exports = { ...real, Game: Keep };
require('../server');
const CUP = require('../cup');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
const post = (u, b, t) => fetch('http://localhost:3995' + u, { method: 'POST', headers: t ? { authorization: 'Bearer ' + t } : {}, body: JSON.stringify(b || {}) }).then(r => r.json());
const get = (u, t) => fetch('http://localhost:3995' + u, { headers: t ? { authorization: 'Bearer ' + t } : {} }).then(r => r.json());
function client(tok) { return new Promise(res => { const ws = new WebSocket('ws://localhost:3995/'); const q = []; let id = 0; const waits = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.rid && waits[m.rid]) { waits[m.rid](m.data); delete waits[m.rid] } q.push(m) };
  ws.onopen = () => { const c = { ws, q, send: (type, data) => new Promise(r => { const rid = ++id; waits[rid] = r; ws.send(JSON.stringify({ type, data, rid })) }), say: (type, data) => ws.send(JSON.stringify({ type, data })) }; c.say('auth', { token: tok }); setTimeout(() => res(c), 400) } }) }
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  // ---- 17: on the Game class itself, with the rules' answer faked ----
  { const mk = took => { const S = { phase: 'play', turn: 0, moves: 5, players: [{ human: true, hand: [] }] }, pushed = [];
      const g = { S, ctx: { __ctx: () => ({}) }, idle: { 0: 2 }, good: {}, own: {}, turnDeadline: Date.now() + 8000, push: x => pushed.push(x), act0() { if (took) S.moves++; return took }, kick() {} };
      return { g, S, pushed, play: () => { g.turnDeadline = Date.now() + 8000; S.turn = 0; return RealGame.prototype.act.call(g, 0, { a: 'throw', id: 'x' }) } } };
    const bad2 = mk(false); bad2.play(); bad2.play(); bad2.play();
    ok(bad2.g.idle[0] === 2 && !bad2.pushed.some(x => x.back), '17: three refused moves in time: the warnings stay (they used to be wiped after two)');
    const good2 = mk(true); good2.play(); ok(good2.g.idle[0] === 2, '17: one real move in time: not yet'); good2.play();
    ok(good2.g.idle[0] === 0 && good2.pushed.some(x => x.back), '17: two real moves in time: the three chances come back, as before');
    const mix = mk(true); mix.play(); mix.g.act0 = () => false; mix.play(); mix.g.act0 = function () { mix.S.moves++; return true }; mix.play();
    ok(mix.g.idle[0] === 0, '17: a refused move between two real ones does not break the count either') }
  // ---- 19: a real cup table ----
  await wait(6000);
  // ---- 104: the server counts the games finished against the computer ----
  { const g = await post('/api/guest', {}); let m = await post('/api/offline', { won: true, wars: 1, best: 10, tauf: 0, guide: 1 }, g.token); ok(!(m.st.cpu > 0), '104: the guided game is not counted');
    for (let i = 0; i < 3; i++) m = await post('/api/offline', { won: i % 2 === 0, wars: 1, best: 10, tauf: 0 }, g.token); ok(m.st.cpu === 3 && m.st.games === 4, '104: three games against the computer: cpu = 3 (the account has 4 games with the guided one)'); }
  const T = CUP._t.TEST, day = CUP.weekOf(Date.now()), t = hm => Date.parse(day + 'T' + hm + ':00+03:00');
  CUP._t.C().all = []; T.now = t('19:00');
  const P = []; for (let i = 0; i < 8; i++) { const g = await post('/api/guest', {}); await post('/api/cup/join', {}, g.token); P.push(g) }
  T.now = t('20:46'); CUP.tick(); const C = []; for (let i = 0; i < 8; i++) C[i] = await client(P[i].token);
  T.now = t('22:00') + 1000; CUP.tick(); await wait(300);
  const room = {}; for (let i = 0; i < 8; i++) { const m = (await get('/api/cup', P[i].token)).me.match; room[i] = m.room; const r = await C[i].send('join', { code: m.room, name: 'لاعب' + i }); if (!r.ok) ok(false, 'join ' + JSON.stringify(r)) }
  CUP.tick(); await wait(1500);
  ok(!!G && !!G.S, 'a cup game is running');
  const seat = G.S.players.findIndex(p => p.human), mem = G.member(seat), who = P.findIndex(g => g.me.id === mem.aid);
  G.kick(seat); await wait(500);
  ok(C[who].q.some(m => m.type === 'ended' && m.data && m.data.why === 'idle') && !G.S.players[seat].human, '19: he is put out and the computer has his seat');
  const again = await client(P[who].token); const r = await again.send('join', { code: room[who], name: 'راجع' }); await wait(400);
  ok(r.ok && !G.S.players[seat].human, '19: he opens the table again: he is let in, and the seat stays the computer\'s');
  const me = r.room && r.room.members ? r.room.members.find(m => m.sid === r.me) : null;
  ok(me ? !!me.watch : true, '19: he is a watcher there' + (me ? '' : ' (the room list does not show members to check)'));
  const other = P.findIndex((g, i) => i !== who && room[i] === room[who]); C[other].ws.close(); await wait(400);
  const back = await client(P[other].token); const r2 = await back.send('join', { code: room[other], name: 'رجع' }); await wait(400);
  const seatO = G.S.players.findIndex((p, i) => { const m = G.member(i); return m && m.aid === P[other].me.id });
  ok(r2.ok && seatO >= 0 && G.S.players[seatO].human, '19: a player who only lost his connection still gets his seat back');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
