// حفر ودفن: «كأس الأسبوع», the weekly cup (15 Dec, owner + design 27-30).
// Free to enter. Every Thursday in Kuwait time: sign-up closes 20:45, the rounds start 21:00, 21:30, 22:00, 22:30.
// Everyone signs up alone (owner: «كل واحد بروحه»); at 20:45 they are paired at random into 2-against-2 teams (an odd one out
// plays with a computer). 16 teams at most; 9-16 → 16 places, 5-8 → 8, 4 → 4, fewer than 4 teams: no cup that week. Empty
// places are byes. A match: one game; each team has 3 minutes from the round's start to come (a team with nobody there loses;
// a player who is not there is played by the computer). Lost connection in the game: the seat waits 3 minutes, then the
// computer plays on (server.js). Rank points double in every match; the champions get 2,000 rupees, +300 rank points and the
// «بطل الأسبوع» frame for a week; the second team 750 each.
'use strict';
const crypto = require('crypto'), fs = require('fs'), path = require('path');
const ACC = require('./accounts');
const PUSH = (() => { try { return require('./push') } catch (e) { return { to() {} } } })(); // (16 Dec) Apple notifications
const tell = (ids, title, body) => { for (const id of ids) if (id && id !== 'cpu') PUSH.to(id, { kind: 'cup', title, body }) };
const KW = 3 * 36e5, CHECKIN = 3 * 60e3, /* (19 Dec, owner: «اوك ٣») 3 minutes from the table's opening */ MAX_TEAMS = 16;
const ROUND_AT = ['21:00', '21:30', '22:00', '22:30'], CLOSE_AT = '20:45';

// ---------- when ----------
const kwDate = t => new Date(t + KW).toISOString().slice(0, 10);
const at = (day, hm) => Date.parse(day + 'T' + hm + ':00+03:00');
// this week's Thursday (Kuwait): the coming one, or today's until its last round is over
function weekOf(now) {
  const k = new Date(now + KW); const dow = k.getUTCDay(); let add = (4 - dow + 7) % 7;
  let day = kwDate(now + add * 864e5);
  if (add === 0 && now > at(day, '23:59')) day = kwDate(now + 7 * 864e5);
  return day;
}
const TEST = { now: null }; const NOW = () => TEST.now != null ? TEST.now : Date.now();

// ---------- storage ----------
let C = null, saveC = () => {};
const ready = (async () => {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg'); const url = process.env.DATABASE_URL;
    const pool = new Pool({ connectionString: url, ssl: (process.env.PGSSL === 'on' || /\.render\.com/.test(url)) ? { rejectUnauthorized: false } : false, max: 2 });
    await pool.query('CREATE TABLE IF NOT EXISTS cups (id TEXT PRIMARY KEY, data JSONB NOT NULL, updated TIMESTAMPTZ NOT NULL DEFAULT now())');
    const r = await pool.query('SELECT data FROM cups ORDER BY id DESC LIMIT 2'); C = { all: r.rows.map(x => x.data) };
    saveC = c => pool.query('INSERT INTO cups (id,data,updated) VALUES ($1,$2,now()) ON CONFLICT (id) DO UPDATE SET data=$2, updated=now()', [c.id, c]).catch(e => console.error('cup put', e));
  } else {
    const file = path.join(__dirname, 'data', 'cups.json'); C = { all: [] };
    try { C.all = JSON.parse(fs.readFileSync(file, 'utf8')) } catch (e) {}
    let t = null; saveC = () => { if (t) return; t = setTimeout(() => { t = null; try { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(C.all.slice(0, 4))) } catch (e) { console.error('cup save', e) } }, 300) };
  }
})().catch(e => { console.error('cup store', e); C = C || { all: [] } });
function cupFor(day) {
  let c = C.all.find(x => x.id === day);
  if (!c) { c = { id: day, close: at(day, CLOSE_AT), rounds: ROUND_AT.map(h => at(day, h)), state: 'reg', players: [], teams: [], bracket: [], champ: null, second: null }; C.all.unshift(c); C.all = C.all.slice(0, 6) }
  return c;
}
const current = () => cupFor(weekOf(NOW()));
const last = () => C.all.find(x => x.state === 'done');

