// 共用 2D 角色模型、球具、球體與碰撞視覺回饋繪製模組
// 純 Canvas 2D / SVG 向量繪製，無外部圖片依賴，支援高 DPI 與即時動畫。

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

export function roundedRectPath(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

export function drawMotionTrail(ctx, trail, color = "#fff4c4", baseRadius = 8) {
  if (!trail || trail.length < 2) return;
  ctx.save();
  for (let i = 0; i < trail.length - 1; i += 1) {
    const p = trail[i];
    const ratio = (i + 1) / trail.length;
    ctx.globalAlpha = ratio * 0.36;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.5, baseRadius * ratio * 0.88), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function drawImpactFX(ctx, effects) {
  if (!effects || !effects.length) return;
  ctx.save();
  for (const fx of effects) {
    const t = clamp(fx.age / fx.life, 0, 1);
    const alpha = 1 - t;
    if (fx.kind === "ring") {
      ctx.globalAlpha = alpha * 0.85;
      ctx.strokeStyle = fx.color;
      ctx.lineWidth = Math.max(1, (1 - t) * (fx.width ?? 3.5));
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r0 + (fx.r1 - fx.r0) * t, 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.kind === "spark") {
      ctx.globalAlpha = alpha;
      ctx.fillStyle = fx.color;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, Math.max(0.8, fx.size * (1 - t * 0.65)), 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === "text") {
      ctx.globalAlpha = alpha;
      ctx.font = `900 ${fx.size ?? 13}px system-ui`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3;
      ctx.strokeStyle = "rgba(8,13,25,0.85)";
      ctx.strokeText(fx.text, fx.x, fx.y);
      ctx.fillStyle = fx.color;
      ctx.fillText(fx.text, fx.x, fx.y);
    }
  }
  ctx.restore();
}

export function spawnImpactEffects(effects, x, y, nx = 1, ny = 0, {
  color = "#ffc857", intensity = 1, label = "", maxEffects = 90
} = {}) {
  effects.push({
    kind: "ring", x, y, r0: 6, r1: 28 + intensity * 16,
    age: 0, life: 0.28 + intensity * 0.08, color, width: 3.5
  });
  const count = Math.round(5 + intensity * 7);
  const baseAngle = Math.atan2(ny, nx);
  for (let i = 0; i < count; i += 1) {
    const angle = baseAngle + (Math.random() - 0.5) * 1.9;
    const speed = (65 + Math.random() * 145) * (0.7 + intensity * 0.45);
    effects.push({
      kind: "spark", x, y,
      vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
      size: 2.2 + Math.random() * 2.4,
      age: 0, life: 0.2 + Math.random() * 0.18,
      color: i % 2 === 0 ? color : "#ffffff"
    });
  }
  if (label) {
    effects.push({
      kind: "text", x, y: y - 18, vx: nx * 18, vy: -38,
      text: label, color, size: 12, age: 0, life: 0.55
    });
  }
  if (effects.length > maxEffects) effects.splice(0, effects.length - maxEffects);
}

export function updateImpactEffects(effects, dt) {
  for (let i = effects.length - 1; i >= 0; i -= 1) {
    const fx = effects[i];
    fx.age += dt;
    if (fx.age >= fx.life) { effects.splice(i, 1); continue; }
    if (fx.vx) fx.x += fx.vx * dt;
    if (fx.vy) fx.y += fx.vy * dt;
    if (fx.kind === "spark") {
      fx.vx *= Math.max(0, 1 - 4.2 * dt);
      fx.vy *= Math.max(0, 1 - 4.2 * dt);
    }
  }
}

export function drawPaddle2D(ctx, {
  x, y, w = 14, h = 82, team = "blue", recoil = 0, hitFlash = 0, spReady = false, tilt = 0
}) {
  const isBlue = team === "blue";
  const dir = isBlue ? 1 : -1;
  const rx = x + (isBlue ? -recoil : recoil);
  const rubberColor = isBlue ? "#3c8dff" : "#ff5a5a";
  const darkEdge = isBlue ? "#1b4f9c" : "#9c2020";

  ctx.save();
  ctx.translate(rx, y);
  ctx.rotate(tilt);

  ctx.fillStyle = "rgba(0,0,0,0.34)";
  roundedRectPath(ctx, -w / 2 + dir * 4, -h / 2 + 6, w, h, w / 2);
  ctx.fill();

  if (spReady) { ctx.shadowColor = "#ffc857"; ctx.shadowBlur = 18; }
  else if (hitFlash > 0) { ctx.shadowColor = "#ffffff"; ctx.shadowBlur = 14 * hitFlash; }

  const handleW = 14, handleH = 11;
  ctx.fillStyle = "#c89660";
  ctx.strokeStyle = "#6e4720";
  ctx.lineWidth = 1.5;
  roundedRectPath(ctx, isBlue ? -w / 2 - handleW + 2 : w / 2 - 2, -handleH / 2, handleW, handleH, 4);
  ctx.fill(); ctx.stroke();

  const grad = ctx.createLinearGradient(-w / 2, -h / 2, w / 2, h / 2);
  grad.addColorStop(0, hitFlash > 0.2 ? "#ffffff" : rubberColor);
  grad.addColorStop(1, hitFlash > 0.2 ? rubberColor : darkEdge);
  ctx.fillStyle = grad;
  roundedRectPath(ctx, -w / 2, -h / 2, w, h, w / 2);
  ctx.fill();

  ctx.shadowBlur = 0;
  ctx.lineWidth = spReady ? 2.5 : 1.6;
  ctx.strokeStyle = spReady ? "#ffc857" : "rgba(255,255,255,0.88)";
  ctx.stroke();

  ctx.fillStyle = "rgba(255,255,255,0.38)";
  roundedRectPath(ctx, -w * 0.16, -h * 0.28, w * 0.32, h * 0.56, 3);
  ctx.fill();

  ctx.strokeStyle = isBlue ? "#9ad1ff" : "#ffb0b0";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(dir * (w / 2 - 2), -h * 0.3);
  ctx.lineTo(dir * (w / 2 - 2), h * 0.3);
  ctx.stroke();
  ctx.restore();
}

/**
 * 繪製 2D 運動員角色模型（俯視／2.5D 風格，含動態跨步、轉身、揮拍／持具與 SP 氣場）
 */
export function drawAthlete2D(ctx, {
  x, y, character, team = "blue", sport = "tableTennis",
  facing = 0, scale = 1, movePhase = 0, swingPhase = 0,
  elevation = 0, spReady = false, isActive = true, label = "", hitFlash = 0
}) {
  const color = character?.avatar?.color ?? (team === "blue" ? "#3b82f6" : "#ef4444");
  const accent = character?.avatar?.accent ?? "#ffc857";
  const number = character?.avatar?.number ?? "";
  const initials = character?.avatar?.initials ?? "";
  const teamGlow = team === "blue" ? "#54a1ff" : "#ff7272";

  ctx.save();
  ctx.translate(x, y);

  ctx.fillStyle = "rgba(0,0,0,0.32)";
  ctx.beginPath();
  ctx.ellipse(2, 10 + elevation * 0.2, 20 * scale, 11 * scale, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(0, -elevation);
  ctx.scale(scale, scale);

  ctx.beginPath();
  ctx.arc(0, 0, isActive ? 25 : 21, 0, Math.PI * 2);
  ctx.strokeStyle = spReady ? "#ffc857" : (isActive ? teamGlow : "rgba(255,255,255,0.28)");
  ctx.lineWidth = spReady ? 3.5 : (isActive ? 2.4 : 1.4);
  if (spReady) { ctx.shadowColor = "#ffc857"; ctx.shadowBlur = 16; }
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.save();
  ctx.rotate(facing);

  const stride = Math.sin(movePhase) * 6.5;
  ctx.fillStyle = "#1f2937";
  roundedRectPath(ctx, stride - 5, -13, 12, 6, 3); ctx.fill();
  roundedRectPath(ctx, -stride - 5, 7, 12, 6, 3); ctx.fill();
  ctx.fillStyle = "#f8fafc";
  ctx.fillRect(stride + 2, -12, 3, 4);
  ctx.fillRect(-stride + 2, 8, 3, 4);

  const swingAngle = Math.sin(swingPhase * Math.PI) * 1.15 - (swingPhase > 0 ? 0.35 : 0);

  ctx.save();
  ctx.translate(2, -14);
  ctx.rotate(-0.35 - swingAngle * 0.25);
  ctx.fillStyle = "#f0c8a0";
  ctx.beginPath(); ctx.ellipse(9, 0, 7, 4, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.translate(3, 14);
  ctx.rotate(0.28 + swingAngle);
  ctx.fillStyle = "#f0c8a0";
  ctx.beginPath(); ctx.ellipse(10, 0, 8, 4.2, 0, 0, Math.PI * 2); ctx.fill();

  if (sport === "tennis") {
    ctx.strokeStyle = "#f8fafc"; ctx.lineWidth = 2.2;
    ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(24, 0); ctx.stroke();
    ctx.strokeStyle = accent; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.ellipse(32, 0, 9.5, 6.5, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = "rgba(255,255,255,0.2)"; ctx.fill();
  } else if (sport === "pickleball") {
    ctx.fillStyle = "#d97706"; ctx.fillRect(15, -2, 7, 4);
    ctx.fillStyle = accent; roundedRectPath(ctx, 21, -6.5, 13, 13, 3.5); ctx.fill();
    ctx.strokeStyle = "#0f172a"; ctx.lineWidth = 1.2; ctx.stroke();
  } else if (sport === "badminton") {
    ctx.strokeStyle = "#e2e8f0"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(15, 0); ctx.lineTo(28, 0); ctx.stroke();
    ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.ellipse(35, 0, 7.5, 5.2, 0, 0, Math.PI * 2); ctx.stroke();
  } else if (sport === "baseball") {
    ctx.fillStyle = "#b45309"; ctx.strokeStyle = "#78350f"; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(14, -2); ctx.lineTo(36, -4.5); ctx.lineTo(36, 4.5); ctx.lineTo(14, 2);
    ctx.closePath(); ctx.fill(); ctx.stroke();
  } else if (sport === "golf") {
    ctx.strokeStyle = "#cbd5e1"; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(32, 6); ctx.stroke();
    ctx.fillStyle = "#475569"; roundedRectPath(ctx, 30, 3, 7, 5, 2); ctx.fill();
  } else if (sport === "billiards") {
    ctx.strokeStyle = "#d6a46c"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(-2, 0); ctx.lineTo(38, 0); ctx.stroke();
    ctx.strokeStyle = "#38bdf8"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.moveTo(36, 0); ctx.lineTo(39, 0); ctx.stroke();
  } else if (sport === "tableTennis") {
    ctx.fillStyle = "#b87a44"; ctx.fillRect(15, -2, 6, 4);
    ctx.fillStyle = team === "blue" ? "#3b82f6" : "#ef4444";
    ctx.beginPath(); ctx.ellipse(24, 0, 7, 6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.2; ctx.stroke();
  }
  ctx.restore();

  ctx.fillStyle = hitFlash > 0.2 ? "#fff" : color;
  roundedRectPath(ctx, -10, -15, 20, 30, 9); ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 1.8; ctx.stroke();
  ctx.fillStyle = "rgba(255,255,255,0.22)";
  roundedRectPath(ctx, -6, -13, 12, 5, 2); ctx.fill();
  roundedRectPath(ctx, -6, 8, 12, 5, 2); ctx.fill();

  ctx.fillStyle = "#f2cfb0";
  ctx.beginPath(); ctx.arc(1, 0, 9.2, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#1e293b";
  ctx.beginPath(); ctx.arc(-1.8, 0, 8.8, Math.PI * 0.45, Math.PI * 1.55); ctx.fill();
  ctx.strokeStyle = accent; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.arc(1, 0, 8.8, -0.7, 0.7); ctx.stroke();
  ctx.restore();

  if (number || initials) {
    ctx.fillStyle = "rgba(15,23,42,0.82)";
    roundedRectPath(ctx, -11, 14, 22, 12, 4); ctx.fill();
    ctx.fillStyle = "#fff"; ctx.font = "bold 8.5px system-ui";
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(number ? `#${number}` : initials, 0, 20);
  }
  ctx.restore();

  if (label) {
    ctx.save();
    ctx.font = "bold 10.5px system-ui";
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ctx.fillStyle = "rgba(8,13,25,0.72)";
    const textW = Math.min(92, ctx.measureText(label).width + 10);
    roundedRectPath(ctx, x - textW / 2, y + 29 * scale, textW, 15, 5); ctx.fill();
    ctx.fillStyle = "#f8fafc";
    ctx.fillText(label.slice(0, 10), x, y + 31.5 * scale, 84);
    ctx.restore();
  }
}


/**
 * 繪製各運動 2D 立體球體／羽球（含地面陰影、擠壓變形、旋轉接縫與高光）
 */
export function drawBall2D(ctx, {
  x, y, r = 9, sport = "tableTennis", vx = 0, vy = 0,
  z = 0, spin = 0, spinAngle = 0, squash = 0, number = null, color = null
}) {
  const speed = Math.hypot(vx, vy);
  const moveAngle = speed > 5 ? Math.atan2(vy, vx) : 0;

  ctx.save();
  const shadowScale = clamp(1 - z / 90, 0.45, 1);
  ctx.fillStyle = `rgba(0,0,0,${(0.32 * shadowScale).toFixed(2)})`;
  ctx.beginPath();
  ctx.ellipse(x + 3 + z * 0.25, y + 5 + z * 0.35, r * shadowScale * 1.05, r * shadowScale * 0.72, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.translate(x, y - z);
  const scaleFactor = 1 + clamp(z / 110, 0, 0.42);
  ctx.scale(scaleFactor, scaleFactor);

  if (squash > 0.01 || speed > 360) {
    const stretch = clamp(squash * 0.28 + Math.max(0, speed - 360) / 2400, 0, 0.32);
    ctx.rotate(moveAngle);
    ctx.scale(1 + stretch, 1 - stretch * 0.75);
    ctx.rotate(-moveAngle);
  }

  if (Math.abs(spin) > 1.2) {
    ctx.shadowColor = spin > 0 ? "#60a5fa" : "#fb7185";
    ctx.shadowBlur = Math.min(18, Math.abs(spin) * 6);
  }

  if (sport === "badminton") {
    ctx.rotate(moveAngle + Math.PI);
    ctx.fillStyle = "rgba(255,255,255,0.92)";
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.55); ctx.lineTo(r * 1.8, -r * 1.05);
    ctx.lineTo(r * 1.8, r * 1.05); ctx.lineTo(0, r * 0.55);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "rgba(148,163,184,0.85)"; ctx.lineWidth = 1;
    for (const fy of [-0.6, 0, 0.6]) {
      ctx.beginPath(); ctx.moveTo(0, fy * r * 0.5); ctx.lineTo(r * 1.75, fy * r * 0.95); ctx.stroke();
    }
    ctx.fillStyle = "#f59e0b";
    ctx.beginPath(); ctx.arc(-r * 0.1, 0, r * 0.62, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(-r * 0.35, -r * 0.15, r * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    return;
  }

  const baseColor = color ?? (
    sport === "tableTennis" ? "#fff5cc" :
    sport === "tennis" ? "#d9f94b" :
    sport === "pickleball" ? "#c4f542" :
    sport === "basketball" ? "#f97316" :
    sport === "volleyball" ? "#f8fafc" :
    sport === "football" ? "#ffffff" :
    sport === "baseball" ? "#f8fafc" :
    sport === "golf" ? "#f1f5f9" : "#ffffff"
  );

  const grad = ctx.createRadialGradient(-r * 0.32, -r * 0.34, r * 0.12, 0, 0, r);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.55, baseColor);
  grad.addColorStop(1, sport === "basketball" ? "#9a3412" : "rgba(30,41,59,0.45)");
  ctx.fillStyle = grad;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  ctx.shadowBlur = 0;

  ctx.save();
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.clip();
  ctx.rotate(spinAngle);

  if (sport === "tableTennis") {
    ctx.strokeStyle = "rgba(217,119,6,0.45)"; ctx.lineWidth = 1.4;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, -0.5, 1.3); ctx.stroke();
    ctx.fillStyle = "rgba(234,88,12,0.55)";
    ctx.beginPath(); ctx.arc(r * 0.32, -r * 0.1, r * 0.16, 0, Math.PI * 2); ctx.fill();
  } else if (sport === "tennis") {
    ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.arc(-r * 0.75, 0, r * 0.75, -0.95, 0.95); ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.75, 0, r * 0.75, Math.PI - 0.95, Math.PI + 0.95); ctx.stroke();
  } else if (sport === "pickleball") {
    ctx.fillStyle = "rgba(22,101,52,0.6)";
    for (const [hx, hy] of [[-0.38, -0.2], [0.35, -0.25], [0, 0.32], [0.02, -0.46], [-0.3, 0.32], [0.38, 0.25]]) {
      ctx.beginPath(); ctx.arc(hx * r, hy * r, r * 0.13, 0, Math.PI * 2); ctx.fill();
    }
  } else if (sport === "basketball") {
    ctx.strokeStyle = "#1c1917"; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(-r, 0); ctx.lineTo(r, 0); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, -r); ctx.lineTo(0, r); ctx.stroke();
    ctx.beginPath(); ctx.arc(-r * 0.85, 0, r * 0.75, -1, 1); ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.85, 0, r * 0.75, Math.PI - 1, Math.PI + 1); ctx.stroke();
  } else if (sport === "football") {
    ctx.fillStyle = "#111827";
    ctx.beginPath();
    for (let i = 0; i < 5; i += 1) {
      const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
      const px = Math.cos(a) * r * 0.42, py = Math.sin(a) * r * 0.42;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#334155"; ctx.lineWidth = 1.2;
    for (let i = 0; i < 5; i += 1) {
      const a = (Math.PI * 2 * i) / 5 - Math.PI / 2;
      ctx.beginPath(); ctx.moveTo(Math.cos(a) * r * 0.42, Math.sin(a) * r * 0.42);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r); ctx.stroke();
    }
  } else if (sport === "volleyball") {
    ctx.strokeStyle = "#1d4ed8"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.78, -0.7, 0.9); ctx.stroke();
    ctx.strokeStyle = "#eab308"; ctx.lineWidth = 2.6;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.78, Math.PI - 0.7, Math.PI + 0.9); ctx.stroke();
  } else if (sport === "baseball") {
    ctx.strokeStyle = "#dc2626"; ctx.lineWidth = 1.4; ctx.setLineDash([2.5, 2.5]);
    ctx.beginPath(); ctx.arc(-r * 0.72, 0, r * 0.72, -1, 1); ctx.stroke();
    ctx.beginPath(); ctx.arc(r * 0.72, 0, r * 0.72, Math.PI - 1, Math.PI + 1); ctx.stroke();
    ctx.setLineDash([]);
  } else if (sport === "billiards" && number !== null) {
    ctx.fillStyle = "#fff";
    ctx.beginPath(); ctx.arc(0, 0, r * 0.46, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#111827";
    ctx.font = `bold ${Math.max(8, Math.round(r * 0.72))}px system-ui`;
    ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(number), 0, 0.5);
  }
  ctx.restore();

  ctx.fillStyle = "rgba(255,255,255,0.55)";
  ctx.beginPath(); ctx.arc(-r * 0.32, -r * 0.34, r * 0.24, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = "rgba(15,23,42,0.35)"; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.stroke();
  ctx.restore();
}


/**
 * 繪製 2D 碰撞偵測除錯疊層（膠囊體、圓形碰撞框、速度向量、法線與撞擊點）
 */
export function drawCollisionDebugOverlay(ctx, {
  capsules = [], circles = [], vectors = [], lastHit = null, bounds = null
} = {}) {
  ctx.save();

  if (bounds) {
    ctx.strokeStyle = "rgba(56,189,248,0.65)";
    ctx.lineWidth = 1.5;
    ctx.setLineDash([6, 5]);
    const left = bounds.left ?? 0, top = bounds.top ?? 0;
    const right = bounds.right ?? 800, bottom = bounds.bottom ?? 420;
    ctx.strokeRect(left, top, right - left, bottom - top);
    ctx.setLineDash([]);
  }

  for (const cap of capsules) {
    ctx.strokeStyle = "rgba(52,211,153,0.9)";
    ctx.fillStyle = "rgba(52,211,153,0.16)";
    ctx.lineWidth = 1.8;
    const x = Math.min(cap.ax, cap.bx) - cap.radius;
    const y = Math.min(cap.ay, cap.by) - cap.radius;
    const w = Math.abs(cap.bx - cap.ax) + cap.radius * 2;
    const h = Math.abs(cap.by - cap.ay) + cap.radius * 2;
    roundedRectPath(ctx, x, y, w, h, cap.radius);
    ctx.fill(); ctx.stroke();

    ctx.strokeStyle = "rgba(167,243,208,0.85)";
    ctx.beginPath(); ctx.moveTo(cap.ax, cap.ay); ctx.lineTo(cap.bx, cap.by); ctx.stroke();
  }

  for (const c of circles) {
    ctx.strokeStyle = c.color ?? "rgba(250,204,21,0.95)";
    ctx.fillStyle = "rgba(250,204,21,0.14)";
    ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  }

  for (const v of vectors) {
    const ex = v.x + v.dx, ey = v.y + v.dy;
    ctx.strokeStyle = v.color ?? "#f472b6";
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(v.x, v.y); ctx.lineTo(ex, ey); ctx.stroke();
    const angle = Math.atan2(v.dy, v.dx);
    ctx.fillStyle = v.color ?? "#f472b6";
    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(ex - Math.cos(angle - 0.5) * 7, ey - Math.sin(angle - 0.5) * 7);
    ctx.lineTo(ex - Math.cos(angle + 0.5) * 7, ey - Math.sin(angle + 0.5) * 7);
    ctx.closePath(); ctx.fill();
  }

  if (lastHit && lastHit.x !== undefined && Date.now() - (lastHit.at ?? 0) < 1600) {
    const { x, y, nx = 1, ny = 0, speed = 0, type = "hit" } = lastHit;
    ctx.fillStyle = "#ff4d6d";
    ctx.beginPath(); ctx.arc(x, y, 4.5, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = "#ff4d6d"; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + nx * 34, y + ny * 34); ctx.stroke();
    ctx.font = "bold 11px system-ui"; ctx.fillStyle = "#ffe066";
    ctx.textAlign = nx >= 0 ? "left" : "right"; ctx.textBaseline = "bottom";
    ctx.fillText(`CCD ${type} ${Math.round(speed)}px/s`, x + nx * 10, y - 8);
  }

  ctx.restore();
}


/**
 * 產生房間選角畫面專用的 2D 運動員 SVG 角色模型預覽
 */
export function buildCharacterModelSVG(player) {
  const ns = "http://www.w3.org/2000/svg";
  const el = (tag, attrs = {}) => {
    const node = document.createElementNS(ns, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  };
  const svg = el("svg", { viewBox: "0 0 96 108", role: "img", "aria-label": `${player.name} 二維角色模型` });
  const color = player.avatar?.color ?? "#3b82f6";
  const accent = player.avatar?.accent ?? "#ffc857";
  const num = player.avatar?.number ?? "1";
  const sport = player.sport ?? "tableTennis";

  svg.append(
    el("ellipse", { cx: 48, cy: 98, rx: 26, ry: 6, fill: "rgba(0,0,0,0.42)" }),
    el("circle", { cx: 48, cy: 54, r: 40, fill: `${color}22`, stroke: `${accent}88`, "stroke-width": 1.6, "stroke-dasharray": "4 3" })
  );

  svg.append(
    el("rect", { x: 35, y: 74, width: 9, height: 18, rx: 4, fill: "#1e293b" }),
    el("rect", { x: 52, y: 74, width: 9, height: 18, rx: 4, fill: "#1e293b" }),
    el("rect", { x: 33, y: 90, width: 13, height: 7, rx: 3.5, fill: "#f8fafc" }),
    el("rect", { x: 50, y: 90, width: 13, height: 7, rx: 3.5, fill: "#f8fafc" }),
    el("rect", { x: 35, y: 93, width: 9, height: 2, rx: 1, fill: accent }),
    el("rect", { x: 52, y: 93, width: 9, height: 2, rx: 1, fill: accent })
  );

  svg.append(
    el("rect", { x: 18, y: 42, width: 11, height: 24, rx: 5.5, fill: "#f0c8a0", transform: "rotate(14 23 44)" }),
    el("rect", { x: 67, y: 38, width: 11, height: 24, rx: 5.5, fill: "#f0c8a0", transform: "rotate(-22 72 42)" })
  );

  svg.append(
    el("path", { d: "M29 41 Q48 34 67 41 L64 70 L32 70 Z", fill: color, stroke: accent, "stroke-width": 1.8 }),
    el("rect", { x: 31, y: 68, width: 34, height: 13, rx: 4, fill: "#0f172a", stroke: `${accent}88`, "stroke-width": 1 }),
    el("path", { d: "M41 38 Q48 45 55 38", fill: "none", stroke: "#ffffff", "stroke-width": 2 })
  );

  const numText = el("text", { x: 48, y: 61, fill: "#ffffff", "font-size": 15, "font-weight": 900, "text-anchor": "middle", "font-family": "system-ui" });
  numText.textContent = num;
  svg.append(numText);

  svg.append(
    el("circle", { cx: 48, cy: 25, r: 13, fill: "#f2cfb0", stroke: "rgba(0,0,0,0.2)", "stroke-width": 1 }),
    el("path", { d: "M35 23 Q37 9 48 10 Q59 9 61 23 Q54 16 48 17 Q42 16 35 23 Z", fill: "#1e293b" }),
    el("rect", { x: 35, y: 19, width: 26, height: 3.5, rx: 1.75, fill: accent }),
    el("circle", { cx: 43.5, cy: 26.5, r: 1.6, fill: "#0f172a" }),
    el("circle", { cx: 52.5, cy: 26.5, r: 1.6, fill: "#0f172a" }),
    el("path", { d: "M44 31 Q48 34 52 31", fill: "none", stroke: "#9a3412", "stroke-width": 1.4, "stroke-linecap": "round" })
  );

  if (sport === "tableTennis" || sport === "pickleball") {
    svg.append(
      el("rect", { x: 74, y: 31, width: 4, height: 10, rx: 1.5, fill: "#b45309", transform: "rotate(-18 76 36)" }),
      el("ellipse", { cx: 80, cy: 24, rx: 8, ry: 9.5, fill: sport === "tableTennis" ? "#ef4444" : accent, stroke: "#fff", "stroke-width": 1.4, transform: "rotate(-18 80 24)" })
    );
  } else if (sport === "tennis" || sport === "badminton") {
    svg.append(
      el("line", { x1: 75, y1: 39, x2: 81, y2: 24, stroke: "#e2e8f0", "stroke-width": 2.2 }),
      el("ellipse", { cx: 83, cy: 17, rx: 7, ry: 9.5, fill: "rgba(255,255,255,0.22)", stroke: accent, "stroke-width": 2.2, transform: "rotate(18 83 17)" })
    );
  } else if (sport === "baseball") {
    svg.append(el("path", { d: "M73 39 L86 12 L90 14 L77 41 Z", fill: "#b45309", stroke: "#78350f", "stroke-width": 1 }));
  } else if (sport === "golf") {
    svg.append(
      el("line", { x1: 76, y1: 42, x2: 85, y2: 92, stroke: "#cbd5e1", "stroke-width": 2 }),
      el("rect", { x: 82, y: 89, width: 9, height: 4.5, rx: 2, fill: "#475569" })
    );
  } else if (sport === "billiards") {
    svg.append(
      el("line", { x1: 68, y1: 54, x2: 89, y2: 12, stroke: "#d6a46c", "stroke-width": 2.8 }),
      el("line", { x1: 88, y1: 14, x2: 90, y2: 10, stroke: "#38bdf8", "stroke-width": 2.8 })
    );
  } else {
    const bColor = sport === "basketball" ? "#f97316" : sport === "football" ? "#f8fafc" : "#facc15";
    svg.append(
      el("circle", { cx: 79, cy: 36, r: 8.5, fill: bColor, stroke: "#1e293b", "stroke-width": 1.3 }),
      el("path", { d: "M71 36 Q79 30 87 36", fill: "none", stroke: "#1e293b", "stroke-width": 1 })
    );
  }

  return svg;
}

