// Rendering: one top-down broadcast view of the whole sheet.
//
// The x axis is piecewise — the empty ice between hack and hog line is
// compressed, the house end is stretched — so the rings stay readable and
// stones in the house never visually overlap, while the full sheet, both
// hog lines and the back boards are always on screen. Stones are drawn as
// circles with a handle that visibly rotates as they travel.

import { SHEET, TEAMS, VIEW, clamp } from './config.js';
import { distanceToTee, scoreEnd, weightLabel } from './physics.js';

export const LAYOUT = {
  sheet: { x: 36, y: 122, w: 1208, h: 466 },
  topBar: { x: 0, y: 0, w: VIEW.width, h: 104 },
  panel: { x: 36, y: 604, w: 1208, h: 172 },
  deliverBtn: { x: 52, y: 716, w: 196, h: 44 },
  curlBtn: { x: 260, y: 716, w: 150, h: 44 },
  weightBar: { x: 52, y: 676, w: 358, h: 20 },
  houseZoom: { x: 1052, y: 616, w: 176, h: 148 },
};

// Piecewise x mapping: [worldX, screenX] anchors.
const X_ANCHORS = [
  [-3, 36], [0, 96], [9.5, 308], [18, 512], [24, 700],
  [27.5, 830], [30, 962], [32.5, 1086], [34.6, 1178], [37, 1244],
];
const Y_CENTRE = LAYOUT.sheet.y + LAYOUT.sheet.h / 2;
const Y_SCALE = 58; // px per metre across the sheet

export function worldToScreen(x, y) {
  let sx = X_ANCHORS[X_ANCHORS.length - 1][1];
  for (let i = 1; i < X_ANCHORS.length; i++) {
    const [x1, s1] = X_ANCHORS[i];
    if (x <= x1) {
      const [x0, s0] = X_ANCHORS[i - 1];
      sx = s0 + (s1 - s0) * ((x - x0) / (x1 - x0));
      break;
    }
  }
  return { x: sx, y: Y_CENTRE + y * Y_SCALE };
}

export function screenYToWorldY(sy) {
  return (sy - Y_CENTRE) / Y_SCALE;
}

