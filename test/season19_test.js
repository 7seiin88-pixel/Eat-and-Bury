// (19 Dec, owner) the rank season follows the pass season: no halving on 1 January, one at 26 Feb (Kuwait), then «موسم الكشتة» at once
'use strict';
process.env.TEST_MODE = 'on';
const real = Date.now; let off = 0; Date.now = () => real() + off;
const ACC = require('../accounts');
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; throw new Error(m) } console.log('ok -', m) };
function call(url, body, token, method = 'POST') { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = method; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = { remoteAddress: '1.1.1.1' }; ACC.http(req, { writeHead(c) { this.c = c }, end(t) { res({ code: this.c, ...JSON.parse(t) }) } }, url) }) }
const at = iso => { off = Date.parse(iso) - real() };
(async () => {
  await ACC.ready; at('2026-12-20T12:00:00+03:00');
  const g = await call('/api/guest', { local: {} }), t = g.token;
  await ACC.withToken(t, async a => { a.st.season = '2026-12'; a.st.rp = 1000; a.st.peak = 1000; await ACC.save(a) });
  let m = await call('/api/me', null, t, 'GET'); let a = await ACC.load(t);
  console.log(JSON.stringify({s:a.st.season,rp:a.st.rp,note:m.note,pass:m.pass&&m.pass.id}));assert(a.st.season === 's1' && a.st.rp === 1000 && !(m.note && m.note.season), 'an old month-season is carried into winter: nothing halved, no prize');
  at('2027-01-01T08:00:00+03:00'); await new Promise(r => setTimeout(r, 10)); m = await call('/api/me', null, t, 'GET'); a = await ACC.load(t);
  assert(a.st.rp === 1000 && a.st.season === 's1', '1 January: no halving');
  at('2027-02-25T23:59:00+03:00'); m = await call('/api/me', null, t, 'GET'); a = await ACC.load(t); assert(a.st.rp === 1000, '25 Feb 23:59 Kuwait: still winter');
  at('2027-02-26T00:00:30+03:00'); await new Promise(r => setTimeout(r, 31e3));
  const b0 = a.w.tokens; m = await call('/api/me', null, t, 'GET'); a = await ACC.load(t);
  assert(a.st.season === 's2' && a.st.rp === 500 && a.w.tokens > b0, '26 Feb 00:00 Kuwait: the season turns, points halved, a prize paid');
  assert(m.pass && m.pass.id === 's2' && /الكشتة/.test(m.pass.ar) && m.pass.lv === 0, 'the pass is «موسم الكشتة» from level 0');
  console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED'); setTimeout(() => process.exit(), 200);
})().catch(e => { console.error(e); process.exit(1) });
