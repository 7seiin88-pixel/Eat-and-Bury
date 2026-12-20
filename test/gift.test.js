// Gold notes (rupee gifts) server test: eligibility, limits, races, stale phones, double claims.
// Runs against the file store, or PostgreSQL when DATABASE_URL is set.
'use strict';
process.env.TEST_MODE = process.env.TEST_MODE || 'on';
const ACC = require('../accounts');
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exitCode = 1; throw new Error(m) } console.log('ok -', m) };
function call(url, body, token, method = 'POST') {
  return new Promise(res => {
    const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = method; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = { remoteAddress: '1.1.1.1' };
    const out = { writeHead(c) { this.c = c }, end(t) { res({ code: this.c, ...JSON.parse(t) }) } };
    ACC.http(req, out, url);
  });
}
async function guest() { const r = await call('/api/guest', { local: {} }); return { tok: r.token, id: r.me.id } }
async function acc(tok) { return ACC.load(tok) }
async function edit(tok, fn) { return ACC.withToken(tok, async a => { fn(a); await ACC.save(a); return a }) }
const bal = async tok => (await acc(tok)).w.tokens;
async function playWith(tok, others) { for (let i = 0; i < 5; i++) await ACC.withToken(tok, a => ACC.gameOver(a, { won: true, my: 10, op: 5, ppl: others.map(o => ({ id: o.id, n: 'P', av: 'p:1' })) })) }
const old = a => { a.created = Date.now() - 4 * 864e5 };

