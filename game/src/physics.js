// Stone physics: ice friction, handle curl, sweeping and granite collisions.
//
// A stone is { x, y, vx, vy, team, id, moving, removed, curl } where curl is
// -1 (in-turn, bends left as it slows), +1 (out-turn) or 0 for a stone that
// has been knocked off its handle. Curl is modelled the way players feel it:
// almost no sideways pull at delivery speed, growing as the stone slows, so
// the last metres are where the line bends — and where sweeping matters.

import { SHEET, STONE_RADIUS, PHYSICS, WEIGHT } from './config.js';

let nextId = 1;

export function makeStone(team, x = SHEET.hackX, y = 0) {
  return {
    id: nextId++,
    team,
    x, y,
    vx: 0, vy: 0,
    curl: 0,
    spin: 0,
    moving: false,
    removed: false,
    delivered: false,
    trail: [],
  };
}

export function cloneStones(stones) {
  return stones.map((s) => ({ ...s, trail: [] }));
}

export function speedOf(stone) {
  return Math.hypot(stone.vx, stone.vy);
}

// Launch speed whose untouched stone stops `stopX` metres from the hack.
export function speedForStop(stopX) {
  return Math.sqrt(2 * PHYSICS.friction * Math.max(1, stopX - SHEET.hackX));
}

// A shot is { aimY, stopX, curl }: aimY is where the delivery line crosses
// the tee line before curl, stopX is the weight, curl is -1 or +1.
export function launch(stone, shot) {
  const speed = speedForStop(shot.stopX);
  const dx = SHEET.teeX - SHEET.hackX;
  const angle = Math.atan2(shot.aimY - stone.y, dx);
  stone.vx = Math.cos(angle) * speed;
  stone.vy = Math.sin(angle) * speed;
  stone.curl = shot.curl;
  stone.spin = shot.curl * 2.4;
  stone.moving = true;
  stone.delivered = true;
  stone.trail = [{ x: stone.x, y: stone.y }];
  return stone;
}

