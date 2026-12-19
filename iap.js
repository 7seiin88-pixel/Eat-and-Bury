// حفر ودفن: Apple in-app purchases (StoreKit 2), checked on the server.
// (17 Dec, Hussain: «اي شي ناقص زهبه») the phone sends the signed transaction Apple gave it (a JWS); the server checks Apple
// signed it (the certificate chain up to Apple's own root, pinned here by its fingerprint) and only then gives what was bought.
// Nothing here talks to Apple: the check needs no key and no network. The App Store Server Notifications (renewals, refunds)
// come signed the same way.
//   APPLE_BUNDLE   the app's id (default com.eatandbury.app)
//   IAP_SANDBOX    'on' to accept TestFlight / sandbox purchases too (they are free test purchases); off at launch unless testing
'use strict';
const crypto = require('crypto');

// Apple Root CA - G3 (the root that signs StoreKit 2 transactions), SHA-256 fingerprint
let APPLE_ROOT_G3 = '63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179';
// the marker Apple puts in the leaf certificate (1.2.840.113635.100.6.11.1) and in the intermediate (1.2.840.113635.100.6.2.1)
const OID_LEAF = Buffer.from('060a2a864886f76364060b01', 'hex'), OID_MID = Buffer.from('060a2a864886f763640602 01'.replace(/ /g, ''), 'hex');

const BUNDLE = () => process.env.APPLE_BUNDLE || 'com.eatandbury.app';
const P = 'com.eatandbury.app.';
// what each App Store product gives (the ids to make in App Store Connect)
const PRODUCTS = {
  [P + 'rupees500']: { kind: 'cash', n: 500, usd: 0.99 },
  [P + 'rupees1200']: { kind: 'cash', n: 1200, usd: 1.99 },
  [P + 'rupees3000']: { kind: 'cash', n: 3000, usd: 3.99 },
  [P + 'rupees8000']: { kind: 'cash', n: 8000, usd: 9.99 },
  [P + 'rupees20000']: { kind: 'cash', n: 20000, usd: 19.99 },
  [P + 'rupees60000']: { kind: 'cash', n: 60000, usd: 49.99 },
  [P + 'starter']: { kind: 'starter', n: 3000, usd: 1.99 },          // once per player
  [P + 'vip.month']: { kind: 'vip', usd: 4.99 },                     // auto-renewable subscription, 1 month
  [P + 'pass.gold']: { kind: 'pass', usd: 4.99 }                     // non-renewing: the gold track of the season it was bought in
};

const b64u = s => Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
/** -> the payload when Apple signed it, else throws (with a short reason) */
function verifyJWS(jws, now) {
  const parts = String(jws || '').split('.'); if (parts.length !== 3) throw new Error('form');
  let head; try { head = JSON.parse(b64u(parts[0]).toString('utf8')) } catch (e) { throw new Error('head') }
  if (head.alg !== 'ES256' || !Array.isArray(head.x5c) || head.x5c.length < 2 || head.x5c.length > 4) throw new Error('alg');
  const certs = head.x5c.map(c => new crypto.X509Certificate(Buffer.from(c, 'base64')));
  const root = certs[certs.length - 1];
  if (root.fingerprint256.replace(/:/g, '').toUpperCase() !== APPLE_ROOT_G3) throw new Error('root');
  // (19 Dec, team review) the certificates are checked at the time Apple signed (signedDate), as Apple asks: an old purchase being
  // restored was signed with certificates that may have expired since; a date later than now is never taken
  let sd = 0; try { sd = +JSON.parse(b64u(parts[1]).toString('utf8')).signedDate || 0 } catch (e) {}
  const t = now || (sd > 0 && sd <= Date.now() + 864e5 ? sd : Date.now());
  for (let i = 0; i < certs.length; i++) {
    const c = certs[i]; if (t < Date.parse(c.validFrom) - 864e5 || t > Date.parse(c.validTo) + 864e5) throw new Error('dates');
    const up = certs[Math.min(i + 1, certs.length - 1)]; if (!c.verify(up.publicKey)) throw new Error('chain');
    if (i < certs.length - 1 && !c.checkIssued(up)) throw new Error('issuer');
  }
  if (!certs[0].raw.includes(OID_LEAF)) throw new Error('leaf');
  if (certs.length > 2 && !certs[1].raw.includes(OID_MID)) throw new Error('mid');
  const ok = crypto.verify('sha256', Buffer.from(parts[0] + '.' + parts[1]), { key: certs[0].publicKey, dsaEncoding: 'ieee-p1363' }, b64u(parts[2]));
  if (!ok) throw new Error('sig');
  try { return JSON.parse(b64u(parts[1]).toString('utf8')) } catch (e) { throw new Error('body') }
}
/** a transaction the game may use: Apple's, this app's, a product we sell, the right environment */
function txOf(jws) {
  const p = verifyJWS(jws);
  if (p.bundleId !== BUNDLE()) throw new Error('bundle');
  const env = p.environment || 'Production';
  if (env !== 'Production' && process.env.IAP_SANDBOX !== 'on') throw new Error('sandbox');
  const prod = PRODUCTS[p.productId]; if (!prod) throw new Error('product');
  return { id: String(p.transactionId), orig: String(p.originalTransactionId || p.transactionId), product: p.productId, prod, env,
    bought: +p.purchaseDate || 0, expires: +p.expiresDate || 0, revoked: +p.revocationDate || 0, acct: accountOfToken(p.appAccountToken) };
}
// the phone buys with appAccountToken = the player's id as a UUID, so a renewal or a refund that comes from Apple finds him
const tokenOf = id => '00000000-0000-4000-8000-' + String(id || '').toLowerCase().replace(/[^0-9a-f]/g, '').padStart(12, '0').slice(-12);
const accountOfToken = u => { const m = /^00000000-0000-4000-8000-([0-9a-f]{12})$/i.exec(String(u || '')); return m ? m[1].toLowerCase() : null };
/** an App Store Server Notification (v2): -> { type, sub, tx } with its transaction checked */
function notification(body) {
  const n = verifyJWS(body && body.signedPayload);
  const d = n.data || {}; if (d.bundleId && d.bundleId !== BUNDLE()) throw new Error('bundle');
  return { type: n.notificationType || '', sub: n.subtype || '', tx: d.signedTransactionInfo ? txOf(d.signedTransactionInfo) : null };
}
module.exports = { PRODUCTS, verifyJWS, txOf, tokenOf, accountOfToken, notification };
// tests only (test/iap.js): a made-up root in place of Apple's; refused unless IAP_TEST=1 (never set on Render)
module.exports._pin = fp => { if (process.env.IAP_TEST !== '1') throw new Error('tests only'); APPLE_ROOT_G3 = String(fp).replace(/:/g, '').toUpperCase() };
