// Hammer House — match flow, input and the game loop.
//
// Phases: menu -> aim (player) / aiAim (Vessa thinking) -> sliding ->
// aim/aiAim ... -> endSummary -> aim ... -> matchEnd. The player always
// skips Amber; Glacier is Skip Vessa's search-driven AI (ai.js). Hammer
// starts with Glacier (so the player throws first and learns the ice),
// passes to the team that did not score, and stays put on a blank end.

import { SHEET, TEAMS, VIEW, STONES_PER_END, PHYSICS, WEIGHT, clamp, mulberry32 } from './config.js';
import {
  makeStone, launch, stepStones, anyMoving, settleStones,
  scoreEnd, simulateShot, speedOf, weightLabel,
} from './physics.js';
import { chooseAiShot, describeShot } from './ai.js';
import { drawScene, screenYToWorldY, LAYOUT } from './render.js';
import { RinkAudio } from './audio.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = new RinkAudio();
const params = new URLSearchParams(location.search);
const rng = mulberry32(Number(params.get('seed') || 20261228));

const state = {
  phase: 'menu',
  stones: [],
  scores: [],
  totals: [0, 0],
  endIndex: 0,
  endsTotal: 6,
  hammerTeam: 1,
  nextHammer: 1,
  turnTeam: 0,
  stonesThrown: [0, 0],
  aim: { aimY: 0.55, stopX: SHEET.teeX, curl: -1 },
  previewPath: [],
  previewDirty: true,
  deliveredId: null,
  deliveredTouched: false,
  sweeping: false,
  sweepHeld: false,
  impacts: [],
  message: 'Welcome to the Hammer House.',
  subMessage: 'Six ends, eight stones each. You skip Amber; Vessa has the hammer first.',
  difficulty: 'league',
  aimAssist: true,
  fastIce: false,
  showHelp: false,
  lastEndResult: { team: -1, points: 0 },
  aiTimer: 0,
  aiCalled: '',
  beforeShot: [],
  shotClock: 0,
};

function announce(message, sub = '') {
  state.message = message;
  if (sub) state.subMessage = sub;
  statusEl.textContent = `${message} ${sub}`;
}

function startMatch() {
  state.scores = [];
  state.totals = [0, 0];
  state.endIndex = 0;
  state.hammerTeam = 1;
  startEnd();
}

function startEnd() {
  state.stones = [];
  state.stonesThrown = [0, 0];
  state.deliveredId = null;
  state.sweeping = false;
  state.impacts = [];
  // Non-hammer throws first; hammer has the last stone.
  state.turnTeam = 1 - state.hammerTeam;
  state.aim = { aimY: 0.55, stopX: SHEET.teeX, curl: -1 };
  state.previewDirty = true;
  announce(
    `End ${state.endIndex + 1}. ${TEAMS[state.hammerTeam].name} has the hammer 🔨`,
    state.turnTeam === 0
      ? 'You throw first. A centre guard or a draw behind cover sets the table.'
      : 'Vessa throws first. Watch where she puts the opening guard.',
  );
  beginTurn();
}

function beginTurn() {
  state.deliveredId = null;
  state.sweeping = false;
  if (state.turnTeam === 0) {
    state.phase = 'aim';
    state.previewDirty = true;
  } else {
    state.phase = 'aiAim';
    state.aiTimer = 0.9;
  }
}

function deliver(shot, calledKind = '') {
  const stone = makeStone(state.turnTeam);
  stone.handleAngle = shot.curl * 0.5;
  state.beforeShot = state.stones.map((s) => ({ ...s }));
  state.stones.push(stone);
  launch(stone, shot);
  state.deliveredId = stone.id;
  state.deliveredTouched = false;
  state.stonesThrown[state.turnTeam]++;
  state.phase = 'sliding';
  state.shotClock = 0;
  audio.ensure();
  audio.release();
  const who = state.turnTeam === 0 ? 'Amber delivers' : 'Vessa delivers';
  announce(
    `${who}: ${calledKind || weightLabel(shot.stopX)}, ${shot.curl < 0 ? 'in-turn' : 'out-turn'}.`,
    state.turnTeam === 0
      ? 'Hold S or the mouse to sweep — farther, and straighter.'
      : 'Her sweepers are ready. The line will bend late.',
  );
}

