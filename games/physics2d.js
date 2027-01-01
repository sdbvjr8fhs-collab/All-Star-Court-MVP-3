// 共用 2D 物理與連續碰撞偵測（CCD）模組
// 支援：掃掠圓 vs 膠囊（防高速穿透）、精準法線反彈、旋轉 Magnus 效應、彈性圓球碰撞與子步進模擬。

export const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function normalize(x, y, fallbackX = 1, fallbackY = 0) {
  const len = Math.hypot(x, y);
  if (len < 1e-8) return { x: fallbackX, y: fallbackY, length: 0 };
  return { x: x / len, y: y / len, length: len };
}

export function dot(ax, ay, bx, by) {
  return ax * bx + ay * by;
}

export function closestPointOnSegment(px, py, ax, ay, bx, by) {
  const abx = bx - ax;
  const aby = by - ay;
  const abLenSq = abx * abx + aby * aby;
  if (abLenSq < 1e-9) return { x: ax, y: ay, t: 0 };
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / abLenSq, 0, 1);
  return { x: ax + abx * t, y: ay + aby * t, t };
}

/**
 * 掃掠圓球對單一線段膠囊（垂直球拍或斜向障礙）的連續碰撞偵測。
 * 使用分段掃描 + 二分逼近搭配解析法線，保證高速移動時不會穿透。
 */
export function sweepCircleCapsule(cx, cy, dx, dy, ballR, capsule, samples = 8) {
  const { ax, ay, bx, by, radius: capR } = capsule;
  const combinedR = ballR + capR;
  const combinedRSq = combinedR * combinedR;

  const evalDistSq = (t) => {
    const px = cx + dx * t;
    const py = cy + dy * t;
    const cp = closestPointOnSegment(px, py, ax, ay, bx, by);
    const ox = px - cp.x;
    const oy = py - cp.y;
    return { distSq: ox * ox + oy * oy, ox, oy, cp, px, py };
  };

  const start = evalDistSq(0);
  if (start.distSq <= combinedRSq) {
    const n = normalize(start.ox, start.oy, dx <= 0 ? 1 : -1, 0);
    if (dot(dx, dy, n.x, n.y) < 0) {
      return {
        hit: true, t: 0,
        x: start.cp.x + n.x * combinedR,
        y: start.cp.y + n.y * combinedR,
        contactX: start.cp.x + n.x * capR,
        contactY: start.cp.y + n.y * capR,
        nx: n.x, ny: n.y, segT: start.cp.t,
        penetration: Math.max(0, combinedR - Math.sqrt(start.distSq))
      };
    }
    return { hit: false };
  }

  let prevT = 0;
  let hitInterval = null;
  const moveLen = Math.hypot(dx, dy);
  const dynamicSamples = Math.max(samples, Math.ceil(moveLen / Math.max(2, combinedR * 0.45)));

  for (let i = 1; i <= dynamicSamples; i += 1) {
    const t = i / dynamicSamples;
    if (evalDistSq(t).distSq <= combinedRSq) {
      hitInterval = [prevT, t];
      break;
    }
    prevT = t;
  }
  if (!hitInterval) return { hit: false };

  let [lo, hi] = hitInterval;
  let best = evalDistSq(hi);
  for (let iter = 0; iter < 12; iter += 1) {
    const mid = (lo + hi) * 0.5;
    const res = evalDistSq(mid);
    if (res.distSq <= combinedRSq) { hi = mid; best = res; }
    else lo = mid;
  }

  const n = normalize(best.ox, best.oy, dx <= 0 ? 1 : -1, 0);
  if (dot(dx, dy, n.x, n.y) >= 0) return { hit: false };

  return {
    hit: true, t: hi,
    x: best.cp.x + n.x * combinedR,
    y: best.cp.y + n.y * combinedR,
    contactX: best.cp.x + n.x * capR,
    contactY: best.cp.y + n.y * capR,
    nx: n.x, ny: n.y, segT: best.cp.t, penetration: 0
  };
}

/**
 * 掃掠圓球對軸對齊矩形邊界（球場四壁／桌面上下邊緣）的連續碰撞偵測。
 */
export function sweepCircleBounds(cx, cy, dx, dy, r, bounds) {
  let best = null;
  const consider = (t, nx, ny, x, y, side) => {
    if (t < 0 || t > 1) return;
    if (!best || t < best.t) best = { hit: true, t, nx, ny, x, y, side };
  };

  if (bounds.top !== undefined && dy < 0 && cy - r + dy <= bounds.top) {
    const minY = bounds.top + r;
    const t = cy <= minY ? 0 : (minY - cy) / dy;
    consider(t, 0, 1, cx + dx * clamp(t, 0, 1), minY, "top");
  }
  if (bounds.bottom !== undefined && dy > 0 && cy + r + dy >= bounds.bottom) {
    const maxY = bounds.bottom - r;
    const t = cy >= maxY ? 0 : (maxY - cy) / dy;
    consider(t, 0, -1, cx + dx * clamp(t, 0, 1), maxY, "bottom");
  }
  if (bounds.left !== undefined && dx < 0 && cx - r + dx <= bounds.left) {
    const minX = bounds.left + r;
    const t = cx <= minX ? 0 : (minX - cx) / dx;
    consider(t, 1, 0, minX, cy + dy * clamp(t, 0, 1), "left");
  }
  if (bounds.right !== undefined && dx > 0 && cx + r + dx >= bounds.right) {
    const maxX = bounds.right - r;
    const t = cx >= maxX ? 0 : (maxX - cx) / dx;
    consider(t, -1, 0, maxX, cy + dy * clamp(t, 0, 1), "right");
  }
  return best ?? { hit: false };
}

