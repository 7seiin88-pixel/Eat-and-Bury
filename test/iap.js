// node test/iap.js — Apple purchases (iap.js + /api/iap/*): a made-up certificate chain shaped like Apple's (made with openssl
// here, thrown away after), signed transactions, and what the server gives. Needs openssl on the computer.
'use strict';
process.env.IAP_TEST = '1'; process.env.IAP_SANDBOX = 'off';
const { execSync } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto');
const D = fs.mkdtempSync(path.join(os.tmpdir(), 'iapt-'));
const sh = c => execSync(c, { cwd: D, stdio: 'pipe', shell: '/bin/bash' });
fs.writeFileSync(path.join(D, 'ext.cnf'), `[root]\nbasicConstraints=critical,CA:TRUE\nkeyUsage=critical,keyCertSign,cRLSign\n[mid]\nbasicConstraints=critical,CA:TRUE,pathlen:0\nkeyUsage=critical,keyCertSign,cRLSign\n1.2.840.113635.100.6.2.1=ASN1:NULL\n[leaf]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n1.2.840.113635.100.6.11.1=ASN1:NULL\n[bad]\nbasicConstraints=critical,CA:FALSE\nkeyUsage=critical,digitalSignature\n`);
for (const k of ['root', 'mid', 'leaf', 'bad', 'other']) sh(`openssl ecparam -name prime256v1 -genkey -noout -out ${k}.key`);
const cnf = fs.existsSync('/etc/ssl/openssl.cnf') ? '/etc/ssl/openssl.cnf' : '';
sh(`openssl req -x509 -new -key root.key -subj "/CN=T Root" -days 30 -out root.pem -extensions root -config <(cat ${cnf} ext.cnf)`);
sh(`openssl req -x509 -new -key other.key -subj "/CN=T Other" -days 30 -out other.pem -extensions root -config <(cat ${cnf} ext.cnf)`);
sh('openssl req -new -key mid.key -subj "/CN=T Mid" -out mid.csr && openssl x509 -req -in mid.csr -CA root.pem -CAkey root.key -CAcreateserial -days 30 -out mid.pem -extfile ext.cnf -extensions mid');
sh('openssl req -new -key leaf.key -subj "/CN=T Leaf" -out leaf.csr && openssl x509 -req -in leaf.csr -CA mid.pem -CAkey mid.key -CAcreateserial -days 30 -out leaf.pem -extfile ext.cnf -extensions leaf');
sh('openssl req -new -key bad.key -subj "/CN=T Bad" -out bad.csr && openssl x509 -req -in bad.csr -CA mid.pem -CAkey mid.key -CAcreateserial -days 30 -out bad.pem -extfile ext.cnf -extensions bad');
const der = f => new crypto.X509Certificate(fs.readFileSync(path.join(D, f))).raw.toString('base64');
const key = f => crypto.createPrivateKey(fs.readFileSync(path.join(D, f)));
const b64u = b => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
function jws(payload, o = {}) { const chain = o.chain || ['leaf.pem', 'mid.pem', 'root.pem'];
  const h = b64u(JSON.stringify({ alg: 'ES256', x5c: chain.map(der) })), p = b64u(JSON.stringify(payload));
  const sig = crypto.sign('sha256', Buffer.from(h + '.' + p), { key: key(o.signer || 'leaf.key'), dsaEncoding: 'ieee-p1363' }); return h + '.' + p + '.' + b64u(sig) }
