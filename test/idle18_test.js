// (18 Dec, owner rule) B stays on the table and never plays: warnings 1,2,3 then put out on the next miss.
// A has the page out of sight (bg): the legend plays his turns, no warning is ever sent to him.
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3992';
require('../server');
const post = (u, b) => fetch('http://localhost:3992' + u, { method: 'POST', body: JSON.stringify(b || {}) }).then(r => r.json());
function client() { return new Promise(res => { const ws = new WebSocket('ws://localhost:3992/'); const q = [];
  ws.onmessage = e => { q.push(JSON.parse(e.data)) };
  ws.onopen = () => res({ ws, q, say: (type, data) => ws.send(JSON.stringify({ type, data })) }) }) }
(async () => {
  await new Promise(r => setTimeout(r, 1500));
  const ca = await client(), cb = await client();
  ca.say('create', { name: 'حسين' }); await new Promise(r => setTimeout(r, 700));
  const room = [...ca.q].reverse().find(m => m.data && m.data.room); const code = room.data.room.code;
  cb.say('join', { code, name: 'سالم' }); await new Promise(r => setTimeout(r, 700));
  ca.say('start', { cfg: { mode: '2v2', decks: 1, timer: 3 } }); await new Promise(r => setTimeout(r, 1500));
  ca.say('bg', { on: true });
  const t0 = Date.now(); let ended = null;
  while (Date.now() - t0 < 150000) { await new Promise(r => setTimeout(r, 1000)); ended = cb.q.find(m => m.type === 'ended'); if (ended) break }
  const idleOf = (q, me) => q.filter(m => m.type === 'up' || m.type === 'fx').flatMap(m => (m.data && m.data.fx) || []).filter(f => f && f.t === 'idle');
  const all = cb.q.flatMap(m => JSON.stringify(m).includes('"idle"') ? [m] : []);
  const evB = []; const evA = [];
  for (const m of cb.q) { const fx = (m.data && (m.data.fx || (m.data.f && m.data.f.fx))) || []; (Array.isArray(fx) ? fx : []).forEach(f => { if (f && f.t === 'idle') evB.push(f) }) }
  console.log('B idle events', JSON.stringify(evB.map(f => [f.s, f.n, f.left])));
  console.log(ended ? 'ok - B was put out: ' + JSON.stringify(ended.data) : 'FAIL - B never put out');
  const lefts = [...new Set(evB.map(f => f.left))];
  console.log(lefts.includes(2) && lefts.includes(1) && lefts.includes(0) ? 'ok - warnings 2,1,0 left were sent' : 'FAIL - warnings ' + JSON.stringify(lefts));
  const aKicked = ca.q.find(m => m.type === 'ended');
  console.log(!aKicked ? 'ok - A (page out of sight) still at the table' : 'FAIL - A was put out');
  console.log('raw idle msgs', all.length);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1) });
