// حفر ودفن: the server runs every online game. Same rules as the app (engine_core.js is generated from it),
// so no player's phone is in charge any more: nobody waits for a slow "host" and nobody can cheat by editing the page.
'use strict';
const CLEAN = (() => { try { return require('./clean') } catch (e) { return { mask: x => x } } })();

const vm = require('vm'), fs = require('fs'), path = require('path');
const CORE = fs.readFileSync(path.join(__dirname, 'engine_core.js'), 'utf8');
const SCRIPT = new vm.Script(CORE + '\n;function __getS(){return S}\nfunction __setGen(){gen++}\nfunction __ctx(){return {sum,teamScore,nextIdx,isLone,ORDER,canThrow,throwable,mustNow,mustEat,canSleep,onGround}}\n', { filename: 'engine_core.js' });
const TURN_MS = 10000, AWAY_MS = 2000, IDLE_KICK = 3, WAR_GRACE = 300, LATE_MS = 2000, NET_GRACE = 500; // (19 Dec, owner) NET_GRACE: a slow line is not counted against him (a move half a second late on its way) // (18 Dec, owner) away: the legend plays after 2s; «late» = played in the last 2 seconds
const WATCH_DELAY = 30000; // (15 Dec, owner with «متأكد؟») a watcher sees the game 30 seconds late, and never the players' hidden cards, so nobody can pass them on   // (11 Dec) three turns in a row played by the computer: out
// the legend computer thinks in a helper thread (mcworker.js); if it is busy or late the computer plays as the pro would
const MCSTAT = { ask: 0, used: 0, late: 0, err: 0 };
let MCW = null, MCSEQ = 0, MCWAIT = new Map(), MCDEAD = false;
function mcBoot() {
  if (MCW || MCDEAD) return MCW;
  try {
    const { Worker } = require('worker_threads'); MCW = new Worker(path.join(__dirname, 'mcworker.js'));
    MCW.on('message', m => { const cb = MCWAIT.get(m.id); if (cb) { MCWAIT.delete(m.id); cb(m.err ? null : m.act) } });
    MCW.on('error', e => { console.error('mcworker', e); MCDEAD = true; MCW = null; for (const cb of MCWAIT.values()) cb(null); MCWAIT.clear() });
    MCW.on('exit', () => { MCW = null; for (const cb of MCWAIT.values()) cb(null); MCWAIT.clear() });
  } catch (e) { MCDEAD = true; MCW = null }
  return MCW;
}
function mcAsk(snap, seat, cb) { const w = mcBoot(); if (!w || MCWAIT.size >= 3) return cb(null); const id = ++MCSEQ; MCSTAT.ask++; MCWAIT.set(id, cb); w.postMessage({ id, seat, snap, opts: { K: 12, ms: 350, seed: (Date.now() & 0x7fffffff) } }); setTimeout(() => { if (MCWAIT.has(id)) { MCWAIT.delete(id); MCSTAT.late++; cb(null) } }, 1400) }


