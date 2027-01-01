// 十項運動共用 2D 場上模型與物理碰撞模擬器
import {
  clamp, resolveCircleCircle, stepBallCCD, computePaddleReflection, applySpinAndDrag
} from "./physics2d.js";
import {
  drawMotionTrail, drawImpactFX, spawnImpactEffects, updateImpactEffects,
  drawAthlete2D, drawBall2D, drawCollisionDebugOverlay, roundedRectPath
} from "./models2d.js";

const W = 800;
const H = 420;

const FORMATIONS = {
  blue: [[135, 225], [220, 145], [215, 305]],
  red: [[W - 135, 225], [W - 220, 145], [W - 215, 305]]
};

const POOL_COLORS = ["#facc15", "#2563eb", "#dc2626", "#7c3aed", "#ea580c", "#16a34a", "#991b1b", "#18181b", "#eab308"];

function makePoolBalls() {
  const balls = [{ id: "cue", x: 240, y: 225, vx: 210, vy: 28, r: 12, number: null, color: "#ffffff", pocketed: false }];
  const startX = 485, startY = 225, r = 12, dx = r * 1.82, dy = r * 1.06;
  const coords = [
    [0, 0], [1, -1], [1, 1], [2, -2], [2, 0], [2, 2], [3, -1], [3, 1], [4, 0]
  ];
  coords.forEach(([col, row], idx) => {
    balls.push({
      id: `b_${idx + 1}`,
      x: startX + col * dx,
      y: startY + row * dy,
      vx: 0, vy: 0, r,
      number: idx + 1,
      color: POOL_COLORS[idx % POOL_COLORS.length],
      pocketed: false
    });
  });
  return balls;
}