/**
 * 靜態／移動圓球與圓柱體的彈性碰撞（用於撞球多球互撞、籃框／門柱反彈、球員碰撞）。
 */
export function resolveCircleCircle(a, b, { restitution = 0.94, friction = 0.08, massA = 1, massB = 1 } = {}) {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const distSq = rx * rx + ry * ry;
  const minDist = a.r + b.r;
  if (distSq >= minDist * minDist) return { hit: false };

  const dist = Math.sqrt(distSq);
  const n = dist > 1e-6 ? { x: rx / dist, y: ry / dist } : { x: 1, y: 0 };
  const overlap = minDist - dist;

  const invMassA = massA === Infinity ? 0 : 1 / massA;
  const invMassB = massB === Infinity ? 0 : 1 / massB;
  const invMassSum = invMassA + invMassB;
  if (invMassSum <= 0) return { hit: false };

  const sepA = overlap * (invMassA / invMassSum);
  const sepB = overlap * (invMassB / invMassSum);
  a.x -= n.x * sepA;
  a.y -= n.y * sepA;
  b.x += n.x * sepB;
  b.y += n.y * sepB;

  const rvx = (b.vx ?? 0) - (a.vx ?? 0);
  const rvy = (b.vy ?? 0) - (a.vy ?? 0);
  const velAlongNormal = dot(rvx, rvy, n.x, n.y);
  if (velAlongNormal > 0) return { hit: false };

  const j = (-(1 + restitution) * velAlongNormal) / invMassSum;
  const ix = j * n.x;
  const iy = j * n.y;
  if (invMassA > 0) {
    a.vx -= ix * invMassA;
    a.vy -= iy * invMassA;
  }
  if (invMassB > 0) {
    b.vx += ix * invMassB;
    b.vy += iy * invMassB;
  }

  const tx = -n.y;
  const ty = n.x;
  const velAlongTangent = dot(rvx, rvy, tx, ty);
  const jt = (-velAlongTangent * friction) / invMassSum;
  if (invMassA > 0) {
    a.vx -= tx * jt * invMassA;
    a.vy -= ty * jt * invMassA;
  }
  if (invMassB > 0) {
    b.vx += tx * jt * invMassB;
    b.vy += ty * jt * invMassB;
  }

  return {
    hit: true,
    x: a.x + n.x * a.r,
    y: a.y + n.y * a.r,
    nx: n.x,
    ny: n.y,
    speed: Math.abs(velAlongNormal)
  };
}

/**
 * 計算球體擊中垂直膠囊球拍後的反彈向量、速度增益與旋轉值。
 */
export function computePaddleReflection({
  ballVX,
  ballVY,
  ballSpin = 0,
  hit,
  paddleCenterY,
  paddleHalfH,
  paddleVY = 0,
  minSpeed = 260,
  maxSpeed = 680,
  speedGain = 1.045,
  powerBonus = 0,
  controlFactor = 1,
  maxAngleRad = 0.92
}) {
  const relOffset = clamp((hit.y - paddleCenterY) / Math.max(1, paddleHalfH), -1, 1);
  const isBlueSide = hit.nx >= 0;
  const outDirX = isBlueSide ? 1 : -1;

  const currentSpeed = Math.hypot(ballVX, ballVY);
  const sweetSpot = 1 - Math.abs(relOffset) * 0.55;
  const boostMult = speedGain + powerBonus * 0.06 + sweetSpot * 0.03;
  const nextSpeed = clamp(Math.max(minSpeed, currentSpeed * boostMult), minSpeed, maxSpeed);

  const normalAngle = Math.atan2(hit.ny, Math.abs(hit.nx));
  const paddleTilt = relOffset * maxAngleRad * 0.72 + normalAngle * 0.28;
  const spinCarry = clamp((paddleVY / 520) * 1.45 + relOffset * 0.65, -2.4, 2.4);
  const nextSpin = clamp(ballSpin * 0.22 + spinCarry * controlFactor, -3.2, 3.2);

  let vx = outDirX * Math.cos(paddleTilt) * nextSpeed;
  let vy = Math.sin(paddleTilt) * nextSpeed + paddleVY * 0.28 - ballSpin * 28;

  const minVX = Math.max(185, nextSpeed * 0.62);
  if (Math.abs(vx) < minVX) {
    vx = outDirX * minVX;
  }
  const finalSpeed = Math.hypot(vx, vy);
  if (finalSpeed > maxSpeed) {
    const scale = maxSpeed / finalSpeed;
    vx *= scale;
    vy *= scale;
  }

  return {
    vx,
    vy: clamp(vy, -560, 560),
    spin: nextSpin,
    speed: Math.hypot(vx, vy),
    sweetSpot
  };
}


