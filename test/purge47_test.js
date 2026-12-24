// (24 Dec, team batch 47, the lawyer's text) the daily clean-up, on made-up rows in the file store only: what it counts, what it removes, what it must keep
'use strict';
process.env.TEST_MODE = 'on'; process.env.ADMIN_KEY = 'k-test'; delete process.env.PURGE47;
const ACC = require('../accounts'), SO = require('../social');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
const mk = (mod, url, token, body, hdr) => new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(hdr || {}) }; req.socket = { remoteAddress: '1.1.1.1' }; const out = { writeHead() {}, end: t => res(JSON.parse(t)) }; mod === SO ? mod.http(req, out, url, body || {}) : mod.http(req, out, url) });
const D = 864e5, Y = 365 * D, now = Date.now(), ADM = { 'x-admin-key': 'k-test' };
(async () => {
  await ACC.ready; await (SO.ready || Promise.resolve()); const S = ACC._store47;
  const P = []; for (let i = 0; i < 7; i++) P.push(await mk(ACC, '/api/guest', null, { local: {} })); const [A, B, C, Dd, E, F, G] = P.map(x => x.me.id);
  const tokA0 = (await ACC.byId(A)).w.tokens;
  await mk(ACC, '/api/admin/ban', null, { id: C, days: 3650 }, ADM); await mk(ACC, '/api/admin/ban', null, { id: Dd, days: 7 }, ADM);
  await mk(ACC, '/api/admin/comp', null, { id: E, lost: 100, ref: 't47', why: 'test' }, ADM);
  ok((await ACC.byId(C)).ban > now + 3000 * D && (await ACC.byId(Dd)).ban > now && ((await ACC.byId(E)).comp || []).some(c => !c.seen), 'set up: C banned for good, D for 7 days, E has a compensation not seen');
  // gold notes
  const gl = S.gload(); const g = (o) => { const row = { id: ++S.gseq, src: A, dst: B, n: 100, kind: 'gold', why: '', sname: 'x', at: now, got: 0, ...o }; gl.push(row); return row.id };
  const g1 = g({ at: now - 3 * Y, got: now - 2 * Y }), g2 = g({ at: now - 2 * Y, got: now - 180 * D }), g3 = g({ at: now - 400 * D, n: 700 }), g4 = g({ at: now - 400 * D, src: 'ffffffffffff', n: 300 }),
    g5 = g({ at: now - 2 * Y, got: now - 30 * D, kind: 'refund' }), g6 = g({ at: now - 180 * D }), g7 = g({ at: now - 500 * D, n: 250 }); S.gsave();
  // purchases
  const il = S.iload(); const ip = (tx, o) => { il[tx] = { tx, acct: A, product: 'p', env: '', gave: 100, at: now, ...o } };
  ip('i1', { at: now - 6 * Y }); ip('i2', { at: now - 6 * Y, revoked: now - 30 * D }); ip('i3', { at: now - 6 * Y, acct: E }); ip('i4', { at: now - 6 * Y, acct: F }); ip('i5', { at: now - 1 * Y }); ip('i6', { at: now - 6 * Y, revoked: now - 200 * D }); ip('i7', { at: now - 6 * Y, acct: 'eeeeeeeeeeee' });
  // reports
  const R = (o) => ({ by: G, who: B, reason: 'other', note: '', ts: now - 300 * D, ctx: { chat: ['كلام'] }, ...o });
  SO._reports47.set([R({ ts: now - 400 * D }), R({ closed: now - 100 * D, ts: now - 301 * D }), R({ who: C, closed: now - 100 * D }), R({ closed: now - 10 * D, ts: now - 20 * D }), R({ who: Dd, closed: now - 100 * D }), R({ by: F, who: G, ts: now - 5 * D })]);

  // 1) the first look only counts
  const d = await ACC.purge47(true, now);
  console.log('   dry:', JSON.stringify(d));
  ok(d.dry && d.iap.old === 6 && d.iap.del === 3 && d.iap.kept === 3, 'purchases, counted: 6 past 5 years, 3 would go (i1, i6, i7), 3 kept (taken back 30 days ago; a compensation not seen; an open report)');
  ok(d.gifts.old === 4 && d.gifts.del === 4 && d.gifts.backSum === 950 && d.gifts.back.length === 2 && d.gifts.back.every(x => x.to === A) && d.gifts.noSender === 1, 'gold notes, counted: 4 past the year would go, 950 rupees would go back to the sender (two notes), one sender is gone');
  ok(d.reports.all === 6 && d.reports.open === 2 && d.reports.closedYoung === 1 && d.reports.banKept === 2 && d.reports.del === 1, 'reports, counted: 2 open, 1 closed 10 days ago, 2 kept by a ban, 1 would go');
  ok(S.gload().length === 7 && Object.keys(S.iload()).length === 7 && SO._reports47.get().length === 6 && (await ACC.byId(A)).w.tokens === tokA0, 'counting removed nothing and moved no rupee');

  // 2) the real run
  const r = await ACC.purge47(false, now);
  const ids = S.gload().map(x => x.id).sort((x, y) => x - y);
  ok(JSON.stringify(ids) === JSON.stringify([g2, g5, g6].sort((x, y) => x - y)), 'gold notes left: opened 6 months ago, the refund chase of 30 days ago, the unopened one of 6 months (' + ids + ')');
  ok((await ACC.byId(A)).w.tokens === tokA0 + 950 && r.gifts.backSum === 950, 'the two unopened notes past the year went back to the sender: +950 (' + ((await ACC.byId(A)).w.tokens - tokA0) + ')');
  ok(JSON.stringify(Object.keys(S.iload()).sort()) === JSON.stringify(['i2', 'i3', 'i4', 'i5']), 'purchases left: i2 (taken back 30 days ago), i3 (compensation), i4 (open report), i5 (a year old): ' + Object.keys(S.iload()).sort());
  const left = SO._reports47.get(); ok(left.length === 5 && !left.some(x => x.who === B && x.closed && now - x.closed > 90 * D), 'reports left: 5 (the open ones, the young closed one, the two under a ban)');
  const r2 = await ACC.purge47(false, now); ok(r2.gifts.backSum === 0 && r2.iap.del === 0 && r2.reports.del === 0 && (await ACC.byId(A)).w.tokens === tokA0 + 950, 'a second run the same day finds nothing: no rupee goes back twice');

  // 3) a ban that ended lets its report go; a ban for good never does
  await mk(ACC, '/api/admin/ban', null, { id: Dd, days: 0 }, ADM); const r3 = await ACC.purge47(false, now);
  ok(r3.reports.del === 1 && SO._reports47.get().some(x => x.who === C) && !SO._reports47.get().some(x => x.who === Dd), 'the 7-day ban lifted: its report goes; the report under the ban for good stays');

  // 4) the admin's «خلص», and the upper limit
  const rep = SO._reports47.get().find(x => x.by === F); let c = await mk(SO, '/api/so/report-close', null, { by: rep.by, who: rep.who, ts: rep.ts }, ADM); ok(c.ok && c.closed > 0 && rep.closed, '«خلص» closes a report');
  c = await mk(SO, '/api/so/report-close', null, { by: rep.by, who: rep.who, ts: rep.ts, open: true }, ADM); ok(c.ok && !rep.closed, '«افتحه» opens it again');
  c = await mk(SO, '/api/so/report-close', null, { by: rep.by, who: rep.who, ts: rep.ts }, {}); ok(c.err === 'no', 'without the admin key: refused');
  const many = []; for (let i = 0; i < 1998; i++) many.push(R({ ts: now - i * 1000 - D })); many.push(R({ closed: now - D, ts: now - 2 * D }), R({ who: C, closed: now - D, ts: now - 2 * D })); SO._reports47.set(many);
  const tokG = P[6].token; c = await mk(SO, '/api/so/report', tokG, { id: A, reason: 'spam' }); const L = SO._reports47.get();
  ok(c.ok && L.length === 2000 && L.filter(x => !x.closed).length === 1999 && L.some(x => x.who === C && x.closed), 'over 2,000: the closed one goes, never an open one nor one under a ban (' + L.length + ')');
  c = await mk(SO, '/api/so/report', tokG, { id: B, reason: 'spam' }); ok(c.ok && SO._reports47.get().length === 2001, 'when nothing may go the list grows past 2,000 rather than lose an open report (' + SO._reports47.get().length + ')');

  // 5) the day's run: only when PURGE47 is set, at 4 in Kuwait, once a day, and the first run only counts
  const at4 = Date.UTC(2027, 0, 10, 1, 5), at5 = Date.UTC(2027, 0, 10, 2, 5);
  ok((await ACC.purge47Tick(at4)) === null, 'PURGE47 not set: nothing runs');
  process.env.PURGE47 = 'on'; ok((await ACC.purge47Tick(at5)) === null, '5 in the morning: not the hour');
  const t1 = await ACC.purge47Tick(at4); ok(t1 && t1.dry === true, 'PURGE47=on, the very first run: counts only');
  ok((await ACC.purge47Tick(at4 + 60e3)) === null, 'the same day: not twice');
  const t2 = await ACC.purge47Tick(at4 + D); ok(t2 && t2.dry === false, 'the next day at 4: the real run');
  process.env.PURGE47 = 'count'; const t3 = await ACC.purge47Tick(at4 + 2 * D); ok(t3 && t3.dry === true, 'PURGE47=count: counts only, every day');
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