class Game {
  constructor(room, cfg, hooks) {
    this.room = room; this.hooks = hooks; this.twSeen = {}; this.timers = new Set(); this.fx = []; this.upT = null; this.turnKey = ''; this.turnDeadline = 0; this.sel = {}; this.dead = false; this.idle = {}; this.good = {}; this.legend = new Set(); this.own = {}; this.bot = {};
    const T = this.timers, self = this;
    const ctx = {
      Math, JSON, console, Array, Object, String, Number, Boolean, Set, Map, Date,
      NET_ON: true, LANG: cfg.lang === 'en' ? 'en' : 'ar',
      performance: { now: () => Date.now() },
      setTimeout: (fn, ms) => { const h = setTimeout(() => { T.delete(h); if (!self.dead) try { fn() } catch (e) { console.error('engine', e) } }, ms); T.add(h); return h },
      clearTimeout: h => { clearTimeout(h); T.delete(h) },
      render: () => this.changed(),
      say: (i, t) => this.push({ t: 'say', s: i, text: String(t) }),
      endGame: () => { const S = this.S; if (S) S.phase = 'over'; this.push({ t: 'over' }); this.flush(); this.sendHands(); this.hooks.over && this.hooks.over(this) },
    };
    vm.createContext(ctx); SCRIPT.runInContext(ctx); this.ctx = ctx;
    // moves made by anyone (people or the computer) become effects every phone animates
    const E = ctx, sayT = (i, ar, en) => ctx.say(i, ctx.LANG === 'ar' ? ar : en);
    const d0 = E.declareEat; E.declareEat = function (i, card, r, incl = null) { const S = self.S; S.moves = (S.moves || 0) + 1; const n = (S.chain && !S.eatCut) ? (S.eatN || 1) + 1 : 1; S.eatN = n; S.eatCut = false; d0(i, card, r, incl); self.push({ t: 'eat', s: i, c: card }); sayT(i, card.r === 'JK' ? 'جوكر!' : n === 1 ? 'آكل' : 'وباكل', card.r === 'JK' ? 'Joker!' : n === 1 ? 'Eat!' : 'Eat again!') };
    const c0 = E.intercept; E.intercept = function (j, card, fire = false) { const S = self.S; if (!S || !S.war) return; const w = S.war, pl = w.leader, vic = [...(w.victims || [])];
      // a computer on a chair cuts with the fire button now and then (more often the bigger the war), so its own fire effect shows, as in games against the computer (same chances); never when the table plays without effects.
      try { if (!fire && S.players[j] && !S.players[j].human) { const n = ((w.pot && w.pot.length) || 0) + ((w.targets && w.targets.length) || 0); if (!(S.cfg && S.cfg.fx === false) && Math.random() < (n >= 5 ? .55 : n >= 3 ? .25 : .08)) fire = true } } catch (e) {}
      S.eatCut = true; c0(j, card); self.push({ t: 'cut', s: j, c: card, fire: !!fire }); sayT(j, fire ? 'طق!' : 'قطع!', fire ? 'Slap!' : 'Cut!'); self.autoEvents('cut', j, pl, vic) };
    const r0 = E.resolveWar; E.resolveWar = function () { const S = self.S; if (!S || !S.war) return; const lostTo = self.bigLoss(S.war); S.moves = (S.moves || 0) + 1; const W = S.war.leader, fought = S.war.pot.length > 1, gain = E.__ctx().sum([...S.war.targets, ...S.war.pot]);
      r0(); self.push({ t: 'win', s: W, gain }); if (fought) self.autoEvents('win', W); lostTo.forEach(j => self.push({ t: 'auto', s: j, ev: 'lost', n: (Math.random() * 6) | 0 })); if (gain > 50) self.push({ t: 'auto', s: W, ev: 'winbig', n: (Math.random() * 6) | 0 }); { const tw = (S.stats && S.stats[W] && S.stats[W].tw) || 0; if (tw > (self.twSeen[W] || 0)) { self.twSeen[W] = tw; self.push({ t: 'auto', s: W, ev: 'tauf', n: (Math.random() * 6) | 0 }) } } if (self.hooks.war) try { self.hooks.war(W, gain) } catch (e) { console.error(e) } };
    const t0 = E.throwCard; E.throwCard = function (i, c) { const S = self.S; S.moves = (S.moves || 0) + 1; const sleeping = S.players[i].hand.length === 2 && S.draw.length > 0; t0(i, c); self.push({ t: 'throw', s: i, c }); if (sleeping) sayT(i, 'على كرت', 'Sleeping') };
    const dr0 = E.drawCards; E.drawCards = function (i, n) { const k = dr0(i, n); if (k) self.push({ t: 'draw', s: i, n: k }); return k }; // phones animate and play the card sound
    const s0 = E.startTurn; E.startTurn = function (i) { const S = self.S; if (S) S.moves = (S.moves || 0) + 1; s0(i); const S2 = self.S; if (S2 && S2.turn === i && S2.phase === 'choose' && !S2.chain) self.push({ t: 'turn', s: i }) };
    // names and who is a person, then deal
    E.newGame({ mode: cfg.mode, decks: cfg.decks, timer: cfg.timer, level: cfg.level, hints: !!cfg.hints, fx: cfg.fx !== false });
    // (11 Dec) the legend's look-ahead for a legend table, and for a seat whose person was put out for not playing (idle kick)
    {
      const aiOrig = ctx.aiChoose;
      ctx.aiChoose = function (i) {
        const S = self.S, p = S && S.players && S.players[i];
        const awayL = !!(p && p.human && self.isAway(i)); /* (18 Dec, owner) a person who left the game for a moment (a call, another app) is played by the legend until he is back */
        if (cfg.level !== 'legend' && !self.legend.has(i) && !awayL) return aiOrig.apply(this, arguments);
        if (!p || (p.human && !awayL) || S.war || S.phase !== 'choose' || self.dead) return aiOrig.apply(this, arguments);
        const key = S.turn + '|' + p.hand.map(c => c.id).join(','), still = () => self.S === S && !self.dead && !S.war && S.phase === 'choose' && S.turn === i && (S.turn + '|' + S.players[i].hand.map(c => c.id).join(',')) === key;
        const snap = JSON.parse(JSON.stringify({ cfg: S.cfg, teams: S.teams, turn: S.turn, phase: S.phase, war: null, ground: S.ground, passes: S.passes, lone: S.lone, wasLone: S.wasLone, moves: S.moves, stats: S.stats, mem: S.mem, lastThrow: S.lastThrow, drawN: S.draw.length,
          players: S.players.map((q, j) => ({ name: q.name, team: q.team, pile: q.pile, hand: j === i ? q.hand : [], n: q.hand.length, f: q.f })) }));
        const me = this;
        mcAsk(snap, i, act => { if (!still()) return; try { if (act && act.type === 'eat') { const c = S.players[i].hand.find(x => x.id === act.id); if (c) { MCSTAT.used++; return ctx.declareEat(i, c, act.r) } } } catch (e) { console.error('legend', e) } aiOrig.call(me, i) });
      };
    }
    this.syncSeats(true);
    { const S = this.S, ar = this.ctx.LANG === 'ar'; S.log[0] = ar ? `توزّعت ${S.cfg.decks} جناجف. يبدأ ${S.players[0].name}.` : `Dealt ${S.cfg.decks} decks. ${S.players[0].name} goes first.`; }
    this.clock = setInterval(() => this.tick(), 200);
  }
  get S() { return this.ctx.__getS() }
  push(e) { this.fx.push(e); this.changed() }
  changed() { if (!this.upT && !this.dead) this.upT = setTimeout(() => this.flush(), 12) }
  // who sits where: people in the room play their seats, the computer plays the rest
  syncSeats(first) {
    const S = this.S; if (!S) return; const ms = this.room.members.filter(m => !m.watch);
    const taken = new Set(ms.map(m => m.name)), spare = ['فيصل', 'يوسف', 'خالد', 'مريم', 'سالم', 'ناصر', 'عبدالله', 'دانة'].filter(n => !taken.has(n));
    S.players.forEach((p, i) => {
      const m = ms.find(x => x.seat === i);
      if (m) { p.name = m.name; p.f = false; p.human = true; p.remote = false; this.had = this.had || {}; this.had[i] = true }
      else { if (taken.has(p.name) || (first && i === 0)) { p.name = spare.shift() || p.name; p.f = ['مريم', 'دانة'].includes(p.name) } const was = p.human; p.human = false; p.remote = false;
        if ((was || first) && S.turn === i && (S.phase === 'choose' || S.phase === 'throw')) this.ctx.later(() => { if (S.turn === i) S.phase === 'choose' ? this.ctx.aiChoose(i) : this.ctx.aiThrow(i) }, 600) }
    });
    this.changed();
  }
  member(seat) { return this.room.members.find(m => !m.watch && m.seat === seat) }
  // the clock: war windows and turn timers
  tick() {
    if (this.dead) return; try { this.watchOut() } catch (e) { console.error('watch', e) }
    const S = this.S; if (!S) return; const now = Date.now();
    if (S.war && S.war.deadline && now >= S.war.deadline + WAR_GRACE) { this.ctx.resolveWar(); return }   // (11 Dec) a cut pressed in time but still on its way is taken
    const key = S.moves + '|' + S.phase + '|' + S.turn;
    if (key !== this.turnKey) { this.turnKey = key; const p = S.players[S.turn];
      // (20 Dec, team review 8) a seat a person sat in and the computer now plays (he was put out, or left the cup): its turns are the computer's
      if (p && !p.human && this.had && this.had[S.turn] && (S.phase === 'choose' || S.phase === 'throw')) this.bot[S.turn] = (this.bot[S.turn] || 0) + 1;
      this.turnDeadline = (S.phase === 'choose' || S.phase === 'throw') && p && p.human ? now + TURN_MS : 0; this.changed() }
    if (this.turnDeadline) { const m = this.member(S.turn), gone = !!(m && (m.away || m.bg)), lim = gone ? Math.min(this.turnDeadline, this.turnKeyAt(now)) : this.turnDeadline + NET_GRACE;
      if (now >= lim) { this.turnDeadline = 0; const i = S.turn; S.sel = null;
        if (gone) { /* (18 Dec, owner) he left the game (a call, WhatsApp, the screen off, no connection): the legend plays for him and nothing is counted against him */ this.bot[i] = (this.bot[i] || 0) + 1 }
        else { this.ctx.log(this.ctx.LANG === 'ar' ? `${S.players[i].name} خلص وقته.` : `${S.players[i].name} ran out of time.`); this.ctx.say(i, this.ctx.LANG === 'ar' ? 'الوقت!' : 'Time!');
          // (18 Dec, owner) the table is open in front of him and he lets the clock run out: three chances with a warning each; once they are used, the next one puts him out
          if (m && this.strike(i, 'time')) return;
          // (20 Dec, owner: approved + «متأكد») the card he had picked (lifted) goes down instead of the computer's choice, when the rules let it
          if (this.selPlay(i)) return; }
        if (S.phase === 'choose') this.ctx.aiChoose(i); else if (S.phase === 'throw') this.ctx.aiThrow(i) } }
  }
  /** (20 Dec) time ran out with a card picked: it is played as a double tap plays it (eat the ground's match, else throw it); false = the computer plays */
  selPlay(i) {
    const S = this.S, sl = this.sel && this.sel[i]; this.sel = {}; if (!sl || !S || S.war || sl.key !== S.moves + '|' + S.phase + '|' + S.turn) return false; const id = sl.id;
    const p = S.players[i], c = p && p.hand.find(x => x.id === id); if (!c) return false;
    const E = Object.assign(Object.create(this.ctx), this.ctx.__ctx());
    if (S.phase === 'throw') { if (E.canThrow(i) && E.throwable(i, c)) { E.throwCard(i, c); return true } return false }
    if (S.phase !== 'choose' || c.r === 'JK') return false;
    if (S.ground.some(g => g.r === c.r)) { E.declareEat(i, c, c.r, null); return true }
    if (!E.mustNow(i) && E.canThrow(i) && E.throwable(i, c)) { E.throwCard(i, c); return true }
    return false }
  // (19 Dec, owner) turns he played himself and turns the computer played while he was away: he wins only if his own are more
  turns(i) { return { own: this.own[i] || 0, bot: this.bot[i] || 0 } }
  isAway(i) { const m = this.member(i); return !!(m && (m.away || m.bg)) }
  // (18 Dec, owner) one offence: a missed turn, or (once the chances are used) a move in the last 2 seconds. true = he was put out
  strike(i, why) {
    const S = this.S, m = this.member(i); if (!m || !S) return false; this.good[i] = 0;
    if ((this.idle[i] || 0) >= IDLE_KICK) { this.kick(i); return !(S.players[i] && S.players[i].human) }
    const n = (this.idle[i] = (this.idle[i] || 0) + 1); this.push({ t: 'idle', s: i, n, max: IDLE_KICK, left: IDLE_KICK - n, why }); return false
  }
  kick(i) {
    const S = this.S, m = this.member(i); this.idle[i] = 0; this.good[i] = 0; this.legend.add(i);
    this.ctx.log(this.ctx.LANG === 'ar' ? `${S.players[i].name} طلع: خلصت فرصه. كمبيوتر أسطوري مكانه.` : `${S.players[i].name} was removed for not playing. A legend computer takes the seat.`);
    if (m && this.hooks.idle) try { this.hooks.idle(m); if (S.players[i] && !S.players[i].human) S.players[i].name = this.ctx.LANG === 'ar' ? 'أسطوري 🤖' : 'Legend 🤖' } catch (e) { console.error('idle kick', e) }
  }
  turnKeyAt(now) { return this.turnDeadline - TURN_MS + AWAY_MS }
  // a person's move (checked against the rules)
  act(seat, a) {
    const S = this.S, E = Object.assign(Object.create(this.ctx), this.ctx.__ctx()); if (!S || S.phase === 'over') return; const p = S.players[seat]; if (!p || !p.human) return;
    const n = S.players.length, card = id => p.hand.find(c => c.id === id);
    /* (18 Dec, owner) playing no longer wipes the count. A move on his own turn: in the last 2 seconds, once his three chances are used, puts him out;
       two moves in a row made in time give him his three chances back */
    if (['eat', 'throw', 'pass'].includes(a.a) && S.turn === seat && this.turnDeadline) { const left = this.turnDeadline - Date.now();
      // (20 Dec, team review 7) a turn of his own counts only when the move was really made (the rules took it)
      const m0 = S.moves, ph0 = S.phase, played = () => { if (S.moves !== m0 || S.phase !== ph0 || S.turn !== seat) this.own[seat] = (this.own[seat] || 0) + 1 };
      if (left < LATE_MS - NET_GRACE) { if ((this.idle[seat] || 0) >= IDLE_KICK) { const r = this.act0(seat, a); played(); this.kick(seat); return r } this.good[seat] = 0 }
      else if ((this.idle[seat] || 0) > 0) {
        // (23 Dec, owner «موافق ومتأكد», batch 17) only a move the rules really took counts as one of the «two moves in time»: a card that is refused no longer gives the chances back
        const r = this.act0(seat, a); played();
        if ((S.moves !== m0 || S.phase !== ph0 || S.turn !== seat) && (this.good[seat] = (this.good[seat] || 0) + 1) >= 2) { this.idle[seat] = 0; this.good[seat] = 0; this.push({ t: 'idle', s: seat, n: 0, max: IDLE_KICK, left: IDLE_KICK, back: 1 }) }
        return r }
      const r = this.act0(seat, a); played(); return r }
    return this.act0(seat, a) }
  act0(seat, a) {
    const S = this.S, E = Object.assign(Object.create(this.ctx), this.ctx.__ctx()); if (!S || S.phase === 'over') return; const p = S.players[seat]; if (!p || !p.human) return;
    const n = S.players.length, card = id => p.hand.find(c => c.id === id);
    switch (a.a) {
      case 'eat': { if (S.turn !== seat || S.phase !== 'choose') return; const c = card(a.card); if (!c) return; const r = String(a.r); if (!(c.r === r || c.r === 'JK')) return; if (!E.options(seat).some(o => o.r === r)) return;
        const incl = a.incl == null ? null : (a.incl + seat) % n; E.declareEat(seat, c, r, incl); break }
      case 'throw': { if (S.turn !== seat) return; const c = card(a.card); if (!c || !E.canThrow(seat) || !E.throwable(seat, c)) return; if (S.phase === 'choose' && E.mustNow(seat)) return; if (S.phase !== 'choose' && S.phase !== 'throw') return; E.throwCard(seat, c); break }
      case 'sel': if (S.turn === seat && !S.war && (S.phase === 'choose' || S.phase === 'throw')) this.sel[seat] = a.card == null || !card(+a.card) ? null : { id: +a.card, key: S.moves + '|' + S.phase + '|' + S.turn }; break;   /* kept with the turn it was lifted in (an 'up' can reach him before the clock has seen the new turn) */   // (20 Dec) the card he lifted, kept for a timeout
      case 'pass': if (S.turn === seat && S.phase === 'choose' && !E.mustNow(seat) && !E.canThrow(seat)) { S.lone ? E.passTurn(seat) : E.endTurn(seat) } break;
      case 'cut': { const c = card(a.card); if (c && S.war && E.canIntercept(seat).includes(c)) E.intercept(seat, c, false); break } // fire only comes from the paid 'slam' act, never from a cut
      case 'gift': { const to = ((+a.to || 0) + seat) % n; if (to !== seat && /^[a-z0-9]{1,16}$/.test(String(a.id))) { this.push({ t: 'gift', f: seat, to, id: String(a.id) }); const st = this.statOf(seat); if (st) st.gifts = Math.min(60, (st.gifts || 0) + 1) } break }
      case 'chat': this.push({ t: 'chat', s: seat, text: CLEAN.mask(String(a.text || '').slice(0, 60)) }); break;
      case 'say': this.push({ t: 'say', s: seat, text: CLEAN.mask(String(a.text || '').slice(0, 40)) }); break;
      case 'slam': { const st = this.statOf(seat); if (st) st.fire = (st.fire || 0) + 1 } this.push({ t: 'slam', s: seat }); this.push({ t: 'say', s: seat, text: this.ctx.LANG === 'ar' ? 'صفقة!' : 'SLAM!' }); break;
    }
  }
  // automatic replies chosen by each player (fend off an attack, a partner rescue, a partner cutting over, winning a war)
  // players who just lost more than 50 points from their own pile to the other side
  bigLoss(w) { const S = this.S, E = this.ctx.__ctx(); if (!w || !w.fromPiles) return []; const W = w.leader;
    return w.fromPiles.filter(x => x.j !== W && S.players[x.j] && S.players[W] && S.players[x.j].team !== S.players[W].team && E.sum(x.cards || []) > 50).map(x => x.j) }
  autoEvents(kind, j, pl, vic) {
    const S = this.S, mates = (a, b) => a !== b && S.players[a] && S.players[b] && S.players[a].team === S.players[b].team;
    const ev = (s, e) => this.push({ t: 'auto', s, ev: e, n: (Math.random() * 6) | 0 });
    if (kind === 'win') return ev(j, 'win');
    if (vic.includes(j)) ev(j, 'def'); vic.forEach(v => { if (mates(v, j)) ev(v, 'save') }); if (pl != null && mates(pl, j)) ev(pl, 'took');
  }
  viewFor(k, watcher) {
    const S = this.S, n = S.players.length, r = i => (i - k + n) % n, me = S.players[k], myTeam = me.team, solo = S.cfg.mode === 'solo' || S.cfg.mode === '1v1';
    const tm = t => solo ? (t - k + n) % n : (t - myTeam + 2) % 2; const players = [];
    S.players.forEach((p, i) => { players[r(i)] = { name: p.name, f: p.f, team: tm(p.team), human: i === k && !watcher, pile: p.pile, hand: i === k && !watcher ? p.hand : p.hand.map(() => ({ id: -1, r: '?', s: '' })) } });
    const teams = solo ? S.teams.map((t, i) => S.teams[(i + k) % n]) : S.teams;
    const now = Date.now(), w = S.war && { ...S.war, orig: r(S.war.orig), leader: r(S.war.leader), victims: S.war.victims.map(r), fromPiles: S.war.fromPiles.map(x => ({ j: r(x.j), cards: x.cards })), left: Math.max(0, S.war.deadline - now), deadline: 0 };
    const stats = S.stats ? S.players.map((_, j) => S.stats[(j + k) % n]) : undefined;
    return { cfg: S.cfg, players, teams, drawN: S.draw.length, ground: S.ground, turn: r(S.turn), phase: S.phase, war: w, log: S.log, passes: S.passes, lone: S.lone, wasLone: S.wasLone, chain: S.chain, moves: S.moves, decor: {}, stats, turnLeft: this.turnDeadline ? Math.max(0, this.turnDeadline - now) : 0 };
  }
  rotFx(e, k) { const n = this.S.players.length, r = i => (i - k + n) % n, o = { ...e }; ['s', 'f', 'to'].forEach(f => { if (typeof o[f] === 'number') o[f] = r(o[f]) }); return o }
  // round 198: every player's cards through the game, sent to each player only when the game is over, so his replay shows all hands face up
  recHands() { const S = this.S; if (!S || !S.players) return; const cs = c => c ? (c.r === 'JK' ? 'JK' : c.r + c.s) : '', h = S.players.map(p => (p.hand || []).map(cs)), j = JSON.stringify(h);
    if (j === this.lastHands) return; this.lastHands = j; (this.hands = this.hands || []).push({ k: [S.moves || 0, (S.draw || []).length, (S.ground || []).length].join('|'), h }); if (this.hands.length > 4000) this.hands.shift() }
  sendHands() { try { const n = this.S.players.length, all = this.hands || []; for (const m of this.room.members) { if (m.away) continue; if (m.watch || m.seat >= n) { const sid = m.sid; const t = setTimeout(() => { this.timers.delete(t); this.hooks.send(sid, 'hands', { f: all.map(x => ({ k: x.k, h: x.h })) }) }, WATCH_DELAY); this.timers.add(t); continue } const k = m.seat;
      this.hooks.send(m.sid, 'hands', { f: all.map(x => ({ k: x.k, h: x.h.map((_, i) => x.h[(i + k) % n]) })) }) } } catch (e) { console.error('hands', e) } }
  flush(onlySid) {
    if (this.upT) { clearTimeout(this.upT); this.upT = null } const S = this.S; if (!S || this.dead) return; this.recHands();
    const fx = onlySid ? [] : this.fx.splice(0);
    for (const m of this.room.members) { if (onlySid && m.sid !== onlySid) continue; if (m.away) continue;
      const watcher = !!m.watch || m.seat >= S.players.length, k = watcher ? 0 : m.seat;
      if (watcher) { if (onlySid && this.wLast) this.hooks.send(m.sid, 'up', { v: this.wLast.v, fx: [] }); continue } // a watcher joining gets the last frame that is already 30 s old (none yet: the first one comes when the game is 30 s old)
      this.hooks.send(m.sid, 'up', { v: this.viewFor(k, watcher), fx: fx.map(e => this.rotFx(e, k)) }) }
    if (!onlySid) { (this.wq = this.wq || []).push({ at: Date.now(), v: JSON.parse(JSON.stringify(this.viewFor(0, true))), fx: fx.map(e => this.rotFx(e, 0)) }); if (this.wq.length > 3000) this.wq.shift() }
  }
  // watchers get each frame 30 seconds after the players did
  watchOut() { const q = this.wq; if (!q || !q.length) return; const now = Date.now(), ready = []; while (q.length && now - q[0].at >= WATCH_DELAY) ready.push(q.shift()); if (!ready.length) return;
    const S = this.S, n = S && S.players ? S.players.length : 99; this.wLast = ready[ready.length - 1];
    for (const m of this.room.members) { if (m.away || !(m.watch || m.seat >= n)) continue; for (const f of ready) this.hooks.send(m.sid, 'up', { v: f.v, fx: f.fx }) } }
  statOf(i) { const S = this.S; if (!S || !S.players || !S.players[i]) return null; S.stats = S.stats || S.players.map(() => ({ wars: 0, best: 0 })); return S.stats[i] || (S.stats[i] = { wars: 0, best: 0 }) }
  results() { const S = this.S, E = this.ctx.__ctx(); const rows = S.teams.map((t, k) => ({ k, s: E.teamScore(k) })).sort((a, b) => b.s - a.s); const tie = rows[1] && rows[0].s === rows[1].s;
    return S.players.map((p, i) => ({ seat: i, my: (rows.find(r => r.k === p.team) || {}).s || 0, op: Math.max(...rows.filter(r => r.k !== p.team).map(r => r.s)), won: !tie && rows[0].k === p.team, wars: (S.stats && S.stats[i] && S.stats[i].wars) || 0, best: (S.stats && S.stats[i] && S.stats[i].best) || 0, tauf: (S.stats && S.stats[i] && S.stats[i].tauf) || 0, team: p.team, ...(() => { const t = (S.stats && S.stats[i]) || {}, won = !tie && rows[0].k === p.team; return { fire: t.fire || 0, bigwar: t.bigwar || 0, jk: t.jk || 0, pile: t.pile || 0, dig: t.dig || 0, gifts: t.gifts || 0, lastw: t.lastw || 0, tw: t.tw || 0, faz: t.faz || 0, ttw: t.ttw || 0, fazb: t.fazb || 0, jtw: t.jtw || 0, jkg: t.jkg ? 1 : 0, jkn: t.jkn || 0, king: t.king || 0, comeback: won && (t.low || 0) <= -300 ? 1 : 0 } })() })) }
  stop() { this.dead = true; clearInterval(this.clock); for (const h of this.timers) clearTimeout(h); this.timers.clear(); if (this.upT) clearTimeout(this.upT); try { this.ctx.__setGen() } catch (e) {} }
}
module.exports = { Game, MCSTAT };
