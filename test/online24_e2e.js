// (24 Dec, owner: «افحصلي الاونلاين ضروري الغرف واستجابتها وكل شي») four people in a private room play a whole game through the real server
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = process.env.PORT || '3961';
require('../server');
const P = process.env.PORT;
const post = (u, b) => fetch('http://localhost:' + P + u, { method: 'POST', body: JSON.stringify(b || {}) }).then(r => r.json());
function client(tok) { return new Promise(res => { const ws = new WebSocket('ws://localhost:' + P + '/'); const q = []; const c = { ws, q, last: null, ups: 0, closed: false };
  ws.onmessage = e => { const m = JSON.parse(e.data); m.at = Date.now(); q.push(m); if (m.type === 'up') { c.last = m.data.v; c.ups++; c.lastAt = m.at } };
  ws.onclose = () => { c.closed = true };
  ws.onopen = () => { c.say = (type, data) => ws.send(JSON.stringify({ type, data })); c.say('auth', { token: tok }); setTimeout(() => res(c), 400) } }) }
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
const waitFor = async (f, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return Date.now() - t0; await sleep(15) } return -1 };
(async () => {
  await sleep(1500);
  const toks = []; for (let i = 0; i < 4; i++) toks.push((await post('/api/guest')).token);
  const cs = []; for (const t of toks) cs.push(await client(t));
  const [A, B, C, D] = cs;
  // the room
  let n0 = A.q.length; A.say('create', { name: 'حسين' });
  const tCreate = await waitFor(() => A.q.slice(n0).find(m => m.data && m.data.room), 5000);
  const code = [...A.q].reverse().find(m => m.data && m.data.room).data.room.code;
  ok(tCreate >= 0 && code, 'the room opens (' + tCreate + ' ms), code ' + code);
  const joinMs = [];
  for (const [c, nm] of [[B, 'سالم'], [C, 'فهد'], [D, 'نورة']]) { const n = c.q.length; c.say('join', { code, name: nm }); joinMs.push(await waitFor(() => c.q.slice(n).find(m => m.data && m.data.room), 5000)) }
  ok(joinMs.every(x => x >= 0), 'three people join by the code (' + joinMs.join(', ') + ' ms)');
  const room = [...A.q].reverse().find(m => m.type === 'room').data; const mem = (room.room || room).members || [];
  ok(mem.filter(m => !m.watch).length === 4, 'the host sees four at the table (' + mem.length + ')');
  // ping
  const pings = []; for (let i = 0; i < 5; i++) { const n = A.q.length, t = Date.now(); A.ws.send(JSON.stringify({ type: 'ping', data: {}, id: 900 + i })); await waitFor(() => A.q.length > n, 3000); pings.push(Date.now() - t) }
  console.log('   ping (ms): ' + pings.join(', '));
  // start
  const t0 = Date.now(); A.say('start', { cfg: { mode: '2v2', decks: 1, timer: 2 } });
  const tUp = await waitFor(() => cs.every(c => c.last), 8000);
  ok(tUp >= 0, 'the game reaches all four after start (' + tUp + ' ms)');
  ok(cs.every(c => c.last && c.last.players[0].hand.length > 0 && c.last.players.slice(1).every(p => (p.hand || []).every(x => x.r === '?'))), 'each sees his own cards only');
  // play
  const lat = []; let acts = 0, stuck = 0, lastMoves = -1, lastChange = Date.now();
  const tGame = Date.now();
  while (Date.now() - tGame < 420000) {
    await sleep(120);
    const v = A.last; if (!v) continue;
    if (v.phase === 'over') break;
    if (v.moves !== lastMoves) { lastMoves = v.moves; lastChange = Date.now() } else if (Date.now() - lastChange > 25000) { stuck++; lastChange = Date.now() }
    for (const c of cs) {
      const w = c.last; if (!w || w.phase === 'over') continue;
      if (w.war) { const can = w.can || {}; const id = Object.keys(can).find(k => can[k] === 'cut'); if (id && Math.random() < 0.5 && !c.cutAt) { c.cutAt = Date.now(); c.say('act', { a: 'cut', card: +id }); setTimeout(() => { c.cutAt = 0 }, 900) } continue }
      if (w.turn !== 0 || !(w.phase === 'choose' || w.phase === 'throw')) continue;
      const key = w.moves + '|' + w.phase; if (c.did === key) continue; c.did = key;
      const h = w.players[0].hand, gr = (w.ground || []).map(g => g.r);
      const before = c.ups, t = Date.now();
      const e = h.find(x => x.r !== 'JK' && gr.includes(x.r));
      if (e && w.phase === 'choose') c.say('act', { a: 'eat', card: e.id, r: e.r });
      else { const th = h.find(x => x.r !== 'JK' && !gr.includes(x.r)) || h[0]; if (th) c.say('act', { a: 'throw', card: th.id }); else c.say('act', { a: 'pass' }) }
      acts++;
      const d = await waitFor(() => c.ups > before, 4000); if (d >= 0) lat.push(d);
    }
  }
  const v = A.last, secs = Math.round((Date.now() - tGame) / 1000);
  ok(v && v.phase === 'over', 'the game was played to its end (' + secs + ' s, ' + (v ? v.moves : '?') + ' moves, ' + acts + ' moves sent by the four)');
  ok(stuck === 0, 'the table never stood still for 25 s (' + stuck + ')');
  lat.sort((a, b) => a - b);
  const med = lat[Math.floor(lat.length / 2)], p95 = lat[Math.floor(lat.length * 0.95)], mx = lat[lat.length - 1];
  ok(lat.length > 10 && p95 < 400, 'a move comes back quickly: median ' + med + ' ms, 95% under ' + p95 + ' ms, slowest ' + mx + ' ms (' + lat.length + ' measured)');
  ok(cs.every(c => c.last && c.last.moves === v.moves && c.last.phase === v.phase), 'all four ended on the same move (' + cs.map(c => c.last && c.last.moves).join(', ') + ')');
  ok(cs.every(c => !c.closed), 'nobody was dropped');
  ok(!cs.some(c => c.q.some(m => m.type === 'error' || (m.data && m.data.error))), 'no error message reached anyone');
  // a player drops and comes back in the middle of a new game
  A.say('reopen'); await sleep(600); A.say('start', { cfg: { mode: '2v2', decks: 1, timer: 2 } }); await sleep(2500);
  B.ws.close(); await sleep(1500);
  const btok = (B.q.find(m => m.data && m.data.token) || { data: {} }).data.token;
  ok(!!btok, 'the joiner was given his seat key');
  const B2 = await client(toks[1]); B2.say('resume', { code, token: btok });
  const tBack = await waitFor(() => B2.last, 6000);
  ok(tBack >= 0 && B2.last.players[0].hand.length > 0, 'a player who dropped comes back to his seat and his cards (' + tBack + ' ms)');
  // quick game: two strangers meet at one table
  const q1 = await client((await post('/api/guest')).token), q2 = await client((await post('/api/guest')).token);
  q1.say('quick', { name: 'أ', mode: '2v2' }); await sleep(500); q2.say('quick', { name: 'ب', mode: '2v2' });
  const tq = await waitFor(() => { const r1 = [...q1.q].reverse().find(m => m.type === 'room'), r2 = [...q2.q].reverse().find(m => m.type === 'room'); return r1 && r2 && (r1.data.room || r1.data).code === (r2.data.room || r2.data).code }, 6000);
  ok(tq >= 0, '«العب أونلاين»: two strangers are put at the same table (' + tq + ' ms)');
  const tqs = await waitFor(() => q1.last && q2.last, 40000);
  ok(tqs >= 0, 'their quick table starts by itself (' + tqs + ' ms)');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