function houseEllipseRadius(ringRadius) {
  const centre = worldToScreen(SHEET.teeX, 0);
  const edge = worldToScreen(SHEET.teeX + ringRadius, 0);
  return { rx: Math.abs(edge.x - centre.x), ry: ringRadius * Y_SCALE };
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function text(ctx, str, x, y, size, colour, align = 'left', weight = 600) {
  ctx.fillStyle = colour;
  ctx.font = `${weight} ${size}px "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillText(str, x, y);
}

export function drawScene(ctx, state, time) {
  drawBackdrop(ctx);
  drawSheet(ctx, state, time);
  drawTrails(ctx, state);
  if (state.phase === 'aim' && state.turnTeam === 0) drawAim(ctx, state, time);
  drawStones(ctx, state, time);
  if (state.sweeping) drawBrush(ctx, state, time);
  drawImpacts(ctx, state, time);
  drawTopBar(ctx, state);
  drawPanel(ctx, state, time);
  if (state.phase === 'menu') drawMenu(ctx, state, time);
  if (state.phase === 'endSummary') drawEndSummary(ctx, state);
  if (state.phase === 'matchEnd') drawMatchEnd(ctx, state, time);
  if (state.showHelp) drawHelp(ctx);
}

function drawBackdrop(ctx) {
  const grad = ctx.createLinearGradient(0, 0, 0, VIEW.height);
  grad.addColorStop(0, '#10233c');
  grad.addColorStop(0.55, '#0a1830');
  grad.addColorStop(1, '#060f1f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  // Arena boards glow behind the sheet.
  ctx.fillStyle = 'rgba(70,140,220,0.10)';
  roundRect(ctx, 20, 106, 1240, 498, 22);
  ctx.fill();
}

function drawSheet(ctx, state, time) {
  const { x, y, w, h } = LAYOUT.sheet;
  // Ice with a soft sheen and faint pebble speckle (seeded, stable).
  const ice = ctx.createLinearGradient(x, y, x, y + h);
  ice.addColorStop(0, '#e8f3fb');
  ice.addColorStop(0.5, '#d7e9f6');
  ice.addColorStop(1, '#c3dcee');
  ctx.fillStyle = ice;
  roundRect(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.save();
  roundRect(ctx, x, y, w, h, 16);
  ctx.clip();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 260; i++) {
    const px = x + ((i * 173) % w);
    const py = y + ((i * 97) % h);
    ctx.fillRect(px, py, 2, 2);
  }
  // Free-guard zone tint between hog line and house.
  const hog = worldToScreen(SHEET.hogX, 0).x;
  const houseFront = worldToScreen(SHEET.teeX - SHEET.houseRadius, 0).x;
  ctx.fillStyle = 'rgba(90,160,230,0.10)';
  ctx.fillRect(hog, y, houseFront - hog, h);
  // Centre line and side lines.
  ctx.strokeStyle = 'rgba(40,90,150,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 8, Y_CENTRE);
  ctx.lineTo(x + w - 8, Y_CENTRE);
  ctx.stroke();
  for (const side of [-SHEET.halfWidth, SHEET.halfWidth]) {
    const sy = worldToScreen(0, side).y;
    ctx.strokeStyle = 'rgba(30,70,120,0.55)';
    ctx.beginPath();
    ctx.moveTo(x + 8, sy);
    ctx.lineTo(x + w - 8, sy);
    ctx.stroke();
  }
  drawHouse(ctx);
  // Hog line, tee line, back line, hack.
  lineAt(ctx, SHEET.hogX, '#c33d4e', 5);
  lineAt(ctx, SHEET.teeX, 'rgba(40,90,150,0.5)', 2);
  lineAt(ctx, SHEET.backX, 'rgba(40,90,150,0.5)', 3);
  const hack = worldToScreen(SHEET.hackX, 0);
  ctx.fillStyle = '#274b6e';
  roundRect(ctx, hack.x - 16, hack.y - 26, 10, 52, 4);
  ctx.fill();
  text(ctx, 'HACK', hack.x - 2, y + 22, 13, 'rgba(30,70,120,0.75)', 'center', 700);
  text(ctx, 'HOG LINE', hog, y + 22, 13, 'rgba(160,40,60,0.85)', 'center', 700);
  text(ctx, 'FREE GUARD ZONE', (hog + houseFront) / 2, y + h - 20, 13, 'rgba(30,80,140,0.6)', 'center', 700);
  text(ctx, 'BACK LINE', worldToScreen(SHEET.backX, 0).x, y + 22, 13, 'rgba(30,70,120,0.75)', 'center', 700);
  ctx.restore();
  ctx.strokeStyle = 'rgba(140,190,240,0.5)';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 16);
  ctx.stroke();
}

function lineAt(ctx, worldX, colour, width) {
  const sx = worldToScreen(worldX, 0).x;
  ctx.strokeStyle = colour;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(sx, LAYOUT.sheet.y + 6);
  ctx.lineTo(sx, LAYOUT.sheet.y + LAYOUT.sheet.h - 6);
  ctx.stroke();
}

function drawHouse(ctx) {
  const centre = worldToScreen(SHEET.teeX, 0);
  const ringColours = ['#2f6fb4', '#f4f9fd', '#c33d4e', '#f4f9fd'];
  SHEET.rings.forEach((ring, i) => {
    const { rx, ry } = houseEllipseRadius(ring);
    ctx.fillStyle = ringColours[i];
    ctx.beginPath();
    ctx.ellipse(centre.x, centre.y, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  });
  // Button cross.
  ctx.strokeStyle = '#c33d4e';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(centre.x - 9, centre.y);
  ctx.lineTo(centre.x + 9, centre.y);
  ctx.moveTo(centre.x, centre.y - 9);
  ctx.lineTo(centre.x, centre.y + 9);
  ctx.stroke();
}

function drawTrails(ctx, state) {
  for (const stone of state.stones) {
    if (stone.removed || !stone.trail || stone.trail.length < 2) continue;
    ctx.strokeStyle = stone.sweptTrail
      ? 'rgba(255,255,255,0.85)'
      : 'rgba(120,170,220,0.35)';
    ctx.lineWidth = stone.sweptTrail ? 7 : 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    stone.trail.forEach((point, i) => {
      const p = worldToScreen(point.x, point.y);
      if (i === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  }
}

function drawAim(ctx, state, time) {
  const { aim } = state;
  // Predicted line from the simulation, dotted, fading with distance.
  if (state.aimAssist && state.previewPath && state.previewPath.length > 1) {
    state.previewPath.forEach((point, i) => {
      if (i % 2 === 1) return;
      const p = worldToScreen(point.x, point.y);
      const fade = 1 - i / state.previewPath.length;
      ctx.fillStyle = `rgba(20,80,150,${0.25 + fade * 0.6})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 4.5, 0, Math.PI * 2);
      ctx.fill();
    });
    const rest = state.previewPath[state.previewPath.length - 1];
    const rp = worldToScreen(rest.x, rest.y);
    ctx.strokeStyle = 'rgba(20,80,150,0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.arc(rp.x, rp.y, 17 + Math.sin(time * 4) * 2, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Broom target where the skip calls the line at the tee.
  const target = worldToScreen(SHEET.teeX, aim.aimY);
  ctx.strokeStyle = TEAMS[0].stoneDark;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(target.x, target.y - 20);
  ctx.lineTo(target.x, target.y + 20);
  ctx.stroke();
  ctx.fillStyle = TEAMS[0].stone;
  ctx.beginPath();
  ctx.arc(target.x, target.y, 6, 0, Math.PI * 2);
  ctx.fill();
}

