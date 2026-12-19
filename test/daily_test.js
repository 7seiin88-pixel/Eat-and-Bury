// The daily gift: 25, 50, 50, 75, 75, 100, 200; VIP double; a missed day starts again; after day 7 a new week.
'use strict';
process.env.TEST_MODE = 'off';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from(['']); req.method = 'GET'; req.headers = { authorization: 'Bearer ' + token }; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
const kw = off => new Date(Date.now() + 3 * 36e5 - off * 864e5).toISOString().slice(0, 10);
(async () => {
  await ACC.ready;
  const g = await new Promise(res => { const { Readable } = require('stream'); const req = Readable.from(['{}']); req.method = 'POST'; req.headers = {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, '/api/guest') });
  const tok = g.token; ok(g.me.daily7.step === 1 && g.me.daily7.today, 'a new account got day 1 when it was made');
  const seq = []; for (let i = 2; i <= 9; i++) { await ACC.withToken(tok, async a => { a.w.day = kw(1); await ACC.save(a) }); const b = (await ACC.load(tok)).w.tokens; const m = await call('/api/me', tok); seq.push([m.daily7.step, m.wal.tokens - b, m.note && m.note.daily]) }
  ok(JSON.stringify(seq.map(x => x[1])) === JSON.stringify([50, 50, 75, 75, 100, 200, 25, 50]), 'days 2..7 then a new week: ' + seq.map(x => x[1]).join(', '));
  ok(seq.every(x => x[1] === x[2]), 'the note says the same amount that was added');
  const again = await call('/api/me', tok); ok(!again.note || !again.note.daily, 'the same day gives nothing twice');
  await ACC.withToken(tok, async a => { a.w.day = kw(3); a.w.dstep = 5; await ACC.save(a) }); const m2 = await call('/api/me', tok); ok(m2.daily7.step === 1 && m2.note.daily === 25, 'a missed day starts again at day 1 (25)');
  await ACC.withToken(tok, async a => { a.w.day = kw(1); a.w.dstep = 6; a.vip = Date.now() + 864e5; await ACC.save(a) }); const m3 = await call('/api/me', tok); ok(m3.note.daily === 400 && m3.daily7.days[6] === 400, 'VIP gets double: day 7 = 400');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