const IAP = require('../iap'); IAP._pin(new crypto.X509Certificate(fs.readFileSync(path.join(D, 'root.pem'))).fingerprint256);
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++ };
const tx = (o = {}) => ({ bundleId: 'com.eatandbury.app', environment: 'Production', productId: 'com.eatandbury.app.rupees1200', transactionId: String(o.id || 1000), originalTransactionId: String(o.id || 1000), purchaseDate: Date.now(), ...o });
const throws = (f, why) => { try { f(); return false } catch (e) { return !why || e.message === why } };
// 1. the checks
ok(IAP.txOf(jws(tx())).prod.n === 1200, 'a good transaction is read');
ok(throws(() => IAP.txOf(jws(tx(), { signer: 'mid.key' })), 'sig'), 'signed by another key: refused');
ok(throws(() => IAP.txOf(jws(tx(), { chain: ['leaf.pem', 'mid.pem', 'other.pem'] }))), 'a chain to another root: refused');
ok(throws(() => IAP.txOf(jws(tx(), { chain: ['bad.pem', 'mid.pem', 'root.pem'], signer: 'bad.key' })), 'leaf'), 'a leaf without Apple\'s marker: refused');
ok(throws(() => IAP.txOf(jws(tx({ bundleId: 'com.other.app' })), 'bundle')), 'another app: refused');
ok(throws(() => IAP.txOf(jws(tx({ environment: 'Sandbox' })), 'sandbox')), 'a sandbox purchase at launch: refused');
ok(throws(() => IAP.txOf(jws(tx({ productId: 'com.eatandbury.app.free' })), 'product')), 'an unknown product: refused');
const t = jws(tx()), parts = t.split('.'); const body = JSON.parse(Buffer.from(parts[1].replace(/-/g, '+').replace(/_/g, '/'), 'base64')); body.productId = 'com.eatandbury.app.rupees60000';
ok(throws(() => IAP.txOf(parts[0] + '.' + b64u(JSON.stringify(body)) + '.' + parts[2]), 'sig'), 'a changed product: refused');
ok(IAP.accountOfToken(IAP.tokenOf('a1b2c3d4e5f6')) === 'a1b2c3d4e5f6', 'the account token goes both ways');
// 2. the server: a player buys, the same purchase twice, VIP, a restore, a refund from Apple
(async () => {
  const ACC = require('../accounts'); await ACC.ready;
  const call = (url, b, tok) => new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([JSON.stringify(b || {})]); req.method = 'POST'; req.headers = tok ? { authorization: 'Bearer ' + tok } : {};
    const out = { writeHead() {}, end(s) { res(JSON.parse(s)) } }; ACC.http(req, out, url) });
  const g = await call('/api/guest', {}), tok = g.token, id = g.me.id || (await call('/api/me', {}, tok)).id;
  const me0 = await call('/api/me', {}, tok), t0 = me0.wal ? me0.wal.tokens : me0.tokens;
  const N = r => (r && r.note) || {};
  const r1 = await call('/api/iap/apple', { jws: jws(tx({ id: 5001, appAccountToken: IAP.tokenOf(id) })) }, tok);
  ok(N(r1).iap && N(r1).iap.ok && N(r1).iap.got === 2400, 'first top-up 1,200 gives 2,400 (doubled once): ' + JSON.stringify(N(r1).iap));
  const r2 = await call('/api/iap/apple', { jws: jws(tx({ id: 5001 })) }, tok);
  ok(N(r2).iap && N(r2).iap.dup, 'the same purchase again gives nothing');
  const g2 = await call('/api/guest', {}); const r3 = await call('/api/iap/apple', { jws: jws(tx({ id: 5001 })) }, g2.token);
  ok(N(r3).iap && N(r3).iap.dup, 'the same purchase on another player gives nothing');
  const r4 = await call('/api/iap/apple', { jws: jws(tx({ id: 5002, appAccountToken: IAP.tokenOf(id) })) }, g2.token);
  ok(N(r4).iap && N(r4).iap.err === 'other', 'a purchase made for another player: refused');
  const vip = jws(tx({ id: 6001, productId: 'com.eatandbury.app.vip.month', expiresDate: Date.now() + 30 * 864e5, appAccountToken: IAP.tokenOf(id) }));
  const r5 = await call('/api/iap/apple', { jws: vip }, tok); ok(N(r5).iap && N(r5).iap.ok && r5.vip, 'VIP bought: on');
  const r6 = await call('/api/iap/restore', { list: [vip, jws(tx({ id: 6002, productId: 'com.eatandbury.app.vip.month', expiresDate: Date.now() - 864e5 }))] }, tok);
  ok(N(r6).restored && N(r6).restored.includes('com.eatandbury.app.vip.month') && r6.vip, 'restore: VIP comes back, the expired one is skipped');
  const before = (await call('/api/me', {}, tok));
  const note = { signedPayload: jws({ notificationType: 'REFUND', data: { bundleId: 'com.eatandbury.app', signedTransactionInfo: jws(tx({ id: 5001, appAccountToken: IAP.tokenOf(id), revocationDate: Date.now() })) } }) };
  const r7 = await call('/api/iap/notify', note); ok(r7.ok, 'Apple\'s refund note is accepted');
  const after = await call('/api/me', {}, tok); const tk = m => (m.wal ? m.wal.tokens : m.tokens);
  ok(tk(before) - tk(after) === 2400, 'the refunded rupees go back: ' + tk(before) + ' → ' + tk(after));
  const r8 = await call('/api/iap/notify', { signedPayload: 'x.y.z' }); ok(r8.err === 'iap', 'a made-up note: refused');
  // (20 Dec, team review 1) the starter pack twice: the second gives the $1.99 pack, not 3,000 again
  const g3 = await call('/api/guest', {}), t3 = g3.token, id3 = g3.me.id || (await call('/api/me', {}, t3)).id;
  const s1 = await call('/api/iap/apple', { jws: jws(tx({ id: 7001, productId: 'com.eatandbury.app.starter', appAccountToken: IAP.tokenOf(id3) })) }, t3);
  const s2 = await call('/api/iap/apple', { jws: jws(tx({ id: 7002, productId: 'com.eatandbury.app.starter', appAccountToken: IAP.tokenOf(id3) })) }, t3);
  ok(N(s1).iap.got === 3000 && N(s2).iap.got > 0 && N(s2).iap.got < 3000, 'starter twice: 3,000 then the small pack (' + N(s1).iap.got + ', ' + N(s2).iap.got + ')');
  // (20 Dec, team review 2) a refund note without our account mark still finds the buyer by its own row
  const b2 = await call('/api/me', {}, t3);
  const r9 = await call('/api/iap/notify', { signedPayload: jws({ notificationType: 'REFUND', data: { bundleId: 'com.eatandbury.app', signedTransactionInfo: jws(tx({ id: 7001, productId: 'com.eatandbury.app.starter', revocationDate: Date.now() })) } }) });
  const a2 = await call('/api/me', {}, t3);
  ok(r9.ok && tk(b2) - tk(a2) === 3000, 'a refund without the account mark is taken back: ' + tk(b2) + ' → ' + tk(a2));
  try { fs.rmSync(D, { recursive: true, force: true }) } catch (e) {}
  console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0)
})().catch(e => { console.error(e); process.exit(1) });