function finishShot() {
  const removed = settleStones(state.stones, state.deliveredId, state.deliveredTouched);
  const delivered = state.stones.find((s) => s.id === state.deliveredId);
  for (const { why } of removed) {
    announce(`Stone removed — ${why}.`, 'The hog line and the boards are unforgiving.');
  }
  if (delivered && !delivered.removed) {
    const line = describeShot(state.beforeShot, state.stones, state.turnTeam, delivered, state.deliveredTouched);
    const score = scoreEnd(state.stones);
    announce(line, score.team === -1
      ? 'House still empty. First stone in sets the terms.'
      : `${TEAMS[score.team].name} counting ${score.points}. ${remainingText()}`);
  }
  state.sweeping = false;
  audio.setSlide(0, false);
  const thrown = state.stonesThrown[0] + state.stonesThrown[1];
  if (thrown >= STONES_PER_END * 2) {
    finishEnd();
    return;
  }
  state.turnTeam = 1 - state.turnTeam;
  // If a team has somehow thrown out (never in normal flow), skip it.
  if (state.stonesThrown[state.turnTeam] >= STONES_PER_END) state.turnTeam = 1 - state.turnTeam;
  beginTurn();
}

function remainingText() {
  const left = [STONES_PER_END - state.stonesThrown[0], STONES_PER_END - state.stonesThrown[1]];
  return `Stones left — Amber ${left[0]}, Glacier ${left[1]}. Hammer: ${TEAMS[state.hammerTeam].name}.`;
}

function finishEnd() {
  const result = scoreEnd(state.stones);
  state.lastEndResult = result;
  const row = [0, 0];
  if (result.team !== -1) {
    row[result.team] = result.points;
    state.totals[result.team] += result.points;
    state.nextHammer = 1 - result.team;
  } else {
    state.nextHammer = state.hammerTeam; // blank end: hammer stays
  }
  state.scores[state.endIndex] = row;
  audio.chime(result.team === 0 ? result.points : 0);
  const isLast = state.endIndex + 1 >= state.endsTotal;
  const tied = state.totals[0] === state.totals[1];
  if (isLast && !tied) {
    state.phase = 'matchEnd';
    announce('Match complete.', `Amber ${state.totals[0]} — ${state.totals[1]} Glacier.`);
  } else if (isLast && tied) {
    // Extra end, like the real game: play until someone scores.
    state.endsTotal++;
    state.phase = 'endSummary';
    announce('Tied! Extra end.', 'One more end decides it. Hammer stays with the blank-end rule.');
  } else {
    state.phase = 'endSummary';
  }
}

function nextEnd() {
  state.endIndex++;
  state.hammerTeam = state.nextHammer;
  startEnd();
}

function updatePreview() {
  if (!state.previewDirty || state.phase !== 'aim') return;
  state.previewDirty = false;
  const result = simulateShot(state.stones, 0, state.aim);
  state.previewPath = result.path;
}

function update(dt, time) {
  if (state.phase === 'aiAim') {
    state.aiTimer -= dt;
    if (state.aiTimer <= 0) {
      const stonesLeft = STONES_PER_END * 2 - state.stonesThrown[0] - state.stonesThrown[1];
      const choice = chooseAiShot(state.stones, 1, {
        difficulty: state.difficulty,
        stonesLeft,
        hammerTeam: state.hammerTeam,
      }, rng);
      state.aiCalled = choice.called;
      state.aim = { ...choice.shot };
      deliver(choice.shot, choice.called);
    }
    return;
  }
  if (state.phase !== 'sliding') return;
  state.shotClock += dt;
  const delivered = state.stones.find((s) => s.id === state.deliveredId);
  // Vessa's sweepers work her stone when it is light or curling off line.
  let aiSweep = false;
  if (state.turnTeam === 1 && delivered && speedOf(delivered) > 0.4) {
    aiSweep = delivered.x > SHEET.hogX && speedOf(delivered) < 3.2;
  }
  state.sweeping = state.turnTeam === 0 ? state.sweepHeld : aiSweep;
  if (delivered && state.sweeping) delivered.sweptTrail = true;
  const simDt = dt * PHYSICS.timeScale * (state.fastIce ? 1.8 : 1);
  const steps = Math.max(1, Math.ceil(simDt / (1 / 240)));
  for (let i = 0; i < steps; i++) {
    const events = stepStones(state.stones, simDt / steps, state.sweeping, state.deliveredId);
    for (const event of events) {
      if (event.a === state.deliveredId || event.b === state.deliveredId) state.deliveredTouched = true;
      if (event.impact > 0.25) {
        state.impacts.push({ x: event.x, y: event.y, at: time });
        audio.clack(event.impact);
      }
    }
  }
  for (const stone of state.stones) {
    if (!stone.removed && speedOf(stone) > 0) {
      stone.handleAngle = (stone.handleAngle || 0) + stone.spin * simDt;
    }
  }
  audio.setSlide(delivered ? speedOf(delivered) : 0, state.sweeping);
  if (!anyMoving(state.stones) || state.shotClock > 25) finishShot();
}

