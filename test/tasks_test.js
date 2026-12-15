// The day's three tasks (30, 60, 100): picked per player, counted from the games, taken once, back to new ones the next day.
'use strict';
process.env.TEST_MODE = 'off';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = { authorization: 'Bearer ' + token }; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
(async () => {
  await ACC.ready;
  const g = await new Promise(res => { const { Readable } = require('stream'); const req = Readable.from(['{}']); req.method = 'POST'; req.headers = {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, '/api/guest') });
  const tok = g.token, t0 = g.me.tasks;
  ok(t0 && t0.list.length === 3 && t0.list.map(x => x.pay).join() === '30,60,100' && t0.list.map(x => x.tier).join() === '0,1,2', 'three tasks: easy 30, middle 60, hard 100');
  const m1 = await call('/api/me', tok); ok(JSON.stringify(m1.tasks.list.map(x => x.k)) === JSON.stringify(t0.list.map(x => x.k)), 'the same three all day');
  const k0 = t0.list[0].k; const r0 = await call('/api/task/claim', tok, { k: k0 }); ok(r0.note.task.refused === 'notyet', 'not done yet: nothing paid');
  // fill every counter as if many games were played today
  await ACC.withToken(tok, async a => { const d = a.st.daily && a.st.daily.d || new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10); a.st.daily = { d, games: 5, wins: 2, wars: 6, tauf: 4, dig: 2, hisn: 1, king: 1, jkGold: 1 }; await ACC.save(a) });
  const before = (await ACC.load(tok)).w.tokens; let paid = 0;
  for (const x of t0.list) { const r = await call('/api/task/claim', tok, { k: x.k }); paid += (r.note.task.pay || 0) }
  const after = (await ACC.load(tok)).w.tokens; ok(paid === 190 && after - before === 190, 'all three done and taken: +190 (' + (after - before) + ')');
  const again = await call('/api/task/claim', tok, { k: k0 }); ok(again.note.task.refused === 'got' && (await ACC.load(tok)).w.tokens === after, 'taken once only');
  const par = await Promise.all([0, 1, 2, 3, 4].map(() => call('/api/task/claim', tok, { k: t0.list[1].k }))); ok(par.every(r => r.note.task.refused === 'got'), 'five at once after: nothing more');
  const m2 = await call('/api/me', tok); ok(m2.tasks.list.every(x => x.done && x.got), 'the list says done and taken');
  ok((await call('/api/task/claim', tok, { k: 'nope' })).note.task.refused === 'none', 'a task that is not mine today: refused');
  await ACC.withToken(tok, async a => { a.st.daily.d = '2000-01-01'; await ACC.save(a) }); const m3 = await call('/api/me', tok); ok(m3.tasks.list.every(x => !x.got && x.have === 0), 'a new day: new counts, nothing taken');
  // a fresh account racing its claims
  const g2 = await new Promise(res => { const { Readable } = require('stream'); const req = Readable.from(['{}']); req.method = 'POST'; req.headers = {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, '/api/guest') });
  await ACC.withToken(g2.token, async a => { a.st.daily = { d: new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10), games: 5, wins: 2, wars: 6, tauf: 4, dig: 2, hisn: 1, king: 1, jkGold: 1 }; await ACC.save(a) });
  const b2 = (await ACC.load(g2.token)).w.tokens; await Promise.all(Array.from({ length: 10 }, () => call('/api/task/claim', g2.token, { k: g2.me.tasks.list[2].k })));
  ok((await ACC.load(g2.token)).w.tokens - b2 === 100, '10 claims at once of the hard one: paid 100 once');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
