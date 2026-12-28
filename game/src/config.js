// Hammer House — shared constants for the sheet, the stones and the match.
//
// The sheet is modelled in metres along its length (x, hack to back boards)
// and across its width (y, centre line at 0). The length is gently compressed
// compared with a real 45 m sheet so the whole playing surface — hack, hog
// line, house and back boards — fits one top-down screen, the way a broadcast
// graphic draws it. Every rule that matters (hog line, house, scoring) keeps
// its real proportions relative to the tee.

export const SHEET = {
  hackX: 0,          // where every stone is delivered from
  hogX: 9.5,         // a stone that stops short of here is removed
  teeX: 30,          // centre of the house
  backX: 34.6,       // back boards: a stone fully past here is removed
  halfWidth: 2.6,    // side boards
  houseRadius: 1.83, // the 12-foot ring
  rings: [1.83, 1.22, 0.61, 0.15], // 12ft, 8ft, 4ft, button
};

export const STONE_RADIUS = 0.19;
export const STONES_PER_END = 8;

export const PHYSICS = {
  friction: 0.92,        // m/s^2 of ice drag on an unswept stone
  sweepFriction: 0.72,   // sweeping polishes the ice: a few extra metres
  curlAccel: 0.115,      // sideways pull of the turning handle, m/s^2
  sweepCurlFactor: 0.45, // sweeping also straightens the line
  restitution: 0.94,     // granite on granite is nearly elastic
  stopSpeed: 0.045,      // below this a stone is at rest
  timeScale: 1.35,       // a draw takes ~7 s of screen time, not 11
};

// Weight is sold to the player as "where would this stop, untouched", in
// metres past the hack. The tee is the natural zero for a draw.
export const WEIGHT = {
  minStop: 12,   // a soft guard, just over the hog line
  maxStop: 40,   // a full take-out that runs through the house
  drawStop: SHEET.teeX,
};

export const TEAMS = [
  {
    id: 'amber',
    name: 'AMBER',
    skip: 'You',
    stone: '#f2a541',
    stoneDark: '#b96f14',
    handle: '#7a3d05',
    ink: '#ffd9a0',
  },
  {
    id: 'glacier',
    name: 'GLACIER',
    skip: 'Skip Vessa',
    stone: '#37b6c9',
    stoneDark: '#166b7d',
    handle: '#08333d',
    ink: '#bdeef7',
  },
];

export const DIFFICULTIES = {
  club: { label: 'Club night', aiError: 0.55, aiCandidates: 90 },
  league: { label: 'League', aiError: 0.3, aiCandidates: 160 },
  championship: { label: 'Championship', aiError: 0.14, aiCandidates: 260 },
};

export const VIEW = { width: 1280, height: 800 };

export function clamp(value, lo, hi) {
  return value < lo ? lo : value > hi ? hi : value;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

// Deterministic little RNG so screenshot poses and tests are reproducible.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