// ---------- the draw: pairs, then the tree ----------
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]] } return a };
function draw(c) {
  const ids = shuffle(c.players.map(p => p.id)), teams = [];
  for (let i = 0; i < ids.length && teams.length < MAX_TEAMS; i += 2) teams.push({ t: teams.length, ids: [ids[i], ids[i + 1] || 'cpu'] });
  c.out = ids.slice(MAX_TEAMS * 2); // signed up after 32 people: told there was no room
  if (teams.length < 4) { c.state = 'off'; c.teams = teams; return }
  const size = teams.length > 8 ? 16 : teams.length > 4 ? 8 : 4, slots = shuffle(teams.map(t => t.t));
  while (slots.length < size) slots.push(null);
  // byes spread out: a real team never meets a bye's empty place in pairs of two byes
  const first = []; const real = slots.filter(x => x != null), byes = size - real.length;
  for (let k = 0; k < size / 2; k++) first.push([real[k] != null ? real[k] : null, k < size / 2 - byes ? real[size / 2 + k] : null]);
  c.teams = teams; c.size = size; c.nRounds = Math.log2(size);
  c.bracket = [first.map(([a, b], i) => ({ i, a, b, win: null, room: null, here: {}, why: '' }))];
  // the rounds' times: the last round is always the final at 22:30, so fewer rounds start later
  c.rounds = ROUND_AT.slice(4 - c.nRounds).map(h => at(c.id, h));
  for (let r = 1; r < c.nRounds; r++) c.bracket.push([...Array(size / 2 ** (r + 1))].map((_, i) => ({ i, a: null, b: null, win: null, room: null, here: {}, why: '' })));
  c.state = 'drawn';
}
const NONE = -1; // (batch 103) «no team» in a slot of the tree or as a match's winner
const teamOf = (c, aid) => c.teams.find(t => t.ids.includes(aid));
function advance(c, r, m) {
  if (m.win == null) return;
  if (r + 1 < c.nRounds) { const nx = c.bracket[r + 1][m.i >> 1]; if (m.i % 2 === 0) nx.a = m.win; else nx.b = m.win; return }
  // the final
  // (batch 103) a final with no team: no champion, no second, no prizes; a final with one team: a champion and no second
  const other = m.win === m.a ? m.b : m.a;
  c.champ = m.win === NONE ? null : m.win; c.second = m.win === NONE || other === NONE ? null : other; c.state = 'done'; c.doneAt = NOW();
  const until = c.close + 7 * 864e5;
  for (const [team, place] of [[c.champ, 1], [c.second, 2]]) { const t = c.teams[team]; if (!t) continue; for (const id of t.ids) if (id !== 'cpu') prize(id, place, until) }
}
async function prize(id, place, until) { try { await ACC.lockId(id, async () => { const a = await ACC.byId(id); if (!a) return; await ACC.cupPrize(a, place, until) }) } catch (e) { console.error('cup prize', e) } }

