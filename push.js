// حفر ودفن: Apple notifications (APNs) for the app (16 Dec, owner: «سوه اشعارات ابل»).
// The phone sends its device token (/api/push/token); the server sends a few short notes: the weekly cup (an hour before,
// the draw, «your match has started»), and gold notes received. Nothing is sent until the owner sets the key on Render:
//   APNS_KEY      the .p8 key's text (Apple Developer → Keys → a key with «Apple Push Notifications service»)
//   APNS_KEY_ID   the key's id, APNS_TEAM_ID the team id (7DYX4SGC9V), APNS_TOPIC the app's id (com.eatandbury.app)
// A TestFlight or App Store phone uses Apple's main server; a phone run from Xcode uses the sandbox (it says which, «env»).
'use strict';
const http2 = require('http2'), crypto = require('crypto');
const ACC = require('./accounts');
const CFG = () => ({ key: (process.env.APNS_KEY || '').replace(/\\n/g, '\n'), kid: process.env.APNS_KEY_ID || '', team: process.env.APNS_TEAM_ID || '7DYX4SGC9V', topic: process.env.APNS_TOPIC || 'com.eatandbury.app' });
const on = () => { const c = CFG(); return !!(c.key && c.kid && c.team) };
let JWT = { t: '', at: 0 };
const b64u = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
function jwt() { // Apple's token: ES256, renewed every 50 minutes
  const c = CFG(), now = Math.floor(Date.now() / 1000); if (JWT.t && now - JWT.at < 3000) return JWT.t;
  const head = b64u(JSON.stringify({ alg: 'ES256', kid: c.kid })), body = b64u(JSON.stringify({ iss: c.team, iat: now }));
  const sig = crypto.sign('sha256', Buffer.from(head + '.' + body), { key: c.key, dsaEncoding: 'ieee-p1363' });
  JWT = { t: head + '.' + body + '.' + b64u(sig), at: now }; return JWT.t;
}
const SESS = {};
function session(env) { const host = process.env.APNS_HOST || (env === 'dev' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com'); let s = SESS[env];
  if (!s || s.closed || s.destroyed) { s = SESS[env] = http2.connect(host); s.on('error', () => { SESS[env] = null }); s.setTimeout(10 * 60e3, () => { try { s.close() } catch (e) {} SESS[env] = null }) } return s }
function sendOne(tok, env, note) { return new Promise(res => {
  try {
    const c = CFG(), payload = JSON.stringify({ aps: { alert: { title: note.title, body: note.body }, sound: 'default', 'thread-id': note.kind || 'eb' }, kind: note.kind || '', ...(note.data || {}) });
    const req = session(env).request({ ':method': 'POST', ':path': '/3/device/' + tok, authorization: 'bearer ' + jwt(), 'apns-topic': c.topic, 'apns-push-type': 'alert', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + 3600), 'content-type': 'application/json' });
    let st = 0, out = ''; req.on('response', h => { st = h[':status'] }); req.on('data', d => out += d); req.on('end', () => res({ st, out })); req.on('error', e => res({ st: 0, out: String(e) })); req.setTimeout(8000, () => { try { req.close() } catch (e) {} res({ st: 0, out: 'timeout' }) });
    req.end(payload);
  } catch (e) { res({ st: 0, out: String(e) }) } }) }
const STAT = { sent: 0, bad: 0, off: 0 };
// to one player (every phone of his); a token Apple says is gone is dropped
async function to(aid, note) {
  if (!aid || aid === 'cpu') return; if (!on()) { STAT.off++; return }
  try { const a = await ACC.byId(aid); const toks = (a && Array.isArray(a.push) ? a.push : []).filter(x => x && x.t); const gone = [];
    for (const x of toks) { const r = await sendOne(x.t, x.env === 'dev' ? 'dev' : 'prod', note); if (r.st === 200) STAT.sent++; else { STAT.bad++; if (r.st === 410 || /BadDeviceToken|Unregistered/.test(r.out)) gone.push(x.t) } }
    if (gone.length) await ACC.lockId(aid, async () => { const b = await ACC.byId(aid); if (!b) return; b.push = (b.push || []).filter(x => !gone.includes(x.t)); await ACC.save(b) });
  } catch (e) { console.error('push', e) } }
// the phone's token
async function token(a, b) { const t = String(b && b.token || '').replace(/[^0-9a-f]/gi, '').slice(0, 200); if (t.length < 32) return { err: 'token' };
  const env = b.env === 'dev' ? 'dev' : 'prod'; a.push = [{ t, env, at: Date.now() }, ...(Array.isArray(a.push) ? a.push : []).filter(x => x.t !== t)].slice(0, 4); await ACC.save(a); return { ok: true, on: on() } }
module.exports = { to, token, on, STAT, _t: { jwt, CFG } };