export function drawStone(ctx, stone, time, ghost = false) {
  const p = worldToScreen(stone.x, stone.y);
  const team = TEAMS[stone.team];
  const r = 15;
  ctx.save();
  if (ghost) ctx.globalAlpha = 0.55;
  // Shadow, granite body, polished top.
  ctx.fillStyle = 'rgba(20,50,90,0.30)';
  ctx.beginPath();
  ctx.ellipse(p.x + 3, p.y + 5, r, r * 0.82, 0, 0, Math.PI * 2);
  ctx.fill();
  const body = ctx.createRadialGradient(p.x - 5, p.y - 6, 3, p.x, p.y, r + 2);
  body.addColorStop(0, '#fdfefe');
  body.addColorStop(0.55, '#d9e2ea');
  body.addColorStop(1, '#93a7b8');
  ctx.fillStyle = body;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(50,80,110,0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  // Team band and rotating handle.
  ctx.fillStyle = team.stone;
  ctx.beginPath();
  ctx.arc(p.x, p.y, r * 0.68, 0, Math.PI * 2);
  ctx.fill();
  const angle = stone.handleAngle || 0;
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(angle);
  ctx.fillStyle = team.handle;
  roundRect(ctx, -3, -r * 0.62, 6, r * 1.24, 3);
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.beginPath();
  ctx.arc(0, -r * 0.62, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
  ctx.restore();
  return p;
}

function drawStones(ctx, state, time) {
  const score = scoreEnd(state.stones);
  const countingIds = new Set(score.counting.map((c) => c.stone.id));
  for (const stone of state.stones) {
    if (stone.removed) continue;
    const p = drawStone(ctx, stone, time);
    if (countingIds.has(stone.id)) {
      // Counting stones wear a gold halo so the score reads at a glance.
      ctx.strokeStyle = 'rgba(255,190,60,0.95)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(p.x, p.y, 20 + Math.sin(time * 3) * 1.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  // The stone about to be delivered waits in the hack.
  if (state.phase === 'aim' || state.phase === 'aiAim') {
    drawStone(ctx, { x: SHEET.hackX + 0.55, y: 0, team: state.turnTeam, handleAngle: state.aim.curl * 0.5 }, time);
  }
}

function drawBrush(ctx, state, time) {
  const stone = state.stones.find((s) => s.id === state.deliveredId);
  if (!stone) return;
  const p = worldToScreen(stone.x, stone.y);
  const sweep = Math.sin(time * 26) * 10;
  // Two brooms working the ice ahead of the stone, heads flat to the ice,
  // handles angled back toward the sweepers, spray flying.
  for (const side of [-1, 1]) {
    const bx = p.x + 44;
    const by = p.y + side * 18 + sweep;
    ctx.strokeStyle = '#5a3a1a';
    ctx.lineWidth = 4;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bx - 6, by);
    ctx.lineTo(bx - 30, by - side * 38);
    ctx.stroke();
    ctx.fillStyle = side < 0 ? TEAMS[0].stone : '#e8eef4';
    roundRect(ctx, bx - 15, by - 6, 30, 12, 5);
    ctx.fill();
    ctx.fillStyle = 'rgba(90,58,26,0.85)';
    ctx.fillRect(bx - 15, by + 3, 30, 3);
  }
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + time * 9;
    ctx.fillRect(p.x + 30 + Math.cos(a) * 22, p.y + Math.sin(a) * 26, 3, 3);
  }
  text(ctx, 'SWEEP!', p.x + 40, p.y - 58, 19, '#14509a', 'center', 800);
}

function drawImpacts(ctx, state, time) {
  for (const impact of state.impacts) {
    const age = time - impact.at;
    if (age > 0.55) continue;
    const p = worldToScreen(impact.x, impact.y);
    ctx.strokeStyle = `rgba(255,210,90,${1 - age / 0.55})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 16 + age * 70, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function drawTopBar(ctx, state) {
  ctx.fillStyle = 'rgba(8,20,38,0.92)';
  ctx.fillRect(0, 0, VIEW.width, LAYOUT.topBar.h);
  text(ctx, 'HAMMER HOUSE', 36, 34, 30, '#f4f9fd', 'left', 800);
  text(ctx, 'CURLING CLUB', 38, 68, 15, '#8fb8dd', 'left', 700);
  // Scoreboard: one column per end, totals at the right, hammer marked.
  const ends = state.endsTotal;
  const colW = 44;
  const boardX = 330;
  text(ctx, 'END', boardX - 8, 30, 13, '#8fb8dd', 'right', 700);
  for (let e = 0; e < ends; e++) {
    const cx = boardX + e * colW + colW / 2;
    const current = e === state.endIndex && state.phase !== 'matchEnd';
    if (current) {
      ctx.fillStyle = 'rgba(242,165,65,0.22)';
      roundRect(ctx, boardX + e * colW + 2, 12, colW - 4, 80, 8);
      ctx.fill();
    }
    text(ctx, String(e + 1), cx, 30, 15, current ? '#ffd9a0' : '#8fb8dd', 'center', 700);
    const row = state.scores[e];
    text(ctx, row ? String(row[0]) : '·', cx, 56, 20, TEAMS[0].ink, 'center', 800);
    text(ctx, row ? String(row[1]) : '·', cx, 82, 20, TEAMS[1].ink, 'center', 800);
  }
  const totalX = boardX + ends * colW + 26;
  text(ctx, 'TOTAL', totalX, 30, 13, '#8fb8dd', 'center', 700);
  text(ctx, String(state.totals[0]), totalX, 56, 24, TEAMS[0].ink, 'center', 800);
  text(ctx, String(state.totals[1]), totalX, 82, 24, TEAMS[1].ink, 'center', 800);
  // Team names with hammer and stones remaining.
  for (let t = 0; t < 2; t++) {
    const y = t === 0 ? 56 : 82;
    const hammer = state.hammerTeam === t ? '  🔨' : '';
    text(ctx, `${TEAMS[t].name}${hammer}`, boardX - 8, y, 17, TEAMS[t].ink, 'right', 800);
  }
  const infoX = totalX + 70;
  text(ctx, `END ${Math.min(state.endIndex + 1, ends)} OF ${ends}`, infoX, 34, 17, '#f4f9fd', 'left', 800);
  const turn = state.phase === 'matchEnd'
    ? 'MATCH COMPLETE'
    : `${TEAMS[state.turnTeam].name} TO THROW · STONE ${Math.min(8, state.stonesThrown[state.turnTeam] + 1)} OF 8`;
  text(ctx, turn, infoX, 62, 14, '#8fb8dd', 'left', 700);
  const score = scoreEnd(state.stones);
  const counting = score.team === -1
    ? 'HOUSE EMPTY'
    : `${TEAMS[score.team].name} COUNTING ${score.points}`;
  text(ctx, counting, infoX, 86, 14, score.team === -1 ? '#8fb8dd' : TEAMS[score.team].ink, 'left', 800);
}

function drawPanel(ctx, state, time) {
  const { x, y, w, h } = LAYOUT.panel;
  ctx.fillStyle = 'rgba(10,26,48,0.94)';
  roundRect(ctx, x, y, w, h, 16);
  ctx.fill();
  ctx.strokeStyle = 'rgba(120,180,235,0.35)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, x, y, w, h, 16);
  ctx.stroke();
  drawShotControls(ctx, state, time);
  drawCommentary(ctx, state);
  drawHouseZoom(ctx, state);
}

function drawShotControls(ctx, state, time) {
  const aiming = state.phase === 'aim' && state.turnTeam === 0;
  text(ctx, aiming ? 'YOUR SHOT — CALL IT, SKIP' : 'SHOT CALL', 52, 632, 16, '#f4f9fd', 'left', 800);
  // Weight bar: guard -> draw -> hit -> peel, with the tee marked.
  const bar = LAYOUT.weightBar;
  const grad = ctx.createLinearGradient(bar.x, 0, bar.x + bar.w, 0);
  grad.addColorStop(0, '#37b6c9');
  grad.addColorStop(0.45, '#7fd08a');
  grad.addColorStop(0.72, '#f2a541');
  grad.addColorStop(1, '#c33d4e');
  ctx.fillStyle = 'rgba(255,255,255,0.12)';
  roundRect(ctx, bar.x, bar.y, bar.w, bar.h, 9);
  ctx.fill();
  const frac = clamp((state.aim.stopX - 12) / (40 - 12), 0, 1);
  ctx.fillStyle = grad;
  roundRect(ctx, bar.x, bar.y, Math.max(18, bar.w * frac), bar.h, 9);
  ctx.fill();
  const teeFrac = (SHEET.teeX - 12) / 28;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(bar.x + bar.w * teeFrac - 1.5, bar.y - 5, 3, bar.h + 10);
  text(ctx, 'WEIGHT', bar.x, bar.y - 16, 13, '#8fb8dd', 'left', 700);
  text(ctx, `${weightLabel(state.aim.stopX)} · stops ${state.aim.stopX >= SHEET.teeX ? '+' : ''}${(state.aim.stopX - SHEET.teeX).toFixed(1)} m`, bar.x + bar.w, bar.y - 16, 14, '#ffd9a0', 'right', 700);
  text(ctx, 'guard', bar.x + 4, bar.y + bar.h + 12, 12, '#8fb8dd', 'left', 600);
  text(ctx, 'button', bar.x + bar.w * teeFrac, bar.y + bar.h + 12, 12, '#8fb8dd', 'center', 600);
  text(ctx, 'peel', bar.x + bar.w - 4, bar.y + bar.h + 12, 12, '#8fb8dd', 'right', 600);
  // Deliver + curl buttons.
  const btn = LAYOUT.deliverBtn;
  ctx.fillStyle = aiming ? TEAMS[0].stone : 'rgba(120,140,165,0.5)';
  roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 12);
  ctx.fill();
  const deliverLabel = state.phase === 'sliding' ? 'STONE RUNNING…'
    : state.phase === 'aim' ? 'DELIVER  (SPACE)'
    : state.phase === 'aiAim' ? 'VESSA IS CALLING…'
    : '—';
  text(ctx, deliverLabel, btn.x + btn.w / 2, btn.y + btn.h / 2, 17, '#231303', 'center', 800);
  const curl = LAYOUT.curlBtn;
  ctx.fillStyle = 'rgba(55,182,201,0.25)';
  roundRect(ctx, curl.x, curl.y, curl.w, curl.h, 12);
  ctx.fill();
  ctx.strokeStyle = 'rgba(55,182,201,0.8)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, curl.x, curl.y, curl.w, curl.h, 12);
  ctx.stroke();
  text(ctx, state.aim.curl < 0 ? '↩ IN-TURN (A)' : 'OUT-TURN ↪ (D)', curl.x + curl.w / 2, curl.y + curl.h / 2, 15, '#bdeef7', 'center', 800);
  if (state.phase === 'sliding') {
    const pulse = 0.65 + Math.sin(time * 8) * 0.35;
    text(ctx, state.sweeping ? '🧹 SWEEPING — LINE STRAIGHTENS, STONE RUNS' : 'HOLD S / MOUSE TO SWEEP',
      452, 702, 15, pulse > 0.8 ? '#ffd9a0' : '#f2c078', 'left', 800);
  }
}

function drawCommentary(ctx, state) {
  text(ctx, state.message, 452, 632, 19, '#f4f9fd', 'left', 700);
  wrapText(ctx, state.subMessage, 452, 660, 560, 22, 15, '#a9c8e4');
  // Stones remaining as little granite dots for both teams.
  for (let t = 0; t < 2; t++) {
    const y = 724 + t * 30;
    text(ctx, TEAMS[t].name, 452, y, 13, TEAMS[t].ink, 'left', 800);
    for (let i = 0; i < 8; i++) {
      const cx = 540 + i * 26;
      const thrown = i < state.stonesThrown[t];
      ctx.fillStyle = thrown ? 'rgba(120,140,165,0.35)' : TEAMS[t].stone;
      ctx.beginPath();
      ctx.arc(cx, y, 9, 0, Math.PI * 2);
      ctx.fill();
      if (!thrown && state.turnTeam === t && i === state.stonesThrown[t]) {
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(cx, y, 12, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    if (state.hammerTeam === t) text(ctx, '🔨 hammer', 540 + 8 * 26 + 8, y, 14, '#ffd9a0', 'left', 700);
  }
}

function wrapText(ctx, str, x, y, maxWidth, lineHeight, size, colour) {
  ctx.font = `600 ${size}px "Segoe UI", system-ui, sans-serif`;
  const words = String(str).split(' ');
  let line = '';
  let ly = y;
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      text(ctx, line, x, ly, size, colour, 'left', 600);
      line = word;
      ly += lineHeight;
      if (ly > y + lineHeight * 2) break;
    } else line = trial;
  }
  if (line) text(ctx, line, x, ly, size, colour, 'left', 600);
}

// Circular close-up of the house — the scorer's view, rings true.
function drawHouseZoom(ctx, state) {
  const box = LAYOUT.houseZoom;
  text(ctx, 'HOUSE — SCORER’S VIEW', box.x + box.w / 2, box.y - 2, 12, '#8fb8dd', 'center', 700);
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2 + 8;
  const scale = 34; // px per metre
  const ringColours = ['#2f6fb4', '#eef6fc', '#c33d4e', '#eef6fc'];
  SHEET.rings.forEach((ring, i) => {
    ctx.fillStyle = ringColours[i];
    ctx.beginPath();
    ctx.arc(cx, cy, ring * scale, 0, Math.PI * 2);
    ctx.fill();
  });
  const score = scoreEnd(state.stones);
  const countingIds = new Set(score.counting.map((c) => c.stone.id));
  for (const stone of state.stones) {
    if (stone.removed || distanceToTee(stone) > SHEET.houseRadius + 0.9) continue;
    const px = cx + (stone.x - SHEET.teeX) * scale;
    const py = cy + stone.y * scale;
    ctx.fillStyle = TEAMS[stone.team].stone;
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = countingIds.has(stone.id) ? '#ffbe3c' : 'rgba(20,50,90,0.7)';
    ctx.lineWidth = countingIds.has(stone.id) ? 3 : 1.5;
    ctx.beginPath();
    ctx.arc(px, py, countingIds.has(stone.id) ? 11 : 8, 0, Math.PI * 2);
    ctx.stroke();
  }
}

function overlayPanel(ctx, w, h) {
  ctx.fillStyle = 'rgba(4,12,26,0.72)';
  ctx.fillRect(0, 0, VIEW.width, VIEW.height);
  const x = (VIEW.width - w) / 2;
  const y = (VIEW.height - h) / 2;
  ctx.fillStyle = 'rgba(12,30,56,0.97)';
  roundRect(ctx, x, y, w, h, 20);
  ctx.fill();
  ctx.strokeStyle = 'rgba(140,190,240,0.55)';
  ctx.lineWidth = 2;
  roundRect(ctx, x, y, w, h, 20);
  ctx.stroke();
  return { x, y, w, h };
}

function drawMenu(ctx, state, time) {
  const p = overlayPanel(ctx, 760, 520);
  const cx = VIEW.width / 2;
  text(ctx, 'HAMMER HOUSE', cx, p.y + 66, 54, '#f4f9fd', 'center', 800);
  text(ctx, 'CURLING CLUB · AMBER vs GLACIER', cx, p.y + 108, 17, '#8fb8dd', 'center', 700);
  text(ctx, 'Draw to the button. Guard the house. Take out their shot stone.', cx, p.y + 148, 18, '#d7e9f6', 'center', 600);
  text(ctx, 'Last stone wins ends — the hammer is everything.', cx, p.y + 176, 18, '#d7e9f6', 'center', 600);
  const opts = [
    ['1 · Club night', 'club'],
    ['2 · League', 'league'],
    ['3 · Championship', 'championship'],
  ];
  opts.forEach(([label, id], i) => {
    const bx = cx - 330 + i * 224;
    const selected = state.difficulty === id;
    ctx.fillStyle = selected ? TEAMS[0].stone : 'rgba(55,110,170,0.35)';
    roundRect(ctx, bx, p.y + 216, 208, 52, 12);
    ctx.fill();
    text(ctx, label, bx + 104, p.y + 242, 17, selected ? '#231303' : '#d7e9f6', 'center', 800);
  });
  text(ctx, `Ends: ${state.endsTotal}   (E to change: 4 / 6 / 8)      Aim guide: ${state.aimAssist ? 'ON' : 'OFF'} (G)`, cx, p.y + 306, 17, '#a9c8e4', 'center', 700);
  const pulse = 0.75 + Math.sin(time * 4) * 0.25;
  ctx.fillStyle = `rgba(242,165,65,${pulse})`;
  roundRect(ctx, cx - 170, p.y + 340, 340, 62, 14);
  ctx.fill();
  text(ctx, 'STEP ON THE ICE  (ENTER)', cx, p.y + 371, 20, '#231303', 'center', 800);
  text(ctx, 'Mouse aims · wheel / ↑↓ weight · A/D handle · SPACE deliver · hold S to sweep · H help', cx, p.y + 448, 15, '#8fb8dd', 'center', 600);
}

function drawEndSummary(ctx, state) {
  const result = state.lastEndResult;
  const p = overlayPanel(ctx, 640, 380);
  const cx = VIEW.width / 2;
  text(ctx, `END ${state.endIndex + 1} COMPLETE`, cx, p.y + 58, 34, '#f4f9fd', 'center', 800);
  if (result.team === -1) {
    text(ctx, 'Blank end — no score.', cx, p.y + 122, 24, '#d7e9f6', 'center', 700);
    text(ctx, `${TEAMS[state.hammerTeam].name} keeps the hammer.`, cx, p.y + 162, 19, '#a9c8e4', 'center', 600);
  } else {
    text(ctx, `${TEAMS[result.team].name} scores ${result.points}`, cx, p.y + 122, 30, TEAMS[result.team].ink, 'center', 800);
    text(ctx, result.team === 0 ? 'The clubhouse approves.' : 'Skip Vessa nods, once.', cx, p.y + 162, 19, '#a9c8e4', 'center', 600);
  }
  text(ctx, `AMBER ${state.totals[0]} — ${state.totals[1]} GLACIER`, cx, p.y + 224, 26, '#f4f9fd', 'center', 800);
  text(ctx, `Hammer next end: ${TEAMS[state.nextHammer].name} 🔨`, cx, p.y + 264, 18, '#ffd9a0', 'center', 700);
  text(ctx, 'ENTER / CLICK for the next end', cx, p.y + 326, 16, '#8fb8dd', 'center', 700);
}

function drawMatchEnd(ctx, state, time) {
  const p = overlayPanel(ctx, 700, 440);
  const cx = VIEW.width / 2;
  const winner = state.totals[0] === state.totals[1] ? -1 : state.totals[0] > state.totals[1] ? 0 : 1;
  text(ctx, winner === -1 ? 'HONOURS EVEN' : winner === 0 ? 'AMBER TAKES THE HOUSE!' : 'GLACIER TAKES THE HOUSE', cx, p.y + 72, 38, winner === -1 ? '#f4f9fd' : TEAMS[winner].ink, 'center', 800);
  text(ctx, `FINAL · AMBER ${state.totals[0]} — ${state.totals[1]} GLACIER`, cx, p.y + 134, 26, '#f4f9fd', 'center', 800);
  const line = winner === 0
    ? 'Last stone, well thrown. The brooms are raised.'
    : winner === 1
      ? 'Vessa shakes your hand. “Same time next week, skip.”'
      : 'A draw at the Hammer House. The ice demands a rematch.';
  text(ctx, line, cx, p.y + 182, 18, '#d7e9f6', 'center', 600);
  // Confetti of little stones for the winner.
  if (winner !== -1) {
    for (let i = 0; i < 40; i++) {
      const fx = p.x + ((i * 149) % p.w);
      const fy = p.y + ((i * 83 + Math.floor(time * 60)) % p.h);
      ctx.fillStyle = TEAMS[winner].stone;
      ctx.beginPath();
      ctx.arc(fx, fy, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = TEAMS[0].stone;
  roundRect(ctx, cx - 160, p.y + 250, 320, 58, 14);
  ctx.fill();
  text(ctx, 'REMATCH  (ENTER)', cx, p.y + 279, 20, '#231303', 'center', 800);
  text(ctx, 'M for the menu · difficulty and ends can change there', cx, p.y + 352, 15, '#8fb8dd', 'center', 600);
}

function drawHelp(ctx) {
  const p = overlayPanel(ctx, 780, 560);
  const x = p.x + 48;
  text(ctx, 'HOW TO SKIP', VIEW.width / 2, p.y + 50, 32, '#f4f9fd', 'center', 800);
  const lines = [
    'Aim — move the mouse: the broom at the tee is your line.',
    'Weight — mouse wheel or ↑ / ↓: where the stone would stop untouched.',
    'Handle — A in-turn (curls left late) · D out-turn (curls right late).',
    'Deliver — SPACE or the DELIVER button. The dotted line is the call.',
    'Sweep — hold S or the mouse while your stone runs: it travels',
    '         farther and curls less. Sweep to save a light draw,',
    '         or to straighten a take-out onto their shot stone.',
    '',
    'Scoring — only the team closest to the button scores, one point',
    'per stone nearer than the other team’s best. Gold halos count.',
    'Hammer — last stone of the end. Score and you give it up;',
    'blank the end and you keep it. Eight stones each, alternating.',
    'Stones short of the hog line, out the side, or through the',
    'house are removed. Guards in the free-guard zone protect the house.',
    '',
    'G aim guide · F fast ice · M mute · R restart end · H close help',
  ];
  lines.forEach((line, i) => {
    text(ctx, line, x, p.y + 102 + i * 27, 17, '#d7e9f6', 'left', 600);
  });
}
