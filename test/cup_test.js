// The weekly cup: sign-up alone, random pairs at 20:45, the tree (16/8/4, byes), check-in (3 minutes), forfeits, the final's prizes.
'use strict';
process.env.TEST_MODE = 'on';
const ACC = require('../accounts'), CUP = require('../cup');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
function call(url, token, body, mod) { return new Promise(res => { const { Readable } = require('stream'); const req = Readable.from([body ? JSON.stringify(body) : '']); req.method = body ? 'POST' : 'GET'; req.headers = token ? { authorization: 'Bearer ' + token } : {}; req.socket = {}; (mod || ACC).http(req, { writeHead() {}, end: t => res(JSON.parse(t)) }, url, body || {}) }) }
const TOK = new Map();
const guest = async () => { const g = await call('/api/guest', null, {}); try { TOK.set(g.me.id, g.token) } catch (e) {} return g };
const G0 = c => TOK.get(c.teams[0].ids.find(x => x !== 'cpu'));
(async () => {
  await ACC.ready; await CUP.ready; CUP._t.C().all = []; const T = CUP._t.TEST;
  const day = CUP.weekOf(Date.now()), t = hm => Date.parse(day + 'T' + hm + ':00+03:00');
  ok(new Date(Date.parse(day + 'T12:00:00+03:00')).getUTCDay() === 4, 'the cup is on a Thursday: ' + day);
  T.now = t('18:00');
  // 22 people sign up → 11 teams → a tree of 16 with 5 byes
  const P = []; for (let i = 0; i < 22; i++) { const g = await guest(); P.push(g) }
  for (const g of P) { const r = await call('/api/cup/join', g.token, {}, CUP); if (!r.ok) ok(false, 'join ' + JSON.stringify(r)) }
  const v0 = await call('/api/cup', P[0].token, null, CUP); ok(v0.count === 22 && v0.me.in && v0.state === 'reg', '22 signed up, alone');
  await call('/api/cup/join', P[0].token, {}, CUP); ok((await call('/api/cup', P[0].token, null, CUP)).count === 22, 'signing up twice counts once');
  // the clock with fake tables
  const rooms = new Map(); let n = 0; const H = { open(tag, seats) { const code = 'R' + (n++); rooms.set(code, { tag, seats, here: new Set(), started: false, gone: false }); return code }, started: c => rooms.get(c).started, present: c => rooms.get(c).here, start(c) { rooms.get(c).started = true }, forfeit(c) { rooms.get(c).gone = true } };
  T.now = t('20:46'); CUP.tick(H);
  const v1 = await call('/api/cup', P[0].token, null, CUP); ok(v1.state === 'drawn' && v1.teams.length === 11 && v1.size === 16 && v1.nRounds === 4, 'at 20:45: 11 teams of two, a tree of 16');
  ok(v1.teams.every(x => x.p.length === 2) && new Set(v1.teams.flatMap(x => x.p.map(p => p.id))).size === 22, 'everyone in exactly one team');
  const late = await guest(); ok((await call('/api/cup/join', late.token, {}, CUP)).err === 'closed', 'sign-up closed after 20:45');
  T.now = t('21:00') + 1000; CUP.tick(H);
  const b0 = CUP._t.current().bracket[0]; ok(b0.filter(m => m.why === 'bye').length === 5 && b0.filter(m => m.room).length === 3, 'round 1: 5 byes go through, 3 tables opened');
  // table 0: everyone comes → starts; table 1: one team only comes → after 5 minutes it wins; table 2: one player of each team → plays with computers
  const live = b0.filter(m => m.room), C = CUP._t.current(), ids = tm => C.teams[tm].ids;
  const r0 = rooms.get(live[0].room); [...ids(live[0].a), ...ids(live[0].b)].forEach(id => r0.here.add(id)); CUP.tick(H); ok(r0.started, 'all four here: the game starts at once');
  const r1 = rooms.get(live[1].room); ids(live[1].a).forEach(id => r1.here.add(id));
  const r2 = rooms.get(live[2].room); r2.here.add(ids(live[2].a)[0]); r2.here.add(ids(live[2].b)[1]);
  T.now = t('21:02'); CUP.tick(H); ok(!r1.started && !r1.gone && live[1].win == null, 'before 3 minutes nobody loses');
  T.now = t('21:03') + 1000; CUP.tick(H); ok(r1.gone && live[1].win === live[1].a && live[1].why === 'absent', 'after 3 minutes: the team that never came loses');
  ok(r2.started, 'one of each team here after 3 minutes: they play (computers for the others)');
  CUP.over(r0.tag, 1); CUP.over(r2.tag, 2); ok(live[0].win === live[0].b && live[2].win === live[2].a, 'the games\' ends move the winners on');
  // play every next round to the end: always the first team present wins
  for (const [hm, r] of [['21:30', 1], ['22:00', 2], ['22:30', 3]]) { T.now = t(hm) + 1000; CUP.tick(H); for (const m of CUP._t.current().bracket[r]) { if (m.win != null || !m.room) continue; const R = rooms.get(m.room); [...ids(m.a), ...ids(m.b)].forEach(id => R.here.add(id)); CUP.tick(H); CUP.over(R.tag, 0) } }
  const c = CUP._t.current(); ok(c.state === 'done' && c.champ != null && c.second != null, 'the final is played: a champion and a second');
  await new Promise(r => setTimeout(r, 300));
  const champs = c.teams[c.champ].ids, a = await ACC.byId(champs[0]), s2 = await ACC.byId(c.teams[c.second].ids[0]);
  ok(a.cupUntil > Date.now() && a.st.rp >= 300 && a.st.cups === 1, 'the champions: +300 rank points and the frame for a week');
  ok(ACC.pub(a).cup === true, 'their card says «بطل الأسبوع»');
  ok(a.w.cr >= 2000 && s2.w.cr >= 750, 'prizes: 2,000 and 750 rupees');
  // too few: 6 people → 3 teams → no cup
  CUP._t.C().all = []; T.now = t('18:00'); const Q = []; for (let i = 0; i < 6; i++) Q.push(await guest()); for (const g of Q) await call('/api/cup/join', g.token, {}, CUP);
  T.now = t('20:46'); CUP.tick(H); ok(CUP._t.current().state === 'off', 'fewer than 4 teams: no cup this week');
  // 9 people → 5 teams (one with a computer) → a tree of 8
  CUP._t.C().all = []; T.now = t('18:00'); const W = []; for (let i = 0; i < 9; i++) W.push(await guest()); for (const g of W) await call('/api/cup/join', g.token, {}, CUP);
  T.now = t('20:46'); CUP.tick(H); const c9 = CUP._t.current(); ok(c9.size === 8 && c9.teams.length === 5 && c9.teams.some(x => x.ids.includes('cpu')), '9 people: 5 teams, the odd one with a computer, a tree of 8');
  // (23 Dec, game channel, team batch 73) the server came back after a cut: the table is gone (H.exists says no), so it is opened again and its three minutes start from the new opening
  T.now = t('21:30') + 1000; /* a tree of 8 starts at 21:30 */ CUP.tick(H); const m9 = CUP._t.current().bracket[0].find(m => m.room && m.win == null), old9 = m9.room;
  H.exists = c => rooms.has(c) && !rooms.get(c).lost; rooms.get(old9).lost = true; T.now = t('21:32'); CUP.tick(H);
  ok(m9.room && m9.room !== old9 && m9.reopened === 1 && m9.opened === T.now && rooms.has(m9.room), 'the server is back and the table is gone: it is opened again (a new table, counted as re-opened)');
  T.now = t('21:34'); CUP.tick(H); ok(m9.win == null, 'two minutes after the re-opening nobody has lost (the three minutes count from it, not from 21:30)');
  T.now = t('21:35') + 2000; CUP.tick(H); ok(m9.win != null, 'three minutes after the re-opening with nobody there: the match is decided');
  delete H.exists;
  // ===== (23 Dec, owner «موافق ومتأكد») batch 18: the three minutes always count from the table's opening =====
  const fresh = async n => { CUP._t.C().all = []; T.now = t('18:00'); const G = []; for (let i = 0; i < n; i++) G.push(await guest()); for (const g of G) await call('/api/cup/join', g.token, {}, CUP); T.now = t('20:46'); CUP.tick(H); return CUP._t.current() };
  const sit = (c, m, which) => { const R = rooms.get(m.room); for (const tm of which) c.teams[tm].ids.forEach(id => R.here.add(id)); return R };
  { const c = await fresh(16); ok(c.size === 8 && c.nRounds === 3, '16 people: a tree of 8, three rounds');
    T.now = t('21:30') + 1000; CUP.tick(H); for (const m of c.bracket[0]) { const R = sit(c, m, [m.a, m.b]); CUP.tick(H) }
    // the first round runs long: its last game ends at 22:02, after the second round's hour (22:00)
    T.now = t('22:02'); for (const m of c.bracket[0]) CUP.over(rooms.get(m.room).tag, 0); CUP.tick(H);
    const s0 = c.bracket[1][0]; ok(s0.room && s0.opened === T.now, 'the next table opens when its teams are known (22:02), after the round\'s hour');
    T.now = t('22:04'); CUP.tick(H); ok(s0.win == null, '18: two minutes after the opening nobody has lost, though the round\'s hour was four minutes ago');
    sit(c, s0, [s0.a]); T.now = t('22:05') + 2000; CUP.tick(H); ok(s0.win === s0.a && s0.why === 'absent', '18: three minutes after the opening the team that came wins');
    // ===== batch 103: both teams away =====
    const s1 = c.bracket[1][1]; ok(s1.win === -1 && s1.why === 'both', '103: both teams away: neither goes on, no draw');
    const f = c.bracket[2][0]; ok(f.win === s0.a && f.why === 'bye' && c.state === 'done' && c.champ === s0.a && c.second == null, '103: the team waiting for them goes on at once; a final with one team: a champion, no second');
    const v = await call('/api/cup', G0(c), null, CUP); ok(v.champ === s0.a && v.second == null, '103: the phone is told a champion and no second') }
  { const c = await fresh(16); T.now = t('21:30') + 1000; CUP.tick(H); T.now = t('21:33') + 2000; CUP.tick(H);
    ok(c.bracket[0].every(m => m.win === -1 && m.why === 'both'), '103: a first round where nobody came: four matches with no team');
    ok(c.bracket[1].every(m => m.win === -1) && c.bracket[2][0].win === -1, '103: two empty slots in a row: the next match has no team either, up to the final');
    await new Promise(r => setTimeout(r, 200));
    const any = await ACC.byId(c.teams[0].ids[0]); ok(c.state === 'done' && c.champ == null && c.second == null && c.doneAt > 0 && !(any.cupUntil > Date.now()) && !(any.st.cups > 0), '103: an empty final: the cup closes with no champion, no second and no prize') }
  console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})();
