import { getCharacter } from "../players.js";
import { clamp, computePaddleReflection, applySpinAndDrag, stepBallCCD } from "./physics2d.js";
import {
  drawMotionTrail, drawImpactFX, spawnImpactEffects, updateImpactEffects,
  drawPaddle2D, drawAthlete2D, drawBall2D, drawCollisionDebugOverlay
} from "./models2d.js";

const FIELD = { width: 800, height: 420, paddleH: 82, paddleW: 14, ballR: 9, inset: 66, tablePad: 24 };
const BOUNDS = { top: FIELD.tablePad, bottom: FIELD.height - FIELD.tablePad };
const SUBSTEP_MAX = 1 / 120;

function blankState() {
  return {
    sport: "tableTennis", prompt: "使用 W／S 或 ↑／↓ 移動球拍，接住球並回擊。",
    setsBlue: 0, setsRed: 0,
    rallyCount: 0, countdownEndsAt: Date.now() + 3000,
    activeBlueUid: "", activeRedUid: "", playerStats: {},
    blueY: 210, redY: 210, ballX: 400, ballY: 210, ballVX: 280, ballVY: 120,
    ballSpin: 0, ballZ: 12,
    scoreBlue: 0, scoreRed: 0, spBlue: 0, spRed: 0, blueBoostFactor: 1, redBoostFactor: 1,
    blueBoostUntil: 0, redBoostUntil: 0, winner: "", updatedAt: Date.now()
  };
}

export const ACTIONS = [];
export const INSTRUCTIONS = "使用 W／S 或 ↑／↓ 移動球拍；手機按住藍隊／紅隊方向按鈕。移動中揮拍可打出旋轉弧線球，甜蜜點回擊威力更強。";
export function createInitialState() { return blankState(); }