// ---- Input ---------------------------------------------------------------

function canvasPoint(event) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: (event.clientX - rect.left) / rect.width * VIEW.width,
    y: (event.clientY - rect.top) / rect.height * VIEW.height,
  };
}

function inRect(point, rect) {
  return point.x >= rect.x && point.x <= rect.x + rect.w &&
    point.y >= rect.y && point.y <= rect.y + rect.h;
}

canvas.addEventListener('pointermove', (event) => {
  const point = canvasPoint(event);
  if (state.phase === 'aim' && state.turnTeam === 0 && point.y < LAYOUT.panel.y) {
    state.aim.aimY = clamp(screenYToWorldY(point.y), -SHEET.halfWidth, SHEET.halfWidth);
    state.previewDirty = true;
  }
  if (state.sweepHeld && state.phase === 'sliding') state.sweepHeld = true;
});

canvas.addEventListener('pointerdown', (event) => {
  audio.ensure();
  const point = canvasPoint(event);
  if (state.phase === 'menu') { startMatch(); return; }
  if (state.phase === 'endSummary') { nextEnd(); return; }
  if (state.phase === 'matchEnd') { startMatch(); return; }
  if (state.phase === 'sliding' && state.turnTeam === 0) {
    state.sweepHeld = true;
    return;
  }
  if (state.phase !== 'aim' || state.turnTeam !== 0) return;
  if (inRect(point, LAYOUT.deliverBtn)) { deliver(state.aim); return; }
  if (inRect(point, LAYOUT.curlBtn)) {
    state.aim.curl = -state.aim.curl;
    state.previewDirty = true;
    return;
  }
  if (inRect(point, { ...LAYOUT.weightBar, y: LAYOUT.weightBar.y - 14, h: LAYOUT.weightBar.h + 28 })) {
    const frac = clamp((point.x - LAYOUT.weightBar.x) / LAYOUT.weightBar.w, 0, 1);
    state.aim.stopX = WEIGHT.minStop + frac * (WEIGHT.maxStop - WEIGHT.minStop);
    state.previewDirty = true;
  }
});

window.addEventListener('pointerup', () => { state.sweepHeld = false; });

canvas.addEventListener('wheel', (event) => {
  if (state.phase !== 'aim') return;
  event.preventDefault();
  state.aim.stopX = clamp(state.aim.stopX - Math.sign(event.deltaY) * 0.35, WEIGHT.minStop, WEIGHT.maxStop);
  state.previewDirty = true;
}, { passive: false });

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  if (key === 'h') { state.showHelp = !state.showHelp; return; }
  if (state.showHelp) return;
  if (key === 'm') { audio.ensure(); audio.toggleMute(); return; }
  if (state.phase === 'menu') {
    if (key === '1') state.difficulty = 'club';
    else if (key === '2') state.difficulty = 'league';
    else if (key === '3') state.difficulty = 'championship';
    else if (key === 'e') state.endsTotal = state.endsTotal === 4 ? 6 : state.endsTotal === 6 ? 8 : 4;
    else if (key === 'g') state.aimAssist = !state.aimAssist;
    else if (key === 'enter' || key === ' ') { audio.ensure(); startMatch(); }
    return;
  }
  if (state.phase === 'endSummary' && (key === 'enter' || key === ' ')) { nextEnd(); return; }
  if (state.phase === 'matchEnd') {
    if (key === 'enter' || key === ' ') startMatch();
    else if (key === 'm') state.phase = 'menu';
    return;
  }
  if (key === 'f') state.fastIce = !state.fastIce;
  if (key === 'g') state.aimAssist = !state.aimAssist;
  if (key === 'r' && state.phase === 'aim') startEnd();
  if (state.phase === 'aim' && state.turnTeam === 0) {
    if (key === 'a') { state.aim.curl = -1; state.previewDirty = true; }
    else if (key === 'd') { state.aim.curl = 1; state.previewDirty = true; }
    else if (key === 'arrowup') { state.aim.stopX = clamp(state.aim.stopX + 0.3, WEIGHT.minStop, WEIGHT.maxStop); state.previewDirty = true; }
    else if (key === 'arrowdown') { state.aim.stopX = clamp(state.aim.stopX - 0.3, WEIGHT.minStop, WEIGHT.maxStop); state.previewDirty = true; }
    else if (key === 'arrowleft') { state.aim.aimY = clamp(state.aim.aimY - 0.08, -SHEET.halfWidth, SHEET.halfWidth); state.previewDirty = true; }
    else if (key === 'arrowright') { state.aim.aimY = clamp(state.aim.aimY + 0.08, -SHEET.halfWidth, SHEET.halfWidth); state.previewDirty = true; }
    else if (key === ' ' || key === 'enter') { event.preventDefault(); audio.ensure(); deliver(state.aim); }
  }
  if (state.phase === 'sliding' && (key === 's' || key === ' ')) state.sweepHeld = true;
});

