// (20 Dec, owner rule, approved + «متأكد») time runs out with a card lifted: that card goes down (eat the ground's match, else thrown),
// not the computer's choice. B lifts a card on each of his turns and never plays; A is out of sight (legend plays for him).
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3993';
require('../server');
function client() { return new Promise(res => { const ws = new WebSocket('ws://localhost:3993/'); const q = [];
  const c = { ws, q, say: (type, data) => ws.send(JSON.stringify({ type, data })), last: null };
  ws.onmessage = e => { const m = JSON.parse(e.data); q.push(m); if (m.type === 'up' && m.data && m.data.v) c.last = m.data.v; else if (m.type === 'up' && m.data && m.data.players) c.last = m.data };
  ws.onopen = () => res(c) }) }
(async () => {
  await new Promise(r => setTimeout(r, 1500));
  const ca = await client(), cb = await client();
  ca.say('create', { name: 'حسين' }); await new Promise(r => setTimeout(r, 700));
  const room = [...ca.q].reverse().find(m => m.data && m.data.room); const code = room.data.room.code;
  cb.say('join', { code, name: 'سالم' }); await new Promise(r => setTimeout(r, 700));
  ca.say('start', { cfg: { mode: '1v1', decks: 1 } }); await new Promise(r => setTimeout(r, 1500));
  ca.say('bg', { on: true });
  let ok = 0, bad = 0, tries = 0; const t0 = Date.now();
  while (Date.now() - t0 < 120000 && tries < 3) {
    await new Promise(r => setTimeout(r, 300));
    const v = cb.last; if (!v || v.turn !== 0 || v.war || !(v.phase === 'choose' || v.phase === 'throw')) continue;
    const h = v.players[0].hand, gr = (v.ground || []).map(g => g.r);
    const c = h.find(x => x.r !== 'JK' && gr.includes(x.r)) || h.find(x => x.r !== 'JK' && !gr.includes(x.r));
    if (!c || (v.phase === 'throw' && gr.includes(c.r))) continue;
    tries++; const want = c.id;
    cb.say('act', { a: 'sel', card: want });
    const mv = v.moves; let gone = false; const t1 = Date.now();
    while (Date.now() - t1 < 16000) { await new Promise(r => setTimeout(r, 250)); const w = cb.last; if (w && (w.moves !== mv || w.turn !== 0)) { gone = !w.players[0].hand.some(x => x.id === want); break } }
    if (gone) ok++; else bad++;
    console.log('try', tries, c.r + c.s, gone ? 'played' : 'NOT played', 'phase', v.phase, 'hand', h.map(x => x.r).join(''), 'ground', gr.join(''), 'draw', v.drawN, 'lone', v.lone);
    await new Promise(r => setTimeout(r, 1500));
  }
  console.log(tries && !bad ? 'ok - the lifted card was played at every timeout (' + ok + ')' : 'FAIL - ok ' + ok + ' bad ' + bad + ' tries ' + tries);
  process.exit(tries && !bad ? 0 : 1);
})().catch(e => { console.error(e); process.exit(1) });