(async () => {
  await ACC.ready; await require('../social').ready;
  const A = await guest(), B = await guest(), C = await guest(), D = await guest(), X = await guest(), F = await guest(), P = await guest();
  // (20 Dec, owner) friends and diwaniya members: 5 a day up to 5,000; a stranger only after a game together, 2 a day up to 1,000. B, C and F are A's friends here
  const FRI = { [A.id]: [B.id, C.id, F.id] }; { const SO = require('../social'), f0 = SO.friendsOf; SO.friendsOf = id => [...(FRI[id] || []), ...f0(id)] }
  await call('/api/me', null, A.tok, 'GET'); await call('/api/me', null, B.tok, 'GET'); await call('/api/me', null, C.tok, 'GET'); await call('/api/me', null, D.tok, 'GET');

  let r = await call('/api/gift/send', { to: B.id, n: 500 }, A.tok); assert(r.err === 'age', 'new account cannot gift (3 days)');
  await edit(A.tok, old); r = await call('/api/gift/send', { to: B.id, n: 500 }, A.tok); assert(r.err === 'games', 'fewer than 5 games cannot gift');
  await playWith(A.tok, [B, C]);
  r = await call('/api/gift/who', null, A.tok, 'GET'); assert(r.list.some(x => x.id === B.id && x.why.includes('played')), 'B is in A\'s list (played together)');
  assert((await acc(A.tok)).st.recent.length === 3, 'only the last 3 games are kept');
  // (19 Dec, owner) strangers can be gifted too: the one asked for comes first in the list
  r = await call('/api/gift/who', { to: X.id }, A.tok); assert(r.noPlay === true && !r.list.some(x => x.id === X.id) && r.leftN === 5 && r.keep === 1000, 'a stranger he never played with is not in the list (noPlay), 5 gifts left, 1,000 kept');
  r = await call('/api/gift/send', { to: X.id, n: 500 }, A.tok); assert(r.err === 'played', 'a stranger he never played with: refused (played)');
  r = await call('/api/gift/send', { to: F.id, n: 500 }, A.tok); assert(!r.err, 'A can gift a friend (500)');
  r = await call('/api/gift/send', { to: B.id, n: 50 }, A.tok); assert(r.err === 'n', 'below the minimum refused');
  r = await call('/api/gift/send', { to: B.id, n: 5001 }, A.tok); assert(r.err === 'n', 'above 5,000 refused');

  const a0 = await bal(A.tok), b0 = await bal(B.tok);
  r = await call('/api/gift/send', { to: B.id, n: 500 }, A.tok); assert(!r.err && r.note.giftSent.n === 500, 'A sends B 500');
  assert(await bal(A.tok) === a0 - 500, 'A lost exactly 500');
  assert(await bal(B.tok) === b0, 'B gets nothing until he opens it');
  const bPhone = (await call('/api/me', null, B.tok, 'GET')); const inbox = await call('/api/gift/inbox', null, B.tok, 'GET'); assert(bPhone.giftIn === 1 && inbox.list.length === 1 && inbox.list[0].n === 500, 'B sees one gift waiting');
  const gid = inbox.list[0].id;
  // ten claims at once: only one may pay
  const cl = await Promise.all(Array.from({ length: 10 }, () => call('/api/gift/claim', { id: gid }, B.tok)));
  assert(cl.filter(x => !x.err).length === 1, 'ten claims at once: exactly one pays');
  assert(await bal(B.tok) === b0 + 500, 'B got exactly 500');
  // B's phone still thinks it has the old balance, with the old cr: the gift must stay
  r = await call('/api/sync', { wal: { tokens: bPhone.wal.tokens, owned: bPhone.wal.owned, slams: bPhone.wal.slams, cr: bPhone.wal.cr } }, B.tok); assert(r.wal.tokens === b0 + 500, 'a stale phone (new app) does not wipe the gift');
  // and the phone's own spending still counts
  r = await call('/api/sync', { wal: { tokens: bPhone.wal.tokens - 30, owned: bPhone.wal.owned, slams: bPhone.wal.slams, cr: bPhone.wal.cr } }, B.tok); assert(r.wal.tokens === b0 + 500 - 30, 'the phone\'s own spending (30) is still taken');
  r = await call('/api/sync', { wal: { tokens: bPhone.wal.tokens - 30, owned: bPhone.wal.owned, slams: bPhone.wal.slams, cr: bPhone.wal.cr } }, B.tok); assert(r.wal.tokens === b0 + 500 - 30, 'the same sync twice does not take it twice');

  // 5 gifts a day: 2 sent already, 60 at the same moment and only 3 more go
  const a1 = await bal(A.tok);
  const many = await Promise.all(Array.from({ length: 60 }, () => call('/api/gift/send', { to: C.id, n: 100 }, A.tok)));
  const okN = many.filter(x => !x.err).length; assert(okN === 3 && many.some(x => x.err === 'count'), '5 gifts a day holds under 60 parallel sends (' + okN + ')');
  assert(await bal(A.tok) === a1 - 300, 'A lost exactly 300, no more');
  const inC = await call('/api/gift/inbox', null, C.tok, 'GET'); assert(inC.list.reduce((n, g) => n + g.n, 0) === 300, 'ledger has exactly 300 for C');
  // rupee cap 5,000 a day still holds
  const M = await guest(); await call('/api/me', null, M.tok, 'GET'); await edit(M.tok, old); await playWith(M.tok, [C]); FRI[M.id] = [C.id, X.id];
  r = await call('/api/gift/send', { to: C.id, n: 5000 }, M.tok); assert(!r.err, 'M sends 5,000');
  r = await call('/api/gift/send', { to: X.id, n: 100 }, M.tok); assert(r.err === 'day', 'the 5,000 a day cap still holds');
  // the first 1,000 rupees stay
  const K = await guest(); await call('/api/me', null, K.tok, 'GET'); await edit(K.tok, old); await playWith(K.tok, [B]); await edit(K.tok, a => { a.w.tokens = 1200; a.w.paid = [] });
  r = await call('/api/gift/send', { to: B.id, n: 500 }, K.tok); assert(r.err === 'keep', 'cannot gift into the first 1,000 (1,200 - 500)');
  r = await call('/api/gift/send', { to: B.id, n: 200 }, K.tok); assert(!r.err && await bal(K.tok) === 1000, 'can gift what is above 1,000');

  // receive cap 10,000: three old senders who played with D send 5,000 each
  const S = []; for (let i = 0; i < 3; i++) { const s = await guest(); await call('/api/me', null, s.tok, 'GET'); await edit(s.tok, old); await playWith(s.tok, [D]); FRI[s.id] = [D.id]; S.push(s) }
  const rs = await Promise.all(S.map(s => call('/api/gift/send', { to: D.id, n: 5000 }, s.tok)));
  assert(rs.filter(x => !x.err).length === 2 && rs.some(x => x.err === 'full'), 'receive cap 10,000 a day holds');

  // bought rupees wait 48 hours
  const H = await guest(); await call('/api/me', null, H.tok, 'GET'); await edit(H.tok, old); await playWith(H.tok, [B]); await edit(H.tok, a => { a.w.tokens = 1100; a.w.paid = [] });
  const t = await call('/api/test/topup', { n: 500 }, H.tok); assert(!t.err, 'test top-up works');
  r = await call('/api/gift/send', { to: B.id, n: 500 }, H.tok); assert(r.err === 'hold', 'just-bought rupees cannot be gifted (48 h)');

  // a game prize and a gift claim at the same time: both must land
  const Q = await guest(); await call('/api/me', null, Q.tok, 'GET'); await edit(Q.tok, old); await playWith(Q.tok, [B]);
  await call('/api/gift/send', { to: B.id, n: 300 }, Q.tok); const g2 = (await call('/api/gift/inbox', null, B.tok, 'GET')).list[0];
  const b2 = await bal(B.tok);
  await Promise.all([call('/api/gift/claim', { id: g2.id }, B.tok), ACC.withToken(B.tok, a => ACC.gameOver(a, { won: true, my: 1, op: 0 })), ACC.withToken(B.tok, a => ACC.warWon(a, 40))]);
  assert(await bal(B.tok) >= b2 + 300 + 20 + 2, 'gift + game prize + war at the same time all land, nothing lost (' + (await bal(B.tok) - b2) + ')');

  // blocked
  const so = require('../social'); const Z = await guest(); await call('/api/me', null, Z.tok, 'GET'); await edit(Z.tok, old); await playWith(Z.tok, [B]);
  { const { Readable } = require('stream'); const req = Readable.from([JSON.stringify({ id: Z.id })]); req.method = 'POST'; req.headers = { authorization: 'Bearer ' + B.tok }; await new Promise(res => so.http(req, { writeHead() {}, end: res }, '/api/so/block', { id: Z.id })) }
  r = await call('/api/gift/send', { to: B.id, n: 200 }, Z.tok); assert(r.err === 'who', 'cannot gift someone who blocked you');

  { // a player he played with (not a friend): 2 gifts a day, up to 1,000
    const G = await guest(); await edit(G.tok, a => { old(a); a.w.tokens = 20000 }); await playWith(G.tok, [P]);
    let q = await call('/api/gift/who', { to: P.id }, G.tok); assert(q.list[0].id === P.id && q.list[0].close === false && q.str.leftN === 2 && q.str.left === 1000, 'played together: in the list, 2 gifts and 1,000 left for strangers');
    q = await call('/api/gift/send', { to: P.id, n: 600 }, G.tok); assert(!q.err, 'played together: 600 goes');
    q = await call('/api/gift/send', { to: P.id, n: 500 }, G.tok); assert(q.err === 'sday' && q.left === 400, 'over 1,000 a day to strangers: refused (400 left)');
    q = await call('/api/gift/send', { to: P.id, n: 400 }, G.tok); assert(!q.err, 'the second one (400) goes');
    q = await call('/api/gift/send', { to: P.id, n: 100 }, G.tok); assert(q.err === 'scount', 'a third gift to a stranger the same day: refused');
    // (20 Dec, owner) the generous list: given less received in the week, never under 0
    const kg = (await acc(G.tok)).st.kw; assert(kg.g === 1000 && kg.n === 1000, 'the giver\'s week: 1,000');
    const inb = await call('/api/gift/inbox', null, P.tok, 'GET'); for (const g of inb.list) await call('/api/gift/claim', { id: g.id }, P.tok);
    const kp = (await acc(P.tok)).st.kw; assert(kp.r === 1000 && kp.n === 0, 'the receiver\'s week: 1,000 received, place 0 (not under 0)');
    await edit(P.tok, a => { old(a); a.st.games = 50 }); await playWith(P.tok, [G]);
    q = await call('/api/gift/send', { to: G.id, n: 300 }, P.tok); assert(!q.err, 'he gifts 300 back');
    const kp2 = (await acc(P.tok)).st.kw; assert(kp2.g === 300 && kp2.r === 1000 && kp2.n === 0, 'gave 300, received 1,000: still 0');
    const ib2 = await call('/api/gift/inbox', null, G.tok, 'GET'); for (const g of ib2.list) await call('/api/gift/claim', { id: g.id }, G.tok);
    const kg2 = (await acc(G.tok)).st.kw; assert(kg2.n === 700, 'gave 1,000, received 300: 700') }
  const log = await call('/api/gift/log', null, A.tok, 'GET'); assert(log.list.length === 5 && log.list.every(x => x.out), 'A\'s gift log shows all 5 gifts he sent');
  console.log(process.exitCode ? 'SOME FAILED' : 'ALL PASSED'); setTimeout(() => process.exit(), 300);
})().catch(e => { console.error(e); process.exit(1) });
