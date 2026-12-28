// Skip Vessa, the Glacier AI. She does not play canned shots: she searches.
//
// For every candidate line, weight and handle she simulates the whole shot on
// a clone of the sheet (physics.js) and grades the resting position the way a
// skip reads an end: points counting now, stones buried behind guards, the
// hammer still to come, and the risk of leaving the house wide open. The best
// few candidates are then blurred by her difficulty's execution error, so a
// club-night Vessa misses like a person and a championship Vessa rarely does.

import { SHEET, DIFFICULTIES } from './config.js';
import { simulateShot, scoreEnd, distanceToTee, inHouse } from './physics.js';

// How good is this resting sheet for `team`, with `stonesLeft` deliveries
// still to come in the end (both teams) and `hammerTeam` holding last stone?
export function evaluatePosition(stones, team, stonesLeft, hammerTeam) {
  const score = scoreEnd(stones);
  let value = 0;
  if (score.team === team) value += score.points * 10;
  else if (score.team !== -1) value -= score.points * 10;

  for (const stone of stones) {
    if (stone.removed) continue;
    const mine = stone.team === team;
    const sign = mine ? 1 : -1;
    const dist = distanceToTee(stone);
    if (inHouse(stone)) {
      // Shot stone is king; buried stones are worth more than exposed ones.
      value += sign * (4.5 - dist * 1.6);
      if (isBuried(stones, stone)) value += sign * 1.6;
    } else if (stone.x > SHEET.hogX && stone.x < SHEET.teeX - SHEET.houseRadius) {
      // A guard only matters if it actually covers something, or the centre.
      const covers = stones.some((other) =>
        other !== stone && !other.removed && other.team === stone.team &&
        inHouse(other) && Math.abs(other.y - stone.y) < 0.55 && other.x > stone.x);
      const centreGuard = Math.abs(stone.y) < 0.5;
      if (covers) value += sign * 2.2;
      else if (centreGuard) value += sign * 0.9;
      else value += sign * 0.25;
    }
  }
  // Last-stone advantage is real: price the hammer into late-end positions.
  if (stonesLeft <= 4) value += (hammerTeam === team ? 1 : -1) * (5 - stonesLeft) * 0.55;
  return value;
}

// A stone is buried when an opponent cannot hit it without first moving a
// friendly stone that sits on the line to it.
export function isBuried(stones, stone) {
  return stones.some((guard) =>
    guard !== stone && !guard.removed && guard.team === stone.team &&
    guard.x < stone.x - 0.3 && guard.x > SHEET.hogX &&
    Math.abs(guard.y - stone.y) < 0.6);
}

function candidateShots(stones, team, rng) {
  const shots = [];
  const opponent = 1 - team;
  const targets = [];
  // Draws: button, front four, back four, and either side of the house.
  for (const y of [0, -0.7, 0.7, -1.2, 1.2]) {
    for (const stopX of [SHEET.teeX - 0.9, SHEET.teeX, SHEET.teeX + 0.9]) {
      targets.push({ aimY: y, stopX, kind: 'draw' });
    }
  }
  // Guards: centre and corner, two depths.
  for (const y of [0, -0.9, 0.9]) {
    for (const stopX of [SHEET.teeX - SHEET.houseRadius - 2.4, SHEET.teeX - SHEET.houseRadius - 0.8]) {
      targets.push({ aimY: y, stopX, kind: 'guard' });
    }
  }
  // Hits on every opposing stone that matters, at three weights, plus the
  // run-back through a guard when one sits on the line.
  for (const stone of stones) {
    if (stone.removed || stone.team !== opponent || stone.x < SHEET.hogX) continue;
    for (const stopX of [SHEET.teeX + 2.5, SHEET.backX + 2, SHEET.backX + 5]) {
      targets.push({ aimY: stone.y, stopX, kind: 'take-out', target: stone });
    }
    targets.push({ aimY: stone.y, stopX: SHEET.teeX + 0.4, kind: 'hit and roll', target: stone });
  }
  // Freeze onto your own shot stone, and tap-backs of your own front stone.
  for (const stone of stones) {
    if (stone.removed || stone.team !== team || !inHouse(stone)) continue;
    targets.push({ aimY: stone.y, stopX: stone.x - 0.1, kind: 'freeze', target: stone });
  }
  for (const target of targets) {
    for (const curl of [-1, 1]) {
      // Aim off by roughly the curl the stone will take, then let the
      // simulation judge the truth of it.
      shots.push({
        aimY: target.aimY - curl * 0.55,
        stopX: target.stopX,
        curl,
        kind: target.kind,
      });
    }
  }
  // A little exploration so she is not a metronome.
  for (let i = 0; i < 24; i++) {
    shots.push({
      aimY: (rng() - 0.5) * 3.4,
      stopX: SHEET.hogX + 4 + rng() * 18,
      curl: rng() < 0.5 ? -1 : 1,
      kind: 'draw',
    });
  }
  return shots;
}

// Choose Vessa's shot. `context` carries the end state the evaluation needs.
export function chooseAiShot(stones, team, context, rng) {
  const difficulty = DIFFICULTIES[context.difficulty] || DIFFICULTIES.league;
  const candidates = candidateShots(stones, team, rng);
  const scored = [];
  for (const shot of candidates.slice(0, difficulty.aiCandidates + 80)) {
    const result = simulateShot(stones, team, shot);
    let value = evaluatePosition(result.stones, team, context.stonesLeft - 1, context.hammerTeam);
    if (result.delivered.removed) value -= 3.5;
    // Prefer the shot she called: a take-out that misses everything is a
    // wasted stone even when the sheet happens to look fine.
    if ((shot.kind === 'take-out' || shot.kind === 'hit and roll') && !result.touched) value -= 2;
    scored.push({ shot, value });
  }
  scored.sort((a, b) => b.value - a.value);
  const best = scored[0];
  // Execution error: line and weight both wander, more at club level.
  const err = difficulty.aiError;
  const played = {
    aimY: best.shot.aimY + (rng() + rng() - 1) * err * 0.55,
    stopX: best.shot.stopX + (rng() + rng() - 1) * err * 2.6,
    curl: best.shot.curl,
    kind: best.shot.kind,
  };
  return { shot: played, called: best.shot.kind, value: best.value };
}

// One line of skip's commentary for a shot that just came to rest.
export function describeShot(before, after, team, delivered, touched) {
  const scoreBefore = scoreEnd(before);
  const scoreAfter = scoreEnd(after);
  if (delivered.removed) return 'That one is gone — no stone, no mercy from the boards.';
  if (scoreAfter.team === team && scoreAfter.points >= 3) {
    return `${scoreAfter.points} counting! The house is wearing ${team === 0 ? 'amber' : 'glacier'} colours.`;
  }
  if (scoreAfter.team === team && scoreBefore.team !== team) return 'Shot stone changes hands.';
  if (touched && scoreAfter.team === team) return 'Clean hit, and the shooter stays for shot.';
  if (touched) return 'Granite on granite — the house has been rearranged.';
  if (inHouse(delivered) && distanceToTee(delivered) < 0.35) return 'Buried on the button. Beautiful weight.';
  if (inHouse(delivered)) return 'In the rings and counting for now.';
  if (delivered.x > SHEET.hogX && delivered.x < SHEET.teeX - SHEET.houseRadius) {
    return Math.abs(delivered.y) < 0.5 ? 'Centre guard up. The house has a door now.' : 'Corner guard posted.';
  }
  return 'That stone will not trouble the scorer.';
}
