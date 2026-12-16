const E = require('../../apps/babanuki/engine.js');
let games = 0, maxTurns = 0;
const atSeen = new Set();
for (let n = 2; n <= 8; n++) for (let t = 0; t < 3000; t++) {
  let s = E.newGame(n, undefined, t % n);
  const total = () => s.hands.reduce((a, h) => a + h.length, 0);
  let turns = 0;
  while (!s.over) {
    if (Math.random() < 0.2) { const m = E.mix(s, Math.floor(Math.random() * n)); if (m) s = m; }
    const p = E.cpuPick(s); if (!p) throw new Error('no pick');
    const ns = E.draw(s, s.turn, p.pos, p.mix); if (!ns) throw new Error('draw fail');
    if (ns.done[ns.turn] && !ns.over) throw new Error('turn on done');
    const L = ns.last;
    if (!L.pair && !L.done.includes(L.by)) {
      if (ns.hands[L.by][L.at] !== L.card) throw new Error('at mismatch');
      if (L.at < ns.hands[L.by].length - 1) atSeen.add('notEnd');
      else atSeen.add('end');
    }
    s = ns; turns++;
    if (turns > 2000) throw new Error('loop');
  }
  if (s.places.length !== n) throw new Error('places ' + s.places);
  if (!s.hands[s.loser].includes('X') || s.hands[s.loser].length !== 1) throw new Error('loser hand ' + s.hands[s.loser]);
  if (total() !== 1) throw new Error('total');
  // stale mix rejected
  games++; maxTurns = Math.max(maxTurns, turns);
}
let s = E.newGame(3); const p = E.cpuPick(s); const tgt = E.targetOf(s);
const m = E.mix(s, tgt); console.log('stale rejected:', E.draw(m, m.turn, p.pos, p.mix) === null, 'wrong turn rejected:', E.draw(s, (s.turn+1)%3, 0, 0) === null);
const sm = E.draw(m, m.turn, p.pos, null) !== null;
console.log('mix null accepted:', sm, 'random insert (end and not end seen):', atSeen.has('end') && atSeen.has('notEnd'));
if (!sm || !(atSeen.has('end') && atSeen.has('notEnd'))) throw new Error('check');
console.log('ok', games, 'maxTurns', maxTurns);