// ---------- the clock: called every few seconds by server.js ----------
// hooks: open(match, seats) → room code (seats: [{aid, seat}]), started(code) → bool, present(code) → Set of aids at the table, start(code), forfeit(code)
let H = null;
function tick(hooks) {
  if (!C) return; if (hooks) H = hooks; const c = current(), now = NOW(); let ch = false;
  // an hour before: everyone signed up is told
  if (c.state === 'reg' && !c.told1 && now >= at(c.id, '20:00') && now < c.close) { c.told1 = 1; ch = true; tell(c.players.map(p => p.id), '🏆 كأس الأسبوع بعد ساعة', 'البطولة تبدا 9 بالليل. 8:45 نقرنك مع شريكك.') }
  if (c.state === 'reg' && now >= c.close) { draw(c); ch = true
    if (c.state === 'drawn') for (const t of c.teams) for (const id of t.ids) { const mate = t.ids.find(x => x !== id); tell([id], '🤝 شريكك بالبطولة', mate === 'cpu' ? 'تلعب مع الكمبيوتر. افتح البطولة وشوف مباراتك.' : 'انقرنت مع شريكك. افتح البطولة وشوف مباراتك.') }
    else if (c.state === 'off') tell(c.players.map(p => p.id), '🏆 كأس الأسبوع', 'ما كمل العدد هالأسبوع. نشوفك الخميس الجاي!') }
  if (c.state === 'drawn' || c.state === 'live') {
    // (batch 103) «no team» slots are settled at once, whatever the hour: the team waiting for them goes on without waiting for the round
    const settle = () => { for (let r = 1; r < c.nRounds && c.state !== 'done'; r++) for (const m of c.bracket[r]) { if (m.win != null || m.a == null || m.b == null || (m.a !== NONE && m.b !== NONE)) continue; if (m.a === NONE && m.b === NONE) { m.win = NONE; m.why = 'both' } else { m.win = m.a === NONE ? m.b : m.a; m.why = 'bye' } advance(c, r, m); ch = true } };
    settle();
    for (let r = 0; r < c.nRounds; r++) {
      if (now >= c.rounds[r] - 5 * 60e3 && now < c.rounds[r]) for (const m of c.bracket[r]) if (!m.told5 && m.a != null && m.b != null && m.a >= 0 && m.b >= 0) { m.told5 = 1; ch = true; tell([...c.teams[m.a].ids, ...c.teams[m.b].ids], '⏰ مباراتك بعد 5 دقايق', 'جهّز نفسك وافتح البطولة.') }
      if (now < c.rounds[r]) break;
      for (const m of c.bracket[r]) {
        if (m.win != null) continue;
        // a bye: the other team goes on at once
        if (r === 0 && (m.a == null || m.b == null)) { m.win = m.a != null ? m.a : m.b; m.why = 'bye'; advance(c, r, m); ch = true; continue }
        if (m.a == null || m.b == null) continue; // still waiting for the round before
        // (batch 103) a slot that holds «no team»: the other side goes on at once; two of them, and this match too has no team
        if (m.a === NONE || m.b === NONE) { if (m.a === NONE && m.b === NONE) { m.win = NONE; m.why = 'both' } else { m.win = m.a === NONE ? m.b : m.a; m.why = 'bye' } advance(c, r, m); ch = true; continue }
        if (c.state === 'drawn') { c.state = 'live'; ch = true }
        const seats = [...c.teams[m.a].ids.map((id, k) => ({ aid: id, seat: k * 2 })), ...c.teams[m.b].ids.map((id, k) => ({ aid: id, seat: k * 2 + 1 }))];
        if (!m.room && H) { m.room = H.open({ cup: c.id, r, i: m.i }, seats); m.opened = now; ch = true; tell(seats.map(s => s.aid), '⚔️ مباراتك بدت!', 'عندك 3 دقايق تقعد. بعدها القيم يبدا، والفريق اللي ما حضر منه أحد يخسر.') }
        // (19 Dec, team review) the server restarted (a deploy, a crash) while this match waited or was played: its table is opened
        // again and the players get their time to come back from now, so nobody wins or loses by a draw because the server went down
        else if (m.room && H && H.exists && !H.exists(m.room)) { m.room = H.open({ cup: c.id, r, i: m.i }, seats); m.opened = now; m.reopened = (m.reopened || 0) + 1; ch = true; tell(seats.map(s => s.aid), '⚔️ مباراتك رجعت', 'صار انقطاع بالسيرفر. ارجع للطاولة وكمّلوا.') }
        if (m.room && H && !H.started(m.room)) {
          const here = H.present(m.room), aHere = c.teams[m.a].ids.some(id => here.has(id)), bHere = c.teams[m.b].ids.some(id => here.has(id));
          const all = seats.filter(s => s.aid !== 'cpu').every(s => here.has(s.aid));
          if (all) { H.start(m.room); ch = true }
          else if (now - (m.opened || c.rounds[r]) >= CHECKIN) { // (23 Dec, owner «موافق ومتأكد», batch 18) the three minutes always count from the table's opening: a round that began late no longer finds its time already gone
            if (aHere && bHere) { H.start(m.room); ch = true }
            else { m.win = aHere ? m.a : bHere ? m.b : NONE /* (23 Dec, owner «موافق ومتأكد», batch 103) both teams away: neither goes on (it used to be a draw between the two) */; m.why = aHere || bHere ? 'absent' : 'both'; H.forfeit(m.room); advance(c, r, m); ch = true }
          }
        }
      }
    }
    settle(); // what this tick itself decided is carried on in the same tick
  }
  if (ch) saveC(c);
}
// the game at a cup table ended: seats 0/2 are team a, 1/3 team b
function over(tag, winSeat) {
  const c = C && C.all.find(x => x.id === tag.cup); if (!c || !c.bracket[tag.r]) return; const m = c.bracket[tag.r][tag.i]; if (!m || m.win != null) return;
  m.win = winSeat % 2 === 0 ? m.a : m.b; m.why = 'game'; advance(c, tag.r, m); saveC(c);
}

