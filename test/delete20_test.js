// (20 Dec, team review 47) deleting an account takes his name off the gold-note gifts he sent (the privacy page says it does)
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, body, tok) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([JSON.stringify(body || {})]); req.method = 'POST'; req.headers = tok ? { authorization: 'Bearer ' + tok } : {}; req.socket = { remoteAddress: '1.1.1.1' }; ACC.http(req, { writeHead() {}, end(s) { res(JSON.parse(s)) } }, url) }) }
(async () => {
  await ACC.ready; const a = await call('/api/guest', { local: {} }), b = await call('/api/guest', { local: {} });
  await ACC.withToken(a.token, async x => { x.prof.name = 'سعود'; x.w.tokens = 50000; x.created = Date.now() - 30 * 864e5; x.st.games = 200; x.st.level = 20; x.st.recent = [{ at: Date.now(), w: 1, a: 1, b: 0, ppl: [{ id: b.me.id, n: 'P', av: 'p:1' }] }]; await ACC.save(x) });
  const g = await call('/api/gift/send', { to: b.me.id, n: 100 }, a.token);
  const inbox = await call('/api/gift/inbox', {}, b.token); ok(inbox.list && inbox.list.some(x => x.name === 'سعود'), 'before: the gift shows the sender\'s name' + (g.err ? ' (send: ' + g.err + ')' : ''));
  const d = await call('/api/delete', { sure: 'DELETE' }, a.token); ok(d.ok, 'his account is deleted');
  const inbox2 = await call('/api/gift/inbox', {}, b.token); ok(inbox2.list && inbox2.list.length && inbox2.list.every(x => x.name !== 'سعود'), 'after: his name is gone from the gift (' + (inbox2.list || []).map(x => x.name).join() + ')');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