export function createGameEngine({ canvas, team, uid, players, choices, onInput, onState, onFinish }) {
  const ctx = canvas.getContext("2d");
  let state = blankState();
  let inputs = {};
  let selections = choices ?? {};
  let authority = false;
  let loopId = 0;
  let lastFrame = 0;
  let lastPublish = 0;
  let stopped = false;
  let aiTarget = { blue: 210, red: 210 };
  let seenSkillAt = {};
  let finishSent = false;
  let debugCollision = false;

  const visual = {
    blueVY: 0, redVY: 0, blueSwing: 0, redSwing: 0,
    blueRecoil: 0, redRecoil: 0, blueFlash: 0, redFlash: 0,
    bluePhase: 0, redPhase: 0, spinAngle: 0, squash: 0,
    trail: [], effects: [], lastHit: null
  };

  function getPaddleCapsules() {
    const halfCore = FIELD.paddleH / 2 - FIELD.paddleW / 2;
    const blueX = FIELD.inset + FIELD.paddleW / 2;
    const redX = FIELD.width - FIELD.inset - FIELD.paddleW / 2;
    const r = FIELD.paddleW / 2;
    return [
      { id: "paddle_blue", team: "blue", ax: blueX, ay: state.blueY - halfCore, bx: blueX, by: state.blueY + halfCore, radius: r, centerY: state.blueY, halfH: FIELD.paddleH / 2, getVY: () => visual.blueVY },
      { id: "paddle_red", team: "red", ax: redX, ay: state.redY - halfCore, bx: redX, by: state.redY + halfCore, radius: r, centerY: state.redY, halfH: FIELD.paddleH / 2, getVY: () => visual.redVY }
    ];
  }

  function setCanvasSize() {
    const bounds = canvas.getBoundingClientRect();
    const dpr = Math.max(1, Math.min(3, window.devicePixelRatio || 1));
    const width = Math.max(1, Math.round(bounds.width * dpr));
    const height = Math.max(1, Math.round(bounds.height * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
    ctx.setTransform(canvas.width / FIELD.width, 0, 0, canvas.height / FIELD.height, 0, 0);
  }

  function drawTableScene() {
    const pad = FIELD.tablePad;
    const bgGrad = ctx.createRadialGradient(FIELD.width / 2, FIELD.height / 2, 120, FIELD.width / 2, FIELD.height / 2, 520);
    bgGrad.addColorStop(0, "#10283f"); bgGrad.addColorStop(1, "#07111e");
    ctx.fillStyle = bgGrad; ctx.fillRect(0, 0, FIELD.width, FIELD.height);

    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(pad + 6, pad + 10, FIELD.width - pad * 2, FIELD.height - pad * 2);
    ctx.fillStyle = "#1d2a44";
    ctx.fillRect(pad - 6, pad - 6, FIELD.width - (pad - 6) * 2, FIELD.height - (pad - 6) * 2);

    const tableGrad = ctx.createLinearGradient(0, pad, 0, FIELD.height - pad);
    tableGrad.addColorStop(0, "#0e755c"); tableGrad.addColorStop(0.5, "#0b604c"); tableGrad.addColorStop(1, "#084c3d");
    ctx.fillStyle = tableGrad; ctx.fillRect(pad, pad, FIELD.width - pad * 2, FIELD.height - pad * 2);

    ctx.strokeStyle = "rgba(255,255,255,0.88)"; ctx.lineWidth = 3.2;
    ctx.strokeRect(pad + 4, pad + 4, FIELD.width - (pad + 4) * 2, FIELD.height - (pad + 4) * 2);
    ctx.strokeStyle = "rgba(255,255,255,0.45)"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(pad + 4, FIELD.height / 2); ctx.lineTo(FIELD.width - pad - 4, FIELD.height / 2); ctx.stroke();

    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fillRect(FIELD.width / 2 - 2, pad - 4, 9, FIELD.height - pad * 2 + 8);
    ctx.strokeStyle = "rgba(241,245,249,0.75)"; ctx.lineWidth = 3; ctx.setLineDash([7, 5]);
    ctx.beginPath(); ctx.moveTo(FIELD.width / 2, pad - 8); ctx.lineTo(FIELD.width / 2, FIELD.height - pad + 8); ctx.stroke();
    ctx.setLineDash([]);
    for (const py of [pad - 6, FIELD.height - pad + 6]) {
      ctx.fillStyle = "#e2e8f0"; ctx.beginPath(); ctx.arc(FIELD.width / 2, py, 5.5, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#334155"; ctx.lineWidth = 1.5; ctx.stroke();
    }

    ctx.fillStyle = "rgba(255,255,255,0.16)";
    ctx.font = "900 74px system-ui"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(state.scoreBlue), FIELD.width * 0.34, FIELD.height / 2);
    ctx.fillText(String(state.scoreRed), FIELD.width * 0.66, FIELD.height / 2);
  }

  function render() {
    setCanvasSize();
    ctx.clearRect(0, 0, FIELD.width, FIELD.height);
    drawTableScene();

    const byTeam = { blue: activePlayer("blue"), red: activePlayer("red") };
    const blueChar = byTeam.blue ? getCharacter(selections[byTeam.blue.uid]?.characterId) : null;
    const redChar = byTeam.red ? getCharacter(selections[byTeam.red.uid]?.characterId) : null;

    drawAthlete2D(ctx, {
      x: FIELD.inset - 30, y: state.blueY, character: blueChar,
      team: "blue", sport: "tableTennis", facing: 0, scale: 0.92,
      movePhase: visual.bluePhase, swingPhase: visual.blueSwing,
      spReady: (state.spBlue ?? 0) >= 100, hitFlash: visual.blueFlash,
      isActive: true, label: byTeam.blue?.name ?? ""
    });
    drawAthlete2D(ctx, {
      x: FIELD.width - FIELD.inset + 30, y: state.redY, character: redChar,
      team: "red", sport: "tableTennis", facing: Math.PI, scale: 0.92,
      movePhase: visual.redPhase, swingPhase: visual.redSwing,
      spReady: (state.spRed ?? 0) >= 100, hitFlash: visual.redFlash,
      isActive: true, label: byTeam.red?.name ?? ""
    });

    drawPaddle2D(ctx, {
      x: FIELD.inset + FIELD.paddleW / 2, y: state.blueY,
      w: FIELD.paddleW, h: FIELD.paddleH, team: "blue",
      recoil: visual.blueRecoil, hitFlash: visual.blueFlash,
      spReady: (state.spBlue ?? 0) >= 100, tilt: clamp(visual.blueVY / 2200, -0.14, 0.14)
    });
    drawPaddle2D(ctx, {
      x: FIELD.width - FIELD.inset - FIELD.paddleW / 2, y: state.redY,
      w: FIELD.paddleW, h: FIELD.paddleH, team: "red",
      recoil: visual.redRecoil, hitFlash: visual.redFlash,
      spReady: (state.spRed ?? 0) >= 100, tilt: clamp(-visual.redVY / 2200, -0.14, 0.14)
    });

    const spinColor = Math.abs(state.ballSpin ?? 0) > 1.2 ? ((state.ballSpin ?? 0) > 0 ? "#60a5fa" : "#fb7185") : "#fff4c4";
    drawMotionTrail(ctx, visual.trail, spinColor, FIELD.ballR);

    drawBall2D(ctx, {
      x: state.ballX, y: state.ballY, r: FIELD.ballR, sport: "tableTennis",
      vx: state.ballVX, vy: state.ballVY, z: state.ballZ ?? 10,
      spin: state.ballSpin ?? 0, spinAngle: visual.spinAngle, squash: visual.squash
    });

    drawImpactFX(ctx, visual.effects);

    if (debugCollision) {
      drawCollisionDebugOverlay(ctx, {
        capsules: getPaddleCapsules(),
        circles: [{ x: state.ballX, y: state.ballY, r: FIELD.ballR, color: "#facc15" }],
        vectors: [{ x: state.ballX, y: state.ballY, dx: state.ballVX * 0.14, dy: state.ballVY * 0.14, color: "#38bdf8" }],
        bounds: { left: FIELD.tablePad, right: FIELD.width - FIELD.tablePad, top: BOUNDS.top, bottom: BOUNDS.bottom },
        lastHit: visual.lastHit
      });
    }
  }

  function resetBall(direction) {
    state.ballX = FIELD.width / 2;
    state.ballY = FIELD.height / 2;
    state.ballVX = 275 * direction;
    state.ballVY = (Math.random() * 140 + 70) * (Math.random() < 0.5 ? -1 : 1);
    state.ballSpin = 0;
    state.ballZ = 14;
    visual.trail = [];
  }

  function awardRally(teamName) {
    const ownScore = teamName === "blue" ? "scoreBlue" : "scoreRed";
    const otherScore = teamName === "blue" ? "scoreRed" : "scoreBlue";
    const ownSets = teamName === "blue" ? "setsBlue" : "setsRed";
    const scorer = activePlayer(teamName);
    state[ownScore] += 1;
    state.rallyCount += 1;
    if (scorer) {
      const stats = (state.playerStats[scorer.uid] ??= { points: 0, assists: 0, blocks: 0, steals: 0, skillsUsed: 0, actionsCorrect: 0, actionsWrong: 0, strokes: 0 });
      stats.points += 1;
      stats.actionsCorrect += 1;
    }
    const character = scorer ? getCharacter(selections[scorer.uid]?.characterId) : null;
    const spKey = teamName === "blue" ? "spBlue" : "spRed";
    state[spKey] = Math.min(100, state[spKey] + 12 * (character?.spRate ?? 1));
    if (state[ownScore] >= 11 && state[ownScore] - state[otherScore] >= 2) {
      state[ownSets] += 1;
      state.scoreBlue = 0;
      state.scoreRed = 0;
      if (state[ownSets] >= 3) state.winner = teamName;
    }
  }

  function activePlayer(teamName) {
    const teammates = Object.values(players ?? {}).filter((player) => player.team === teamName);
    if (!teammates.length) return null;
    return teammates[(state.rallyCount ?? 0) % teammates.length];
  }

  function controlFor(player, dt) {
    if (!player) return 0;
    if (player.type === "ai") {
      const approachesPaddle = player.team === "blue" ? state.ballVX < 0 : state.ballVX > 0;
      const predictedY = clamp(state.ballY + (state.ballVY + (state.ballSpin ?? 0) * 18) * 0.14, FIELD.paddleH / 2 + FIELD.tablePad, FIELD.height - FIELD.paddleH / 2 - FIELD.tablePad);
      const target = approachesPaddle ? predictedY : FIELD.height / 2;
      const diff = target - aiTarget[player.team];
      const speed = player.difficulty === "hard" ? 360 : player.difficulty === "easy" ? 160 : 250;
      aiTarget[player.team] = clamp(aiTarget[player.team] + Math.sign(diff) * Math.min(Math.abs(diff), speed * dt), FIELD.paddleH / 2 + FIELD.tablePad, FIELD.height - FIELD.paddleH / 2 - FIELD.tablePad);
      const paddle = player.team === "blue" ? state.blueY : state.redY;
      return Math.abs(aiTarget[player.team] - paddle) < 7 ? 0 : Math.sign(aiTarget[player.team] - paddle);
    }
    return Number(inputs[player.uid]?.direction ?? 0);
  }

  function updateVisuals(dt, prevBlueY, prevRedY) {
    if (dt > 0) {
      visual.blueVY = (state.blueY - prevBlueY) / dt;
      visual.redVY = (state.redY - prevRedY) / dt;
    }
    visual.bluePhase += Math.abs(visual.blueVY) * dt * 0.045;
    visual.redPhase += Math.abs(visual.redVY) * dt * 0.045;
    visual.blueSwing = Math.max(0, visual.blueSwing - dt * 3.6);
    visual.redSwing = Math.max(0, visual.redSwing - dt * 3.6);
    visual.blueRecoil = Math.max(0, visual.blueRecoil - dt * 28);
    visual.redRecoil = Math.max(0, visual.redRecoil - dt * 28);
    visual.blueFlash = Math.max(0, visual.blueFlash - dt * 4.5);
    visual.redFlash = Math.max(0, visual.redFlash - dt * 4.5);
    visual.squash = Math.max(0, visual.squash - dt * 5.2);
    visual.spinAngle += (Math.hypot(state.ballVX, state.ballVY) * 0.02 + (state.ballSpin ?? 0) * 8) * dt;
    visual.trail.push({ x: state.ballX, y: state.ballY - (state.ballZ ?? 10) * 0.7 });
    if (visual.trail.length > 14) visual.trail.shift();
    updateImpactEffects(visual.effects, dt);
  }

  function step(dt) {
    if (state.winner) return;
    const now = Date.now();
    if (now < state.countdownEndsAt) return;
    const byTeam = { blue: activePlayer("blue"), red: activePlayer("red") };
    state.activeBlueUid = byTeam.blue?.uid ?? "";
    state.activeRedUid = byTeam.red?.uid ?? "";
    for (const player of Object.values(byTeam)) {
      if (!player || player.type !== "human") continue;
      const input = inputs[player.uid] ?? {};
      if (input.skillAt > (seenSkillAt[player.uid] ?? 0)) {
        seenSkillAt[player.uid] = input.skillAt;
        const spKey = player.team === "blue" ? "spBlue" : "spRed";
        const boostKey = player.team === "blue" ? "blueBoostUntil" : "redBoostUntil";
        const factorKey = player.team === "blue" ? "blueBoostFactor" : "redBoostFactor";
        if ((state[spKey] ?? 0) >= 100) {
          state[spKey] = 0;
          state[boostKey] = now + 3200;
          state[factorKey] = 1.28;
          const stats = (state.playerStats[player.uid] ??= { points: 0, assists: 0, blocks: 0, steals: 0, skillsUsed: 0, actionsCorrect: 0, actionsWrong: 0, strokes: 0 });
          stats.skillsUsed += 1;
          spawnImpactEffects(visual.effects, player.team === "blue" ? FIELD.inset : FIELD.width - FIELD.inset, player.team === "blue" ? state.blueY : state.redY, player.team === "blue" ? 1 : -1, 0, { color: "#ffc857", intensity: 1.4, label: "必殺加速!" });
        }
      }
    }

    const blueChar = getCharacter(selections[byTeam.blue?.uid]?.characterId);
    const redChar = getCharacter(selections[byTeam.red?.uid]?.characterId);
    const blueMove = controlFor(byTeam.blue, dt);
    const redMove = controlFor(byTeam.red, dt);
    const blueSpeed = (290 + (blueChar?.stats?.speed ?? 70) * 0.85) * (state.blueBoostUntil > now ? state.blueBoostFactor : 1);
    const redSpeed = (290 + (redChar?.stats?.speed ?? 70) * 0.85) * (state.redBoostUntil > now ? state.redBoostFactor : 1);

    const steps = Math.max(1, Math.ceil(dt / SUBSTEP_MAX));
    const subDt = dt / steps;

    for (let s = 0; s < steps; s += 1) {
      state.blueY = clamp(state.blueY + blueMove * blueSpeed * subDt, FIELD.paddleH / 2 + FIELD.tablePad, FIELD.height - FIELD.paddleH / 2 - FIELD.tablePad);
      state.redY = clamp(state.redY + redMove * redSpeed * subDt, FIELD.paddleH / 2 + FIELD.tablePad, FIELD.height - FIELD.paddleH / 2 - FIELD.tablePad);

      const ball = { x: state.ballX, y: state.ballY, vx: state.ballVX, vy: state.ballVY, r: FIELD.ballR, spin: state.ballSpin ?? 0 };
      applySpinAndDrag(ball, subDt, { magnus: 38, spinDecay: 0.35 });

      const events = stepBallCCD(ball, getPaddleCapsules(), BOUNDS, subDt, {
        wallRestitution: 0.99,
        wallSpinGrip: 0.4,
        onPaddleHit: (b, cap, hit) => {
          const isBlue = cap.team === "blue";
          const char = isBlue ? blueChar : redChar;
          const boosted = isBlue ? state.blueBoostUntil > now : state.redBoostUntil > now;
          const ref = computePaddleReflection({
            ballVX: b.vx, ballVY: b.vy, ballSpin: b.spin, hit,
            paddleCenterY: cap.centerY, paddleHalfH: cap.halfH,
            paddleVY: cap.getVY(),
            minSpeed: 280, maxSpeed: 720, speedGain: 1.045,
            powerBonus: ((char?.stats?.power ?? 70) - 70) / 100 + (boosted ? 0.14 : 0),
            controlFactor: 0.8 + ((char?.stats?.control ?? 70) / 200)
          });
          const spKey = isBlue ? "spBlue" : "spRed";
          state[spKey] = Math.min(100, (state[spKey] ?? 0) + (ref.sweetSpot > 0.72 ? 15 : 11) * (char?.spRate ?? 1));
          return ref;
        }
      });

      state.ballX = ball.x; state.ballY = ball.y;
      state.ballVX = ball.vx; state.ballVY = ball.vy;
      state.ballSpin = ball.spin;
      const netDist = Math.abs(state.ballX - FIELD.width / 2) / (FIELD.width / 2);
      state.ballZ = 4 + Math.max(0, 1 - netDist * netDist) * 18;

      for (const ev of events) {
        visual.squash = 1;
        visual.lastHit = { ...ev, at: Date.now() };
        if (ev.type === "paddle") {
          const isBlue = ev.team === "blue";
          visual[isBlue ? "blueSwing" : "redSwing"] = 1;
          visual[isBlue ? "blueRecoil" : "redRecoil"] = 7;
          visual[isBlue ? "blueFlash" : "redFlash"] = 1;
          spawnImpactEffects(visual.effects, ev.x, ev.y, ev.nx, ev.ny, {
            color: isBlue ? "#60a5fa" : "#ff7b7b",
            intensity: clamp(ev.speed / 420, 0.7, 1.8),
            label: ev.sweetSpot > 0.78 ? "甜蜜點!" : (Math.abs(state.ballSpin) > 1.5 ? "強旋!" : "")
          });
        } else {
          spawnImpactEffects(visual.effects, ev.x, ev.y, ev.nx, ev.ny, { color: "#e2e8f0", intensity: 0.65 });
        }
      }
    }

    if (state.ballX < -22) {
      awardRally("red");
      if (!state.winner) resetBall(-1);
    } else if (state.ballX > FIELD.width + 22) {
      awardRally("blue");
      if (!state.winner) resetBall(1);
    }
  }

  function tick(timestamp) {
    if (stopped) return;
    const prevBlueY = state.blueY;
    const prevRedY = state.redY;
    const frameDt = lastFrame ? Math.min((timestamp - lastFrame) / 1000, 0.033) : 0;
    lastFrame = timestamp;

    if (authority) {
      if (Date.now() < state.countdownEndsAt) state.prompt = `比賽倒數 ${Math.ceil((state.countdownEndsAt - Date.now()) / 1000)}`;
      else step(frameDt);
      if (timestamp - lastPublish >= 100) {
        lastPublish = timestamp;
        state.updatedAt = Date.now();
        onState({ ...state });
      }
      if (state.winner && !finishSent) {
        finishSent = true;
        onFinish(state.winner);
      }
    }
    updateVisuals(frameDt, prevBlueY, prevRedY);
    render();
    loopId = requestAnimationFrame(tick);
  }

  function setSnapshot(nextState) {
    if (!authority && nextState) state = { ...nextState };
    render();
  }
  function setInputs(nextInputs) { inputs = nextInputs ?? {}; }
  function setPlayers(nextPlayers) { players = nextPlayers ?? {}; }
  function setChoices(nextChoices) { selections = nextChoices ?? {}; }
  function setAuthority(nextAuthority) {
    const next = Boolean(nextAuthority);
    if (authority !== next) { authority = next; lastFrame = 0; }
  }
  function setDebugCollision(enabled) { debugCollision = Boolean(enabled); }
  function start(initialState) {
    stopped = false;
    if (initialState) state = { ...initialState };
    if (!loopId) loopId = requestAnimationFrame(tick);
  }
  function stop() {
    stopped = true;
    if (loopId) cancelAnimationFrame(loopId);
    loopId = 0;
  }

  return {
    start, stop, setSnapshot, setInputs, setPlayers, setChoices, setAuthority, setDebugCollision,
    sendInput(direction, skill = false) { onInput(direction, skill); },
    getState() { return { ...state }; },
    getTeam() { return team; },
    getUid() { return uid; }
  };
}