// Advance every stone by dt seconds. `sweeping` is true while the player's
// broom is down on the delivered stone. Returns collision events for sound
// and commentary: [{ a, b, impact }].
export function stepStones(stones, dt, sweeping, deliveredId) {
  const events = [];
  const live = stones.filter((s) => !s.removed);
  for (const stone of live) {
    const speed = speedOf(stone);
    if (speed <= 0) { stone.moving = false; continue; }
    const swept = sweeping && stone.id === deliveredId;
    const friction = swept ? PHYSICS.sweepFriction : PHYSICS.friction;
    // Curl grows as the stone slows: full pull under 2 m/s, a whisper at pace.
    const curlScale = Math.min(1, 2.2 / Math.max(speed, 0.001));
    const curl = stone.curl * PHYSICS.curlAccel * curlScale *
      (swept ? PHYSICS.sweepCurlFactor : 1);
    // Sideways is perpendicular to travel, signed by the handle.
    const px = -stone.vy / speed;
    const py = stone.vx / speed;
    stone.vx += px * curl * dt;
    stone.vy += py * curl * dt;
    const newSpeed = Math.max(0, speed - friction * dt);
    if (newSpeed <= PHYSICS.stopSpeed && speed < 0.35) {
      stone.vx = 0; stone.vy = 0; stone.moving = false;
    } else {
      const scale = newSpeed / speed;
      stone.vx *= scale; stone.vy *= scale;
      stone.moving = true;
    }
    stone.x += stone.vx * dt;
    stone.y += stone.vy * dt;
    stone.spin *= Math.max(0, 1 - 0.25 * dt);
    if (stone.moving && stone.trail) {
      const last = stone.trail[stone.trail.length - 1];
      if (!last || Math.hypot(stone.x - last.x, stone.y - last.y) > 0.35) {
        stone.trail.push({ x: stone.x, y: stone.y });
        if (stone.trail.length > 140) stone.trail.shift();
      }
    }
  }
  // Granite on granite: equal masses, exchange the normal component.
  for (let i = 0; i < live.length; i++) {
    for (let j = i + 1; j < live.length; j++) {
      const a = live[i];
      const b = live[j];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      const minDist = STONE_RADIUS * 2;
      if (dist === 0 || dist >= minDist) continue;
      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = (minDist - dist) / 2;
      a.x -= nx * overlap; a.y -= ny * overlap;
      b.x += nx * overlap; b.y += ny * overlap;
      const relNormal = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (relNormal < 0) {
        const impulse = -(1 + PHYSICS.restitution) / 2 * relNormal;
        a.vx -= impulse * nx; a.vy -= impulse * ny;
        b.vx += impulse * nx; b.vy += impulse * ny;
        // A struck stone loses its handle; the shooter keeps a little of its.
        b.curl = 0;
        a.curl *= 0.4;
        a.moving = speedOf(a) > PHYSICS.stopSpeed;
        b.moving = speedOf(b) > PHYSICS.stopSpeed;
        events.push({ a: a.id, b: b.id, impact: -relNormal, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      }
    }
  }
  return events;
}

export function anyMoving(stones) {
  return stones.some((s) => !s.removed && speedOf(s) > PHYSICS.stopSpeed);
}

// Rules cleanup once everything rests: hog line, side boards, back boards.
// The delivered stone that never crossed the hog line is removed unless it
// touched another stone (then it stays, as in the real game).
export function settleStones(stones, deliveredId, touched) {
  const removed = [];
  for (const stone of stones) {
    if (stone.removed || !stone.delivered) continue;
    let why = null;
    if (Math.abs(stone.y) > SHEET.halfWidth + STONE_RADIUS) why = 'out the side';
    else if (stone.x - STONE_RADIUS > SHEET.backX) why = 'through the house';
    else if (stone.id === deliveredId && !touched && stone.x < SHEET.hogX) why = 'short of the hog line';
    if (why) {
      stone.removed = true;
      stone.moving = false;
      stone.vx = 0; stone.vy = 0;
      removed.push({ stone, why });
    }
  }
  return removed;
}

export function distanceToTee(stone) {
  return Math.hypot(stone.x - SHEET.teeX, stone.y);
}

export function inHouse(stone) {
  return !stone.removed && distanceToTee(stone) <= SHEET.houseRadius + STONE_RADIUS;
}

// Curling scoring: only the team closest to the button scores, one point for
// each of its stones nearer than the opposition's best.
export function scoreEnd(stones) {
  const counting = stones
    .filter(inHouse)
    .map((s) => ({ stone: s, dist: distanceToTee(s) }))
    .sort((a, b) => a.dist - b.dist);
  if (counting.length === 0) return { team: -1, points: 0, counting: [] };
  const winner = counting[0].stone.team;
  let points = 0;
  for (const entry of counting) {
    if (entry.stone.team !== winner) break;
    points++;
  }
  return { team: winner, points, counting: counting.slice(0, points) };
}

// Simulate a shot on a clone, for the aim preview and the AI's search.
// Returns the resting stones and whether the delivered stone made contact.
export function simulateShot(stones, team, shot, sweepPlan = null) {
  const sim = cloneStones(stones.filter((s) => !s.removed));
  const stone = makeStone(team);
  sim.push(stone);
  launch(stone, shot);
  const path = [{ x: stone.x, y: stone.y }];
  let touched = false;
  let t = 0;
  const dt = 1 / 120;
  while (anyMoving(sim) && t < 30) {
    const sweeping = sweepPlan ? sweepPlan(t, stone) : false;
    const events = stepStones(sim, dt, sweeping, stone.id);
    if (events.some((e) => e.a === stone.id || e.b === stone.id)) touched = true;
    t += dt;
    if (path.length === 0 || Math.hypot(stone.x - path[path.length - 1].x, stone.y - path[path.length - 1].y) > 0.4) {
      path.push({ x: stone.x, y: stone.y });
    }
    if (stone.x > SHEET.backX + 3 || Math.abs(stone.y) > SHEET.halfWidth + 2) break;
  }
  settleStones(sim, stone.id, touched);
  return { stones: sim, delivered: stone, touched, path, time: t };
}

export function weightLabel(stopX) {
  if (stopX < SHEET.hogX + 1.5) return 'soft guard';
  if (stopX < SHEET.teeX - SHEET.houseRadius - 1) return 'guard weight';
  if (stopX < SHEET.teeX - 0.6) return 'draw to the front';
  if (stopX <= SHEET.teeX + 0.6) return 'draw to the button';
  if (stopX < SHEET.teeX + SHEET.houseRadius) return 'draw to the back';
  if (stopX < SHEET.backX + 1.5) return 'hit weight';
  if (stopX < WEIGHT.maxStop - 2) return 'take-out weight';
  return 'peel weight';
}
