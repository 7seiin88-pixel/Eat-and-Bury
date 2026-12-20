// (19 Dec, owner) table gifts: a new phone (srv:1) is charged by the server; not enough rupees: refused and not shown
'use strict';
process.env.TEST_MODE = 'on'; process.env.PORT = '3993';
require('../server'); const ACC = require('../accounts'); const PR = require('../gift_prices.json');
const post = (u, b) => fetch('http://localhost:3993' + u, { method: 'POST', body: JSON.stringify(b || {}) }).then(r => r.json());
function client() { return new Promise(res => { const ws = new WebSocket('ws://localhost:3993/'); const q = []; ws.onmessage = e => { q.push(JSON.parse(e.data)) }; ws.onopen = () => res({ ws, q, say: (type, data) => ws.send(JSON.stringify({ type, data })) }) }) }
const wait = ms => new Promise(r => setTimeout(r, ms)); let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
(async () => {
  await wait(1500); await ACC.ready;
  const g = await post('/api/guest', { local: {} }), tok = g.token;
  await ACC.withToken(tok, async a => { a.w.tokens = 100; await ACC.save(a) });
  const ca = await client(), cb = await client(); ca.say('auth', { token: tok }); await wait(500);
  ca.say('create', { name: 'حسين' }); await wait(700); const code = [...ca.q].reverse().find(m => m.data && m.data.room).data.room.code;
  cb.say('join', { code, name: 'سالم' }); await wait(700); ca.say('start', { cfg: { mode: '2v2', decks: 1, timer: 3 } }); await wait(1500);
  const giftsSeen = () => cb.q.flatMap(m => ((m.data && m.data.fx) || [])).filter(f => f && f.t === 'gift').length;
  const g0 = giftsSeen(); ca.say('act', { a: 'gift', to: 1, id: 'crown', srv: 1 }); await wait(800); // crown 200 > 100
  ok(ca.q.some(m => m.type === 'gfail') && giftsSeen() === g0 && (await ACC.load(tok)).w.tokens === 100, 'not enough rupees: refused, not shown, nothing taken');
  ca.say('act', { a: 'gift', to: 1, id: 'rose', srv: 1 }); await wait(800);
  const me = [...ca.q].reverse().find(m => m.type === 'me');
  ok((await ACC.load(tok)).w.tokens === 100 - PR.rose && giftsSeen() === g0 + 1 && me && me.data.wal.tokens === 100 - PR.rose, `rose (${PR.rose}) taken by the server, the balance sent back, the others see it`);
  // (20 Dec, team review 3) an old phone (no srv) is charged by the server too
  ca.say('act', { a: 'gift', to: 1, id: 'rose' }); await wait(800);
  ok((await ACC.load(tok)).w.tokens === 100 - 2 * PR.rose && giftsSeen() === g0 + 2, 'old phone (no srv): the server takes the price as well');
  ca.say('act', { a: 'gift', to: 1, id: 'crown' }); await wait(800);
  ok(giftsSeen() === g0 + 2 && (await ACC.load(tok)).w.tokens === 100 - 2 * PR.rose, 'old phone without the rupees: no free gift');
  ok(PR.goat === 50, 'the goat has its price (team review 6)');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
