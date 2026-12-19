// A watcher never gets the players' hidden cards, and sees each move 30 seconds after the players do.
// Shortens nothing: it waits the real 30 seconds.
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = process.env.PORT || '3993';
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
  pa.say('start', { cfg: { mode: '2v2', decks: 2, timer: 3 } }); await sleep(1500);
  pw.say('join', { code, name: 'متفرج', watch: true }); await sleep(1500);
  const t0 = Date.now();
  const firstPlayer = pa.q.find(m => m.type === 'up');
  // the watcher: every frame it got, check no real card is in any hand
  const hidden = v => v.players.every(p => (p.hand || []).every(c => c.r === '?' && c.id === -1));
  await sleep(36000);
  const wUps = pw.q.filter(m => m.type === 'up'), pUps = pa.q.filter(m => m.type === 'up');
  ok(pUps.some(m => m.data.v.players[0].hand.some(c => c.r !== '?')), 'the player still sees his own cards');
  ok(wUps.length > 0, 'the watcher gets the game (' + wUps.length + ' frames)');
  ok(wUps.every(m => hidden(m.data.v)), 'the watcher never got a hidden card, in any frame');
  // delay: the watcher's newest frame is the state the players had about 30 s earlier
  const lastW = wUps[wUps.length - 1].data.v.moves, pAt = pUps.filter(m => m.data.v.moves === lastW).map(m => m.at)[0];
  const wAt = wUps.filter(m => m.data.v.moves === lastW).map(m => m.at)[0];
  ok(pAt && wAt && wAt - pAt >= 29000, 'the watcher sees a move about 30 s after the players (' + Math.round((wAt - pAt) / 1000) + ' s)');
  const movesNow = pUps[pUps.length - 1].data.v.moves;
  ok(movesNow > lastW, 'the players are ahead of the watcher (players at move ' + movesNow + ', watcher at ' + lastW + ')');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