/**
 * 套用馬格努斯效應（旋轉弧線）與空氣阻力。
 */
export function applySpinAndDrag(body, dt, { drag = 0, magnus = 32, spinDecay = 0.45 } = {}) {
  if (magnus && body.spin) {
    const speed = Math.hypot(body.vx, body.vy);
    if (speed > 20) {
      const nx = -body.vy / speed;
      const ny = body.vx / speed;
      const accel = body.spin * magnus;
      body.vx += nx * accel * dt;
      body.vy += ny * accel * dt;
    }
    body.spin *= Math.max(0, 1 - spinDecay * dt);
  }
  if (drag > 0) {
    const factor = Math.max(0, 1 - drag * dt);
    body.vx *= factor;
    body.vy *= factor;
  }
}

/**
 * 以精準時間比例（TOI）推動球體並處理球拍膠囊與邊界的連續碰撞。
 * 會在單幀內多次迭代剩餘時間，徹底解決高速穿透與角落抖動。
 */
export function stepBallCCD(ball, capsules, bounds, dt, {
  wallRestitution = 1.0,
  wallSpinGrip = 0.35,
  onPaddleHit = null,
  onWallHit = null,
  maxIterations = 4
} = {}) {
  let remaining = dt;
  const events = [];
  let iterations = 0;

  while (remaining > 1e-6 && iterations < maxIterations) {
    iterations += 1;
    const dx = ball.vx * remaining;
    const dy = ball.vy * remaining;

    let earliest = null;
    for (const cap of capsules) {
      const res = sweepCircleCapsule(ball.x, ball.y, dx, dy, ball.r, cap);
      if (res.hit && (!earliest || res.t < earliest.t)) {
        earliest = { kind: "capsule", cap, hit: res, t: res.t };
      }
    }

    const wallRes = sweepCircleBounds(ball.x, ball.y, dx, dy, ball.r, bounds);
    if (wallRes.hit && (!earliest || wallRes.t < earliest.t)) {
      earliest = { kind: "wall", hit: wallRes, t: wallRes.t };
    }

    if (!earliest) {
      ball.x += dx;
      ball.y += dy;
      break;
    }

    ball.x = earliest.hit.x;
    ball.y = earliest.hit.y;

    if (earliest.kind === "capsule") {
      const { cap, hit } = earliest;
      const custom = onPaddleHit?.(ball, cap, hit);
      if (custom) {
        ball.vx = custom.vx;
        ball.vy = custom.vy;
        if (custom.spin !== undefined) ball.spin = custom.spin;
      } else {
        const vn = dot(ball.vx, ball.vy, hit.nx, hit.ny);
        if (vn < 0) {
          ball.vx -= (1 + wallRestitution) * vn * hit.nx;
          ball.vy -= (1 + wallRestitution) * vn * hit.ny;
        }
      }
      ball.x += hit.nx * 0.6;
      ball.y += hit.ny * 0.6;
      events.push({
        type: "paddle",
        id: cap.id,
        team: cap.team,
        x: hit.contactX,
        y: hit.contactY,
        nx: hit.nx,
        ny: hit.ny,
        speed: Math.hypot(ball.vx, ball.vy),
        sweetSpot: custom?.sweetSpot ?? 0.5
      });
    } else {
      const { hit } = earliest;
      const vn = dot(ball.vx, ball.vy, hit.nx, hit.ny);
      if (vn < 0) {
        ball.vx -= (1 + wallRestitution) * vn * hit.nx;
        ball.vy -= (1 + wallRestitution) * vn * hit.ny;
      }
      if (wallSpinGrip && ball.spin) {
        if (hit.side === "top" || hit.side === "bottom") {
          ball.vx += ball.spin * 14 * wallSpinGrip;
          ball.spin *= 0.82;
        } else {
          ball.vy += ball.spin * 14 * wallSpinGrip;
          ball.spin *= 0.82;
        }
      }
      ball.x += hit.nx * 0.25;
      ball.y += hit.ny * 0.25;
      const event = {
        type: "wall",
        side: hit.side,
        x: ball.x - hit.nx * ball.r,
        y: ball.y - hit.ny * ball.r,
        nx: hit.nx,
        ny: hit.ny,
        speed: Math.hypot(ball.vx, ball.vy)
      };
      onWallHit?.(ball, event);
      events.push(event);
    }

    remaining *= Math.max(0, 1 - earliest.t);
  }

  return events;
}