// ---------- what a phone may ask ----------
const nameOf = async id => { if (id === 'cpu') return { id, n: 'الكمبيوتر', av: 'p:0' }; try { const a = await ACC.byId(id); return a ? { id, n: a.prof.name || 'لاعب', av: a.prof.av || 'p:0' } : { id, n: 'لاعب', av: 'p:0' } } catch (e) { return { id, n: 'لاعب', av: 'p:0' } } };
async function view(c, aid) {
  const names = {}; for (const t of c.teams) for (const id of t.ids) names[id] = names[id] || await nameOf(id);
  const team = aid ? teamOf(c, aid) : null; let mine = null;
  if (team) for (let r = 0; r < (c.bracket || []).length; r++) for (const m of c.bracket[r]) if (m.a === team.t || m.b === team.t) { mine = { r, i: m.i, room: m.win == null ? m.room : null, at: c.rounds[r], vs: (v => v === NONE ? null : v)(m.a === team.t ? m.b : m.a), win: m.win, here: m.room && H ? [...H.present(m.room)] : [] } }
  const lc = last();
  return { id: c.id, state: c.state, close: c.close, rounds: c.rounds, nRounds: c.nRounds || 0, size: c.size || 0, count: c.players.length, max: MAX_TEAMS * 2,
    me: aid ? { in: c.players.some(p => p.id === aid), team: team ? team.t : null, out: (c.out || []).includes(aid), match: mine } : null,
    teams: c.teams.map(t => ({ t: t.t, p: t.ids.map(id => names[id]) })), bracket: (c.bracket || []).map(rs => rs.map(m => ({ i: m.i, a: m.a, b: m.b, win: m.win, why: m.why, live: !!(m.room && H && H.started(m.room) && m.win == null) }))),
    champ: c.champ, second: c.second, prize: [2000, 750], checkin: CHECKIN, now: NOW(),
    last: lc && lc !== c ? { id: lc.id, champ: lc.teams[lc.champ] ? await Promise.all(lc.teams[lc.champ].ids.map(nameOf)) : [], second: lc.teams[lc.second] ? await Promise.all(lc.teams[lc.second].ids.map(nameOf)) : [] } : null };
}
async function http(req, res, url, body) {
  const send = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(o)) };
  try {
    await ready; const auth = String(req.headers.authorization || ''), tok = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    const a = tok ? await ACC.load(tok) : null; const c = current();
    if (url === '/api/cup') return send(200, await view(c, a && a.id));
    if (!a) return send(401, { err: 'auth' });
    if (url === '/api/cup/join' && req.method === 'POST') {
      if (c.state !== 'reg' || NOW() >= c.close) return send(200, { err: 'closed', cup: await view(c, a.id) });
      if (!c.players.some(p => p.id === a.id)) { if (c.players.length >= MAX_TEAMS * 2) return send(200, { err: 'full', cup: await view(c, a.id) }); c.players.push({ id: a.id, at: NOW() }); saveC(c) }
      return send(200, { ok: true, cup: await view(c, a.id) });
    }
    if (url === '/api/cup/leave' && req.method === 'POST') {
      if (c.state !== 'reg') return send(200, { err: 'closed', cup: await view(c, a.id) });
      c.players = c.players.filter(p => p.id !== a.id); saveC(c); return send(200, { ok: true, cup: await view(c, a.id) });
    }
    return send(404, { err: 'nope' });
  } catch (e) { console.error('cup http', e); return send(500, { err: 'server' }) }
}
module.exports = { http, tick, over, ready, weekOf, _t: { TEST, current, draw, C: () => C } };