window.addEventListener('keyup', (event) => {
  if (event.key.toLowerCase() === 's' || event.key === ' ') state.sweepHeld = false;
});

// ---- Screenshot poses ----------------------------------------------------
// ?shot=cover|aim|sweep|end stages a real mid-match position with the game's
// own physics, so screenshots are honest renders of play, never mock-ups.

function placeStone(team, x, y) {
  const stone = makeStone(team, x, y);
  stone.delivered = true;
  stone.handleAngle = rng() * Math.PI;
  state.stones.push(stone);
  return stone;
}

function stagePose(shot) {
  state.scores = [[2, 0], [0, 1], [1, 0]];
  state.totals = [3, 1];
  state.endIndex = 3;
  state.hammerTeam = 0;
  state.stones = [];
  // A living end: centre guard, stones buried in the house, both colours.
  placeStone(1, 25.4, 0.12);          // glacier centre guard
  placeStone(0, 29.55, -0.42);        // amber buried behind it
  placeStone(1, 30.62, 0.55);         // glacier back four
  placeStone(0, 30.18, 0.28);         // amber near the button
  placeStone(1, 28.7, -1.15);         // glacier front corner
  placeStone(0, 26.9, 1.05);          // amber corner guard
  state.stonesThrown = [3, 3];
  state.turnTeam = 0;
  if (shot === 'cover' || shot === 'aim') {
    state.phase = 'aim';
    state.aim = { aimY: -0.9, stopX: SHEET.teeX - 0.4, curl: 1 };
    state.previewDirty = true;
    announce('End 4. Amber has the hammer 🔨',
      'Amber counting two, but Glacier’s centre guard blocks the draw. Curl around it — out-turn, button weight — and bury a third.');
  } else if (shot === 'sweep') {
    state.stonesThrown = [4, 3];
    const stone = makeStone(0);
    state.stones.push(stone);
    launch(stone, { aimY: -0.9, stopX: SHEET.teeX - 0.8, curl: 1 });
    // Run it most of the way down the sheet, sweeping, for the brush trail.
    for (let i = 0; i < 60 * 6; i++) {
      stepStones(state.stones, 1 / 60, stone.x > 16, stone.id);
      if (stone.x > 23.5) break;
    }
    stone.sweptTrail = true;
    state.deliveredId = stone.id;
    state.phase = 'sliding';
    state.sweeping = true;
    state.sweepHeld = true;
    announce('Amber delivers: draw to the button, out-turn.',
      'Sweeping! The brooms polish the ice — the stone runs farther and the line straightens.');
  } else if (shot === 'end') {
    state.stonesThrown = [8, 8];
    state.turnTeam = 0;
    state.scores[3] = [2, 0];
    state.totals = [5, 1];
    state.lastEndResult = { team: 0, points: 2 };
    state.nextHammer = 1;
    state.phase = 'endSummary';
    announce('End 4 complete.', 'Amber scores two. Hammer passes to Glacier.');
  }
  updatePreview();
}

// ---- Loop ----------------------------------------------------------------

function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(window.innerWidth * dpr);
  canvas.height = Math.round(window.innerHeight * dpr);
}
window.addEventListener('resize', resize);
resize();

if (params.get('shot')) stagePose(params.get('shot'));
else if (params.get('autoplay')) {
  startMatch();
  state.fastIce = true;
}

// Exposed for local playtests: the same state the renderer draws.
window.__hammerHouse = { state, startMatch, deliver, nextEnd };

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  const time = now / 1000;
  // Screenshot poses hold still for the camera.
  if (!params.get('shot')) update(dt, time);
  updatePreview();
  const scale = Math.min(canvas.width / VIEW.width, canvas.height / VIEW.height);
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#060f1f';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale,
    (canvas.width - VIEW.width * scale) / 2,
    (canvas.height - VIEW.height * scale) / 2);
  drawScene(ctx, state, time);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