export function createSportSimulation(profile) {
  const scene = profile.scene;
  const sport = profile.sport;
  const bounds = scene === "billiards"
    ? { left: 46, right: W - 46, top: 46, bottom: H - 46 }
    : { left: 40, right: W - 40, top: 40, bottom: H - 40 };

  const ball = { x: W / 2, y: 225, vx: 235, vy: 115, r: scene === "badminton" ? 10 : scene === "golf" ? 8 : 13, z: 12, vz: 0, spin: 0, spinAngle: 0, squash: 0 };
  let poolBalls = scene === "billiards" ? makePoolBalls() : [];
  const pockets = [[48, 48], [W / 2, 46], [W - 48, 48], [48, H - 48], [W / 2, H - 46], [W - 48, H - 48]];
  const rims = scene === "basketball" ? [{ x: 96, y: H / 2 - 16, r: 9 }, { x: 96, y: H / 2 + 16, r: 9 }, { x: W - 96, y: H / 2 - 16, r: 9 }, { x: W - 96, y: H / 2 + 16, r: 9 }] : [];

  const athletes = new Map();
  const trail = [];
  const effects = [];
  let lastHit = null;
  let elapsed = 0;

  function syncAthletes(playersState, state) {
    const activeIds = new Set();
    for (const teamName of ["blue", "red"]) {
      const roster = Object.values(playersState ?? {}).filter((p) => p.team === teamName);
      roster.forEach((player, idx) => {
        activeIds.add(player.uid);
        const [homeX, homeY] = FORMATIONS[teamName][idx % FORMATIONS[teamName].length];
        if (!athletes.has(player.uid)) {
          athletes.set(player.uid, {
            uid: player.uid, team: teamName,
            x: homeX, y: homeY, homeX, homeY,
            vx: 0, vy: 0, r: 18,
            facing: teamName === "blue" ? 0 : Math.PI,
            phase: idx * 1.4, swing: 0, elevation: 0, flash: 0
          });
        }
        const a = athletes.get(player.uid);
        a.homeX = homeX;
        a.homeY = homeY;
        a.isActive = player.uid === (teamName === "blue" ? state.activeBlueUid : state.activeRedUid);
      });
    }
    for (const key of athletes.keys()) {
      if (!activeIds.has(key)) athletes.delete(key);
    }
  }

  function updateAthletes(dt, state) {
    const targetBall = scene === "billiards" ? poolBalls[0] : ball;
    for (const a of athletes.values()) {
      const offsetY = Math.sin(elapsed * 2.1 + a.homeX * 0.03) * (a.isActive ? 28 : 14);
      const trackY = a.isActive && targetBall
        ? clamp(a.homeY * 0.45 + targetBall.y * 0.55, 76, H - 76)
        : clamp(a.homeY + offsetY, 76, H - 76);
      const trackX = a.isActive && (scene === "basketball" || scene === "football")
        ? clamp(a.homeX + Math.cos(elapsed * 1.7 + (a.team === "blue" ? 0 : Math.PI)) * 34, 70, W - 70)
        : a.homeX + Math.sin(elapsed * 1.4 + a.homeY * 0.02) * 8;

      const prevX = a.x, prevY = a.y;
      a.x += (trackX - a.x) * Math.min(1, dt * 4.5);
      a.y += (trackY - a.y) * Math.min(1, dt * 4.5);
      a.vx = dt > 0 ? (a.x - prevX) / dt : 0;
      a.vy = dt > 0 ? (a.y - prevY) / dt : 0;
      a.phase += Math.hypot(a.vx, a.vy) * dt * 0.04;
      a.swing = Math.max(0, a.swing - dt * 2.8);
      a.flash = Math.max(0, a.flash - dt * 3.5);
      a.elevation = Math.max(0, a.elevation - dt * 48);
      if (targetBall) {
        a.facing = Math.atan2(targetBall.y - a.y, targetBall.x - a.x);
      }
    }
    // 球員之間軟性碰撞分離避免重疊
    const list = [...athletes.values()];
    for (let i = 0; i < list.length; i += 1) {
      for (let j = i + 1; j < list.length; j += 1) {
        resolveCircleCircle(list[i], list[j], { restitution: 0.25, friction: 0.02 });
      }
    }
  }
  function getActiveCapsules() {
    if (scene === "billiards" || scene === "golf") return [];
    const caps = [];
    for (const a of athletes.values()) {
      if (!a.isActive) continue;
      caps.push({
        id: a.uid, team: a.team,
        ax: a.x, ay: a.y - 22, bx: a.x, by: a.y + 22,
        radius: 13, centerY: a.y, halfH: 30, vy: a.vy
      });
    }
    return caps;
  }

  function stepBilliards(dt) {
    for (let i = 0; i < poolBalls.length; i += 1) {
      const b = poolBalls[i];
      if (b.pocketed) continue;
      applySpinAndDrag(b, dt, { drag: 0.72, magnus: 0 });
      stepBallCCD(b, [], bounds, dt, {
        wallRestitution: 0.88,
        onWallHit: (_, ev) => {
          lastHit = { ...ev, at: Date.now() };
          spawnImpactEffects(effects, ev.x, ev.y, ev.nx, ev.ny, { color: "#f2d28b", intensity: 0.55 });
        }
      });
      for (const [px, py] of pockets) {
        if (Math.hypot(b.x - px, b.y - py) < 17) {
          if (b.id === "cue") {
            b.x = 220; b.y = 225; b.vx = 180; b.vy = (Math.random() - 0.5) * 90;
          } else {
            b.pocketed = true;
            spawnImpactEffects(effects, px, py, 0, -1, { color: "#ffc857", intensity: 1.2, label: `#${b.number} 進袋` });
          }
        }
      }
    }
    for (let i = 0; i < poolBalls.length; i += 1) {
      if (poolBalls[i].pocketed) continue;
      for (let j = i + 1; j < poolBalls.length; j += 1) {
        if (poolBalls[j].pocketed) continue;
        const hit = resolveCircleCircle(poolBalls[i], poolBalls[j], { restitution: 0.96, friction: 0.05 });
        if (hit.hit && hit.speed > 18) {
          lastHit = { ...hit, type: "ball-ball", at: Date.now() };
          spawnImpactEffects(effects, hit.x, hit.y, hit.nx, hit.ny, {
            color: "#ffffff", intensity: clamp(hit.speed / 240, 0.45, 1.4)
          });
        }
      }
    }
    const active = poolBalls.filter((b) => !b.pocketed);
    if (active.length <= 2) {
      poolBalls = makePoolBalls();
    } else if (active.every((b) => Math.hypot(b.vx, b.vy) < 12)) {
      const cue = poolBalls[0];
      const target = active.find((b) => b.id !== "cue") ?? active[0];
      const angle = Math.atan2(target.y - cue.y, target.x - cue.x);
      cue.vx = Math.cos(angle) * 290;
      cue.vy = Math.sin(angle) * 290;
    }
  }

  function stepCourtBall(dt) {
    const caps = getActiveCapsules();
    applySpinAndDrag(ball, dt, { drag: scene === "golf" ? 0.55 : 0.06, magnus: 26, spinDecay: 0.5 });

    const events = stepBallCCD(ball, caps, bounds, dt, {
      wallRestitution: 0.94,
      onPaddleHit: (b, cap, hit) => {
        const ref = computePaddleReflection({
          ballVX: b.vx, ballVY: b.vy, ballSpin: b.spin, hit,
          paddleCenterY: cap.centerY, paddleHalfH: cap.halfH,
          paddleVY: cap.vy ?? 0, minSpeed: 210, maxSpeed: 540, speedGain: 1.03
        });
        ball.vz = 140;
        const a = athletes.get(cap.id);
        if (a) { a.swing = 1; a.flash = 1; }
        return ref;
      }
    });

    for (const rim of rims) {
      const hit = resolveCircleCircle(ball, { ...rim, vx: 0, vy: 0 }, { restitution: 0.85, massA: 1, massB: Infinity });
      if (hit.hit) {
        lastHit = { ...hit, type: "rim", at: Date.now() };
        spawnImpactEffects(effects, hit.x, hit.y, hit.nx, hit.ny, { color: "#fb923c", intensity: 1.1 });
      }
    }

    for (const ev of events) {
      ball.squash = 1;
      lastHit = { ...ev, at: Date.now() };
      const color = ev.type === "paddle" ? (ev.team === "blue" ? "#60a5fa" : "#ff7b7b") : "#e2e8f0";
      spawnImpactEffects(effects, ev.x, ev.y, ev.nx, ev.ny, { color, intensity: ev.type === "paddle" ? 1.05 : 0.55 });
    }

    if (scene === "golf") {
      const cupX = W / 2 + 90, cupY = 304;
      if (Math.hypot(ball.vx, ball.vy) < 16) {
        ball.x = 180; ball.y = 308;
        const ang = Math.atan2(cupY - ball.y, cupX - ball.x);
        ball.vx = Math.cos(ang) * 260; ball.vy = Math.sin(ang) * 260; ball.vz = 180;
      } else if (Math.hypot(ball.x - cupX, ball.y - cupY) < 14 && ball.z < 10) {
        spawnImpactEffects(effects, cupX, cupY, 0, -1, { color: "#4ade80", intensity: 1.4, label: "進洞!" });
        ball.x = 180; ball.y = 308; ball.vx = 250; ball.vy = -8; ball.vz = 180;
      }
    } else if (Math.hypot(ball.vx, ball.vy) < 85) {
      ball.vx = (ball.vx >= 0 ? 1 : -1) * 220;
    }

    ball.vz -= 380 * dt;
    ball.z += ball.vz * dt;
    if (ball.z < 2) {
      ball.z = 2;
      if (ball.vz < -40) ball.vz = -ball.vz * 0.62;
      else ball.vz = 0;
    }
    ball.squash = Math.max(0, ball.squash - dt * 5);
    ball.spinAngle += (Math.hypot(ball.vx, ball.vy) * 0.018 + ball.spin * 6) * dt;
    trail.push({ x: ball.x, y: ball.y - ball.z * 0.65 });
    if (trail.length > 12) trail.shift();
  }

  function triggerAction(teamName, action, success) {
    const dir = teamName === "blue" ? 1 : -1;
    for (const a of athletes.values()) {
      if (a.team === teamName && a.isActive) {
        a.swing = 1;
        a.elevation = success ? 14 : 4;
        a.flash = success ? 1 : 0.3;
      }
    }
    if (scene === "billiards") {
      const cue = poolBalls[0];
      const targets = poolBalls.filter((b) => !b.pocketed && b.id !== "cue");
      const target = targets[0];
      if (cue && target) {
        const angle = Math.atan2(target.y - cue.y, target.x - cue.x) + (success ? 0 : 0.25);
        const power = action === "safety" ? 210 : 420;
        cue.vx = Math.cos(angle) * power;
        cue.vy = Math.sin(angle) * power;
        spawnImpactEffects(effects, cue.x, cue.y, Math.cos(angle), Math.sin(angle), {
          color: success ? "#ffc857" : "#f87171", intensity: 1.25, label: success ? "精準擊球!" : "偏出!"
        });
      }
      return;
    }
    ball.vx = dir * (success ? 390 : 210);
    ball.vy = (Math.random() - 0.5) * 180;
    ball.vz = action === "lob" || action === "clear" || action === "three" || action === "approach" ? 220 : 120;
    ball.spin = success ? dir * 1.9 : 0;
    spawnImpactEffects(effects, ball.x, ball.y, dir, 0, {
      color: success ? "#ffc857" : "#f87171", intensity: 1.3, label: success ? "漂亮!" : "失誤"
    });
  }


  function step(dt, state, playersState) {
    if (!dt) return;
    elapsed += dt;
    syncAthletes(playersState, state);
    updateAthletes(dt, state);
    if (scene === "billiards") stepBilliards(dt);
    else stepCourtBall(dt);
    updateImpactEffects(effects, dt);
  }

  function renderOverlay(ctx, state, playersState, choicesState, debugCollision = false) {
    syncAthletes(playersState, state);

    // 繪製場上 2D 球員模型（若非撞球則直接站在場內，撞球則站在球桌兩側）
    for (const player of Object.values(playersState ?? {})) {
      const a = athletes.get(player.uid);
      if (!a) continue;
      const char = choicesState?.[player.uid]?.characterId
        ? profile.getCharacter(choicesState[player.uid].characterId)
        : null;
      const ax = scene === "billiards" ? (a.team === "blue" ? 28 : W - 28) : a.x;
      const ay = scene === "billiards" ? a.homeY : a.y;
      drawAthlete2D(ctx, {
        x: ax, y: ay, character: char, team: a.team, sport,
        facing: a.facing, scale: scene === "billiards" ? 0.72 : (a.isActive ? 0.94 : 0.8),
        movePhase: a.phase, swingPhase: a.swing, elevation: a.elevation,
        spReady: (state[a.team === "blue" ? "spBlue" : "spRed"] ?? 0) >= 100,
        isActive: a.isActive, label: player.name, hitFlash: a.flash
      });
    }

    // 繪製 2D 球體（撞球多球 vs 其他運動單球）
    if (scene === "billiards") {
      for (const b of poolBalls) {
        if (b.pocketed) continue;
        drawBall2D(ctx, {
          x: b.x, y: b.y, r: b.r, sport: "billiards",
          vx: b.vx, vy: b.vy, z: 2, number: b.number, color: b.color
        });
      }
    } else {
      drawMotionTrail(ctx, trail, profile.colors.accent, ball.r);
      drawBall2D(ctx, {
        x: ball.x, y: ball.y, r: ball.r, sport,
        vx: ball.vx, vy: ball.vy, z: ball.z, spin: ball.spin,
        spinAngle: ball.spinAngle, squash: ball.squash
      });
    }

    drawImpactFX(ctx, effects);

    // 頂部精簡半透明 HUD，避免遮蔽中央 2D 碰撞場景
    ctx.save();
    ctx.fillStyle = "rgba(8,13,25,0.82)";
    roundedRectPath(ctx, 130, 8, W - 260, 56, 12);
    ctx.fill();
    ctx.strokeStyle = "rgba(255,255,255,0.18)";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffc857"; ctx.font = "800 13px system-ui";
    ctx.fillText(profile.title, W / 2, 23);
    ctx.fillStyle = "#f8fafc"; ctx.font = "700 15px system-ui";
    ctx.fillText(state.prompt || profile.prompts[0].text, W / 2, 46, W - 290);

    ctx.font = "900 26px system-ui";
    ctx.fillStyle = "#54a1ff"; ctx.fillText(String(state.scoreBlue ?? 0), 165, 36);
    ctx.fillStyle = "#ff7272"; ctx.fillText(String(state.scoreRed ?? 0), W - 165, 36);

    if (state.lastResult) {
      ctx.fillStyle = "rgba(8,13,25,0.78)";
      roundedRectPath(ctx, W / 2 - 150, H - 40, 300, 28, 10);
      ctx.fill();
      ctx.font = "bold 13px system-ui"; ctx.fillStyle = profile.colors.accent;
      ctx.fillText(state.lastResult, W / 2, H - 26, 280);
    }
    ctx.restore();

    if (debugCollision) {
      const circles = scene === "billiards"
        ? poolBalls.filter((b) => !b.pocketed).map((b) => ({ x: b.x, y: b.y, r: b.r, color: "#facc15" }))
        : [{ x: ball.x, y: ball.y, r: ball.r, color: "#facc15" }, ...rims.map((r) => ({ ...r, color: "#fb923c" }))];
      const vectors = scene === "billiards"
        ? poolBalls.filter((b) => !b.pocketed && Math.hypot(b.vx, b.vy) > 10).map((b) => ({ x: b.x, y: b.y, dx: b.vx * 0.16, dy: b.vy * 0.16, color: "#38bdf8" }))
        : [{ x: ball.x, y: ball.y, dx: ball.vx * 0.16, dy: ball.vy * 0.16, color: "#38bdf8" }];
      drawCollisionDebugOverlay(ctx, {
        capsules: getActiveCapsules(),
        circles,
        vectors,
        bounds,
        lastHit
      });
    }
  }

  return { step, triggerAction, renderOverlay };
}

