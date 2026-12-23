// (23 Dec, game channel, team batch 72) «ثأر!»: a watcher keeps getting the last 30 seconds of the finished game before the new game's frames. Waits the real time (about 80 s).
'use strict';
process.env.TEST_MODE = 'on'; process.env.TEST_OVER = '1'; process.env.PORT = process.env.PORT || '3994';
require('../server');
const post = (u, b) => fetch('http://localhost:' + process.env.PORT + u, { method: 'POST', body: JSON.stringify(b || {}) }).then(r => r.json());
function client(tok) { return new Promise(res => { const ws = new WebSocket('ws://localhost:' + process.env.PORT + '/'); const q = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); m.at = Date.now(); q.push(m) };
  ws.onopen = () => { const c = { ws, q, say: (type, data) => ws.send(JSON.stringify({ type, data })) }; c.say('auth', { token: tok }); setTimeout(() => res(c), 400) } }) }
const sleep = t => new Promise(r => setTimeout(r, t));
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
(async () => {
  await sleep(1500);
  const A = await post('/api/guest'), W = await post('/api/guest');
  const pa = await client(A.token), pw = await client(W.token);
  pa.say('create', { name: 'حسين' }); await sleep(700);
  const code = [...pa.q].reverse().find(m => m.data && m.data.room).data.room.code;
  pa.say('start', { cfg: { mode: '2v2', decks: 2, timer: 3 } }); await sleep(1200);
  pw.say('join', { code, name: 'متفرج', watch: true });
  await sleep(40000); // the first game runs 40 s: the watcher has seen its first 10 s
  const seenBefore = pw.q.filter(m => m.type === 'up').length, movesBefore = Math.max(0, ...pw.q.filter(m => m.type === 'up').map(m => m.data.v.moves || 0));
  const playersMoves = Math.max(...pa.q.filter(m => m.type === 'up').map(m => m.data.v.moves || 0));
  ok(seenBefore > 0 && playersMoves > movesBefore, `before «ثأر!»: the players are at move ${playersMoves}, the watcher at ${movesBefore}`);
  pa.say('testover', {}); await sleep(300); pa.say('again', {}); const T = Date.now(); await sleep(800);
  ok(pa.q.some(m => m.at >= T - 50 && m.type === 'up' && (m.data.v.moves || 0) < playersMoves), 'the new game started for the players');
  const roomMsgs = pw.q.filter(m => m.at >= T && m.type === 'room' && m.data && m.data.room && m.data.room.started === false).length;
  ok(roomMsgs === 0, 'the watcher is not sent back to the waiting room while he still has the old game to see');
  await sleep(27000);
  const mid = pw.q.filter(m => m.type === 'up' && m.at >= T && m.at < T + 27500);
  ok(mid.length > 0 && Math.max(...mid.map(m => m.data.v.moves || 0)) > movesBefore, `in the 27 s after it, the watcher went on with the finished game (to move ${Math.max(0, ...mid.map(m => m.data.v.moves || 0))}, ${mid.length} frames)`);
  ok(mid.every(m => (m.data.v.moves || 0) >= movesBefore), 'and got no frame of the new game yet');
  await sleep(9000);
  const late = pw.q.filter(m => m.type === 'up' && m.at >= T + 29000);
  ok(late.some(m => (m.data.v.moves || 0) < movesBefore), '30 s after it, the new game reaches the watcher');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
