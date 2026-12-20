// (20 Dec, team review 7 + 8) a turn of his own counts only when the move happened; a seat a person left counts the computer's turns
'use strict';
const { Game } = require('../game');
let bad = 0; const ok = (c, m) => { console.log((c ? 'ok - ' : 'FAIL - ') + m); if (!c) bad++ };
const wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const room = { code: 'T', members: [{ sid: 'a', name: 'حسين', seat: 0 }, { sid: 'b', name: 'سالم', seat: 1 }] };
  const g = new Game(room, { mode: '2v2', decks: 1, timer: 3, level: 'easy', hints: false, lang: 'ar' }, { send() {}, idle() {}, war() {}, over() {} });
  if (g.start) g.start(); const S = () => g.S;
  for (let i = 0; i < 80 && !(S() && S().turn === 0 && (S().phase === 'choose' || S().phase === 'throw')); i++) { g.tick(); await wait(100) }
  ok(S() && S().turn === 0, 'my turn came');
  g.tick(); const own0 = g.turns(0).own;
  g.act(0, { a: 'throw', card: -12345 }); // a card he does not have: refused by the rules
  ok(g.turns(0).own === own0, 'a refused move is not counted as his own turn');
  const c = S().players[0].hand.find(x => x.r !== 'JK' && !S().ground.some(y => y.r === x.r));
  const can = c && S().phase === 'choose' && !S().war;
  if (can) { g.act(0, { a: 'throw', card: c.id }); ok(g.turns(0).own === own0 + 1 || S().players[0].hand.some(x => x.id === c.id), 'a move the rules took counts once') }
  // seat 1 leaves: the computer plays it, and its turns are the computer's
  room.members = []; g.syncSeats(false);   // both leave: the computer plays on (no waiting for a person's clock)
  const b0 = g.turns(1).bot;
  for (let i = 0; i < 600 && g.turns(1).bot === b0; i++) { g.tick(); await wait(50); if (process.env.DBG && i % 40 === 0) console.log(i, S().turn, S().phase, !!S().war, JSON.stringify(g.bot), JSON.stringify(g.had)) }
  ok(g.turns(1).bot > b0, 'the seat he left: the computer turns are counted (' + b0 + ' → ' + g.turns(1).bot + ')');
  g.stop && g.stop(); console.log(bad ? 'SOME FAILED' : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1) });
