// End to end: two real players over WebSockets play a room game (ended early on purpose); afterwards each one's
// «last 3 games» holds the other, and each can then see the other in the gold-notes list.
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3991';
const path = require('path'), Mod = require('module');
const real = require('../game'); const RealGame = real.Game || real;
class QuickEnd extends RealGame { constructor(...a) { super(...a); setTimeout(() => { try { this.S.phase = 'over'; this.hooks.over(this) } catch (e) { console.error('end', e) } }, 1500) } }
require.cache[require.resolve('../game')].exports = real.Game ? { ...real, Game: QuickEnd } : QuickEnd;
require('../server');
const ACC = require('../accounts');
const post = (u, b, t) => fetch('http://localhost:3991' + u, { method: 'POST', headers: t ? { authorization: 'Bearer ' + t } : {}, body: JSON.stringify(b || {}) }).then(r => r.json());
const get = (u, t) => fetch('http://localhost:3991' + u, { headers: { authorization: 'Bearer ' + t } }).then(r => r.json());
function client(tok) { return new Promise(res => { const ws = new WebSocket('ws://localhost:3991/'); const q = []; let id = 0; const waits = {};
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.rid && waits[m.rid]) { waits[m.rid](m.data); delete waits[m.rid] } q.push(m) };
  ws.onopen = () => { const c = { ws, q, send: (type, data) => new Promise(r => { const rid = ++id; waits[rid] = r; ws.send(JSON.stringify({ type, data, rid })) }), say: (type, data) => ws.send(JSON.stringify({ type, data })) }; c.say('auth', { token: tok }); setTimeout(() => res(c), 400) } }) }
(async () => {
  await new Promise(r => setTimeout(r, 1500));
  const A = await post('/api/guest', {}), B = await post('/api/guest', {});
  const ca = await client(A.token), cb = await client(B.token);
  ca.say('create', { name: 'حسين' }); await new Promise(r => setTimeout(r, 700));
  const room = [...ca.q].reverse().find(m => m.data && m.data.room); const code = room && (room.data.room.code); console.log('room', code);
  cb.say('join', { code, name: 'سالم' }); await new Promise(r => setTimeout(r, 700));
  ca.say('start', { cfg: { mode: '2v2', decks: 1, timer: 3 } }); await new Promise(r => setTimeout(r, 5000));
  const a = await ACC.load(A.token), b = await ACC.load(B.token);
  const ok1 = (a.st.recent || []).some(g => g.ppl.some(p => p.id === b.id)), ok2 = (b.st.recent || []).some(g => g.ppl.some(p => p.id === a.id));
  console.log(ok1 && ok2 ? 'ok - both players have each other in «last 3 games»' : 'FAIL - recent: ' + JSON.stringify([a.st.recent, b.st.recent]));
  console.log('A games', a.st.games, 'recent', JSON.stringify(a.st.recent));
  const w = await get('/api/gift/who', A.token); console.log(w.list.some(x => x.id === b.id) ? 'ok - B shows in A\'s gold-notes list' : 'FAIL - who ' + JSON.stringify(w));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1) });
