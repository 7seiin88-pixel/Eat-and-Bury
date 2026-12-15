// Apple notifications: the token is kept; the JWT is a valid ES256; a note reaches a fake Apple server with the right headers;
// a token Apple calls gone is dropped; a gold note sent tells the receiver; nothing is sent without the key.
'use strict';
process.env.TEST_MODE = 'on';
const http2 = require('http2'), crypto = require('crypto');
const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' });
const got = []; const srv = http2.createServer(); srv.on('stream', (st, h) => { let b = ''; st.on('data', d => b += d); st.on('end', () => { got.push({ h, b: JSON.parse(b) }); const bad = h[':path'].includes('dead'); st.respond({ ':status': bad ? 410 : 200 }); st.end(bad ? '{"reason":"Unregistered"}' : '') }) });
srv.listen(0, async () => {
  const ACC = require('../accounts'), PUSH = require('../push');
  let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
  function call(url, token, body) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = {}; ACC.http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url) }) }
  await ACC.ready; const A = await call('/api/guest', null, {}), B = await call('/api/guest', null, {});
  const tk = 'ab'.repeat(32), r0 = await call('/api/push/token', A.token, { token: tk, env: 'prod' }); ok(r0.ok && r0.on === false, 'the token is kept; nothing set up yet (on: false)');
  await PUSH.to(A.me.id, { title: 'x', body: 'y' }); ok(got.length === 0 && PUSH.STAT.off === 1, 'without the key nothing is sent');
  process.env.APNS_KEY = privateKey.export({ type: 'pkcs8', format: 'pem' }); process.env.APNS_KEY_ID = 'KEY123'; process.env.APNS_HOST = 'http://localhost:' + srv.address().port;
  const j = PUSH._t.jwt().split('.'), okSig = crypto.verify('sha256', Buffer.from(j[0] + '.' + j[1]), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(j[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
  ok(okSig && JSON.parse(Buffer.from(j[0], 'base64')).kid === 'KEY123' && JSON.parse(Buffer.from(j[1], 'base64')).iss === '7DYX4SGC9V', 'the JWT is ES256, signed by the key, with the key id and the team');
  await PUSH.to(A.me.id, { kind: 'cup', title: 'عنوان', body: 'كلام' }); const g0 = got[0];
  ok(g0 && g0.h[':path'] === '/3/device/' + tk && g0.h['apns-topic'] === 'com.eatandbury.app' && g0.h['apns-push-type'] === 'alert' && g0.b.aps.alert.title === 'عنوان', 'the note reaches Apple with the right path, topic and words');
  // a dead token is dropped, the live one stays
  await call('/api/push/token', A.token, { token: 'dead'.repeat(8) + 'cd'.repeat(16), env: 'prod' }); await PUSH.to(A.me.id, { title: 't', body: 'b' });
  const a2 = await ACC.load(A.token); ok(a2.push.length === 1 && a2.push[0].t === tk, 'a token Apple says is gone is dropped');
  // a gold note sent: the receiver is told
  await call('/api/push/token', B.token, { token: 'cd'.repeat(32), env: 'dev' });
  await ACC.withToken(A.token, async a => { a.created = Date.now() - 5 * 864e5; a.st.games = 9; a.w.tokens = 10000; a.st.recent = [{ at: Date.now(), w: 1, a: 1, b: 0, ppl: [{ id: B.me.id, n: 'ب', av: 'p:1', mate: false }] }]; await ACC.save(a) });
  const n0 = got.length, s = await call('/api/gift/send', A.token, { to: B.me.id, n: 500 }); await new Promise(r => setTimeout(r, 400));
  const gn = got.slice(n0).find(x => x.b.kind === 'gift'); ok(s.note && s.note.giftSent && gn && /أهداك 500/.test(gn.b.aps.alert.body), 'a gold note sent: the receiver gets «… أهداك 500 روبية»');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
});
