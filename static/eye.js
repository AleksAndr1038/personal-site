'use strict';

(() => {
  const canvas = document.getElementById('eye');
  if (!canvas) return;
  const ctx = canvas.getContext('2d', { alpha: false });
  if (!ctx) return;

  // Все интервалы в миллисекундах. События привязаны к холсту, шапка остаётся рабочей.
  const SLEEP_MS = 15000;
  const TURNS = 2;
  const CLICKS = 5, CLICK_WINDOW = 1700;
  const HOLD_DELAY = 400, ABSORB_MS = 2600;
  const SPIRAL_MS = 4200, GLITCH_MS = 3800;
  const TAU = Math.PI * 2, BG = '#050306', PUPIL = 0.135;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = x => Math.max(0, Math.min(1, x));
  const mix = (a, b, t) => a + (b - a) * t;
  function smooth(a, b, x) {
    const t = clamp((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  }
  const envelope = (t, duration, rise, fall) =>
    smooth(0, rise, t) * (1 - smooth(duration - fall, duration, t));

  let w, h, dpr, cx, cy, scale, grid, smallGrid, satellites;
  const pointer = { x: 0, y: 0, active: false };
  let gazeX = 0, gazeY = 0, near = 0, nerves = 0;
  let lastInput = performance.now(), lastFrame = 0, nextBlink = lastInput + 3500;
  let blinkAt = -Infinity, wokeAt = -Infinity, sleep = 0;
  let effect = '', started = 0, rotation = 1, returnFrom = 0;
  let press = null, turn = null, clicks = [];
  let frameId = 0, idleTimer = 0;
  canvas.style.touchAction = 'none';
  canvas.style.userSelect = 'none';
  canvas.style.webkitTouchCallout = 'none';

  function start(name, now) {
    effect = name;
    started = now;
    turn = null;
    clicks.length = 0;
    blinkAt = -Infinity;
    nextBlink = now + 3000;
  }

  // Угол суммируется со знаком. Переход через ±π не обрывает круг,
  // а движение вперёд-назад компенсируется и не включает гипноз.
  function trace(x, y, now) {
    if (effect) return;
    const dx = x - cx, dy = y - cy;
    if (dx * dx + dy * dy < (scale * 0.18) ** 2) {
      turn = null;
      return;
    }
    const a = Math.atan2(dy, dx);
    if (!turn || now - turn.time > 950 || now - turn.begin > 8000) {
      turn = { angle: a, cw: 0, ccw: 0, time: now, begin: now };
      return;
    }
    const delta = Math.atan2(Math.sin(a - turn.angle), Math.cos(a - turn.angle));
    turn.angle = a;
    turn.time = now;
    if (Math.abs(delta) > 1.5) {
      turn.cw = turn.ccw = 0;
      return;
    }
    turn.cw = Math.max(0, turn.cw + delta);
    turn.ccw = Math.max(0, turn.ccw - delta);
    if (Math.max(turn.cw, turn.ccw) >= TAU * (TURNS - 0.08)) {
      rotation = turn.cw > turn.ccw ? 1 : -1;
      start('spiral', now);
    }
  }

  function aim(e, now) {
    const x = e.clientX, y = e.clientY;
    if (sleep > 0.15) wokeAt = now;
    sleep = 0;
    const elapsed = now - lastInput;
    const distance = Math.hypot(x - pointer.x, y - pointer.y);
    if (pointer.active && elapsed < 125 && !motion.matches) {
      const excess = distance - Math.max(1, elapsed) * scale * 0.0016;
      nerves = clamp(nerves + Math.max(0, excess) / (scale * 0.88));
    }
    lastInput = now;
    pointer.x = x;
    pointer.y = y;
    pointer.active = true;
    requestDraw();
  }

  window.addEventListener('pointermove', e => {
    if (!e.isPrimary || (press && e.pointerId !== press.id)) return;
    const now = performance.now();
    aim(e, now);
    // На сенсорном экране рисование круга тоже начинается с нажатия.
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > press.slop) {
      press.moved = true;
    }
    trace(e.clientX, e.clientY, now);
  }, { passive: true });

  canvas.addEventListener('pointerdown', e => {
    if (!e.isPrimary || e.button !== 0 || press) return;
    const now = performance.now();
    aim(e, now);
    press = { id: e.pointerId, time: now, x: e.clientX, y: e.clientY,
      slop: e.pointerType === 'touch' ? 18 : 12, moved: false, used: !!effect };
    canvas.setPointerCapture(e.pointerId);
    if (e.pointerType === 'touch') trace(press.x, press.y, now);
    const x = (press.x - cx) / scale, y = (press.y - cy) / scale;
    if (!effect && Math.abs(x) < 1 && Math.abs(y) < 0.42 * lid(x)) {
      blinkAt = now;
      nextBlink = now + 3200;
    }
  });

  function release(e, cancel = false) {
    if (!press || e.pointerId !== press.id) return;
    const p = press, now = performance.now();
    press = null;
    lastInput = now;
    if (e.pointerType === 'touch') {
      pointer.active = false;
      turn = null;
    }
    if (effect === 'hole') {
      returnFrom = clamp((now - started) / ABSORB_MS);
      start(returnFrom === 1 && !cancel ? 'flash' : 'return', now);
    } else if (!cancel && !effect && !p.used && !p.moved && now - p.time < HOLD_DELAY) {
      clicks = clicks.filter(time => now - time <= CLICK_WINDOW);
      clicks.push(now);
      if (clicks.length >= CLICKS) start('glitch', now);
    }
  }
  canvas.addEventListener('pointerup', e => release(e));
  canvas.addEventListener('pointercancel', e => release(e, true));
  canvas.addEventListener('lostpointercapture', e => release(e, true));
  canvas.addEventListener('contextmenu', e => {
    if (e.pointerType === 'touch' || press) e.preventDefault();
  });
  document.addEventListener('pointerleave', () => {
    if (!press) {
      pointer.active = false;
      turn = null;
      if (!sleep) {
        lastInput = performance.now();
        requestDraw();
      }
    }
  });

  // Меняем режимы по времени, независимо от частоты кадров.
  function update(now, dt) {
    if (!effect && press && !press.used && !press.moved && now - press.time >= HOLD_DELAY) {
      press.used = true;
      start('hole', press.time + HOLD_DELAY);
    }
    const t = now - started;
    if (effect === 'hole' && t >= ABSORB_MS) {
      start('flash', now);
    } else if ((effect === 'flash' && t >= 800) || (effect === 'return' && t >= 480) ||
               (effect === 'glitch' && t >= GLITCH_MS) || (effect === 'spiral' && t >= SPIRAL_MS)) {
      start('', now);
    }
    sleep = effect || press ? 0 : smooth(SLEEP_MS, SLEEP_MS + 1150, now - lastInput);
    if (!effect && !sleep && !motion.matches && now >= nextBlink && now - wokeAt > 1000) {
      blinkAt = now;
      nextBlink = now + 3000 + Math.random() * 4000;
    }
    nerves *= Math.exp(-dt / 380);
    const follow = motion.matches ? 1 : 1 - Math.exp(-dt / 170);
    const x = pointer.active ? 2 * (pointer.x - cx) / w : 0;
    const y = pointer.active ? 2 * (pointer.y - cy) / h : 0;
    gazeX = mix(gazeX, Math.max(-1, Math.min(1, x)), follow);
    gazeY = mix(gazeY, Math.max(-1, Math.min(1, y)), follow);
    const d = Math.hypot((pointer.x - cx) / scale - gazeX * 0.22,
                         (pointer.y - cy) / scale - gazeY * 0.11);
    near = mix(near, pointer.active ? 1 - smooth(0.12, 0.32, d) : 0, follow);
  }

  // Храним символы каждого оттенка в одном небольшом атласе вместо
  // повторного расчёта шрифта для тысяч ячеек в каждом кадре.
  const glyphs = ' .,:;+=xX#@';
  const levels = 40;
  const lid = x => Math.pow(Math.max(0, 1 - x * x), 0.65);
  function makeGrid(radius, cell) {
    const atlas = document.createElement('canvas');
    const tw = Math.ceil(cell * dpr), th = Math.ceil(cell * 1.35 * dpr);
    // Заранее совмещаем каналы для глитча. На ячейку нужен один drawImage.
    const offsets = [0, 0.17, 0.32, 0.55];
    atlas.width = offsets.length * 4 * tw;
    atlas.height = (levels + 1) * th;
    const brush = atlas.getContext('2d');
    brush.font = Math.round(cell * dpr) + 'px monospace';
    brush.textBaseline = 'middle';
    brush.textAlign = 'center';
    for (let k = 1; k <= levels; k++) {
      const l = k / levels, ch = glyphs[Math.floor(l * (glyphs.length - 1))];
      const colors = [[100 + l * 155, 17 + l * 50, 28 + l * 55], [l * 250, l * 238, l * 225]];
      offsets.forEach((offset, index) => {
        colors.forEach((rgb, i) => {
          const x = (index * 4 + i * 2 + 1) * tw, y = (k + 0.5) * th;
          const dx = Math.round(offset * tw);
          if (dx) {
            brush.fillStyle = 'rgba(0,221,255,' + l * (i ? 0.96 : 0.45) + ')';
            brush.fillText(ch, x + dx, y);
            brush.fillStyle = 'rgba(255,0,66,' + l + ')';
            brush.fillText(ch, x - dx, y);
          }
          brush.fillStyle = 'rgb(' + rgb.join(',') + ')';
          brush.fillText(ch, x, y);
        });
      });
    }
    const step = tw / dpr, pitch = th / dpr;
    const cols = Math.ceil(1.15 * radius / step);
    const rows = Math.ceil(0.65 * radius / pitch);
    const points = [];
    for (let col = -cols; col <= cols; col++) {
      const x = col * step / radius;
      const noise = new Float32Array(2 * rows + 1);
      for (let i = 0; i < noise.length; i++) {
        noise[i] = (Math.sin((col + cols) * 127.1 + i * 311.7) * 43758.5453) % 1;
      }
      points.push({ x, shape: lid(x), px: col * step, noise });
    }
    return { radius, atlas, tw, th, step, pitch, points, rows };
  }

  function resize() {
    w = Math.max(1, innerWidth);
    h = Math.max(1, innerHeight);
    dpr = Math.min(devicePixelRatio || 1, 2, Math.sqrt(8500000 / (w * h)));
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingEnabled = false;
    cx = w * 0.5;
    cy = h * 0.43;
    scale = Math.min(w * 0.46, h * 0.64);
    grid = makeGrid(scale, Math.max(5, Math.min(9, scale / 45), scale / 75));
    const radius = Math.min(w * 0.134, scale * 0.295);
    smallGrid = makeGrid(radius, Math.max(4, radius / 28));
    const header = document.querySelector('.eye-header')?.offsetHeight || 0;
    const top = Math.max(header + radius * 0.5 + 6, cy - scale * 0.61, h * 0.183);
    const bottom = Math.max(h * 0.66, cy + scale * 0.56);
    satellites = [[w * 0.19, bottom], [w * 0.81, bottom], [cx, h * 0.84]];
    if (top < cy - scale * 0.31) {
      const offset = w < h ? 0.22 : 0.146;
      satellites.push([w * offset, top], [w * (1 - offset), top]);
    }
    turn = null;
    requestDraw();
  }

  // Маска век оставляет зрачок сплошным чёрным даже на границе символов.
  function pupil(x, y, radius, opening, sag, px, py, size, iris, spiral, spin) {
    if (opening < 0.018) return;
    ctx.save();
    ctx.beginPath();
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i <= 56; i++) {
        const u = side * (1 - i / 28);
        ctx.lineTo(x + radius * u, y + radius * lid(u) * (sag + side * opening));
      }
    }
    ctx.closePath();
    ctx.clip();
    // Две световые нити повторяют гребни ASCII-спирали на мелкой сетке.
    if (spiral > 0) {
      ctx.beginPath();
      for (let arm = 0; arm < 2; arm++) {
        ctx.moveTo(px, py);
        for (let i = 0; i <= 96; i++) {
          const u = i / 96, r = radius * mix(size, iris, u);
          const a = (rotation * u * TAU * 2.45 + spin) / 2 + arm * Math.PI;
          ctx.lineTo(px + Math.cos(a) * r, py + Math.sin(a) * r);
        }
      }
      ctx.lineCap = 'round';
      ctx.lineWidth = radius * 0.061;
      ctx.strokeStyle = 'rgba(255,40,61,' + spiral * 0.16 + ')';
      ctx.stroke();
      ctx.lineWidth = radius * 0.022;
      ctx.strokeStyle = 'rgba(255,60,62,' + spiral * 0.38 + ')';
      ctx.stroke();
      ctx.lineWidth = Math.max(0.9, radius * 0.003);
      ctx.strokeStyle = 'rgba(255,208,184,' + spiral * 0.84 + ')';
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(px, py, radius * size, 0, TAU);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.restore();
  }

  function drawEye(mesh, x0, y0, ix, iy, opening, size, sag, spiral, spin, glitch, tick) {
    const { radius, atlas, tw, th, step, pitch, points, rows } = mesh;
    const small = mesh === smallGrid;
    const iris = 0.325 + spiral * 0.058;
    const left = Math.round((x0 - step) * dpr) / dpr;
    const top = Math.round((y0 - pitch / 2) * dpr) / dpr;

    for (let j = -rows; j <= rows; j++) {
      const py = top + j * pitch;
      if (py < -pitch || py > h) continue;
      const y = j * pitch / radius;
      const band = Math.sin(Math.floor(j / 2) * 41.7 + tick * 3.8);
      const shift = !motion.matches && Math.abs(band) > 0.94 ? glitch * radius * band * 0.074 : 0;
      const split = Math.round(glitch * (Math.abs(band) > 0.88 ? 3 : 1.28 + 0.45 * band));
      for (const point of points) {
        const { x, shape } = point;
        const edge = opening * shape, absY = Math.abs(y - sag * shape);
        const inside = absY < edge && opening > 0.018;
        const noise = point.noise[j + rows];
        let light, color = 0;
        if (inside) {
          const rx = x - ix, ry = y - iy;
          const r = Math.sqrt(rx * rx + ry * ry);
          if (r < size) continue;
          const a = Math.atan2(ry, rx);
          if (r < iris) {
            const u = (r - size) / (iris - size);
            const theta = a + spiral * (u * 1.12 - spin * 0.08);
            const fibers = Math.sin(theta * 83 + Math.sin(theta * 19) * 3 + r * 33) * 0.15
                         + Math.sin(theta * 141 - r * 16) * 0.12;
            light = 0.29 + fibers + 0.23 * Math.sin(u * Math.PI);
            if (spiral > 0) {
              const stripe = Math.cos(2 * a - rotation * u * TAU * 2.45 - spin);
              light = mix(light, 0.19 + 0.83 * smooth(-0.74, 0.87, stripe) + fibers * 0.35, spiral);
              if (stripe * spiral > 0.85) color = 1;
            }
          } else {
            light = 0.72 - 0.27 * Math.abs(x) - 0.22 * absY / opening;
            color = 1;
            if (Math.sin(a * 23 + r * 26 + Math.sin(a * 7)) > 0.96) {
              light = 0.35;
              color = 0;
            }
          }
          light *= Math.min(1, (edge - absY) * 27);
        } else {
          const dist = Math.abs(absY - edge);
          const thickness = Math.max(0.055, pitch * 1.1 / radius);
          if (Math.abs(x) < 1.07 && dist < thickness) {
            light = (1 - dist / thickness) * (opening < 0.04 ? 0.89 : 0.5);
          } else if (!small) {
            light = 0.1 + noise * 0.1 - Math.abs(y) * 0.12;
          } else continue;
        }
        if (light < 0.055) continue;
        const tone = Math.floor(clamp(light + Math.abs(noise) * 0.11) * levels) * th;
        if (tone < 4 * th) continue;
        const px = left + point.px + shift;
        const srcX = ((light > 0.18 ? split * 2 : 0) + color) * tw * 2;
        ctx.drawImage(atlas, srcX, tone, tw * 2, th, px, py, step * 2, pitch);
      }
    }
    pupil(x0, y0, radius, opening, sag, x0 + ix * radius, y0 + iy * radius, size, iris, spiral, spin);
  }

  // Орбиты непрерывны между кадрами. Ускорение у края диска
  // передаётся изгибом и длиной следа каждой частицы.
  const particles = Array.from({ length: 460 }, (_, i) => ({
    phase: Math.random(), angle: i * 2.399963, speed: 0.41 + Math.random() * 0.44,
    width: 0.5 + Math.random() * 1.65, warm: i % 4 !== 0
  }));
  function blackHole(x, y, amount, now) {
    const power = smooth(0, 0.22, amount);
    const reach = Math.hypot(Math.max(x, w - x), Math.max(y, h - y));
    const radius = mix(PUPIL * scale, reach + 4, 0.13 * amount + 0.87 * amount ** 4.5);
    const glow = Math.max(12, Math.min(scale * 0.34, radius * 0.62));
    const seconds = motion.matches ? 0 : now * 0.001;
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = power;
    const aura = ctx.createRadialGradient(0, 0, radius, 0, 0, radius + glow);
    aura.addColorStop(0, '#ff997c');
    aura.addColorStop(0.055, '#ff4725b0');
    aura.addColorStop(0.24, '#f8142859');
    aura.addColorStop(1, '#99012300');
    ctx.fillStyle = aura;
    ctx.fillRect(-w, -h, 2 * w, 2 * h);
    ctx.lineCap = 'round';
    const count = Math.min(particles.length, 160 + Math.floor(w * h / 4200));
    for (let i = 0; i < count; i++) {
      const star = particles[i];
      const q = 1 - (star.phase + seconds * star.speed) % 1;
      const r = radius + q * q * reach;
      const a = star.angle + seconds * 0.6 + (1 - q) ** 2 * 4.6;
      const trail = Math.min(0.055, 0.009 * star.width * (1 + power));
      const prevR = radius + (q + trail) ** 2 * reach;
      const prevA = a - trail * (1.2 + 9.2 * (1 - q));
      ctx.globalAlpha = power * (1 - q) ** 0.7 * (star.warm ? 0.78 : 0.94);
      ctx.strokeStyle = star.warm ? '#ff483f' : '#ffe4d5';
      ctx.lineWidth = star.width * Math.min(1, scale / 280);
      ctx.beginPath();
      ctx.moveTo(prevR * Math.cos(prevA), prevR * Math.sin(prevA));
      ctx.lineTo(r * Math.cos(a), r * Math.sin(a));
      ctx.stroke();
    }
    // Тонкие разорванные кольца и светлая кромка горизонта.
    for (let j = 0; j < 17; j++) {
      const a = j * 2.4 + seconds * (1.9 - j * 0.075);
      ctx.globalAlpha = power * (1 - j / 18) * 0.7;
      ctx.strokeStyle = j % 3 ? '#ff4a26' : '#ffe8d9';
      ctx.lineWidth = 0.7 + (j % 4) * 0.49;
      ctx.beginPath();
      ctx.arc(0, 0, radius + 1 + (j / 17) ** 2 * glow * 0.7, a, a + 0.65 + j % 3);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, TAU);
    ctx.fillStyle = '#000';
    ctx.fill();
    ctx.globalAlpha = power;
    ctx.strokeStyle = '#ffdfcc';
    ctx.lineWidth = Math.max(1.1, scale * 0.004);
    ctx.stroke();
    ctx.restore();
  }

  function echoes(strength, tick, age) {
    ctx.save();
    satellites.forEach(([x, y], i) => {
      const open = smooth(50 + i * 95, 300 + i * 95, age) *
        (1 - smooth(GLITCH_MS - 650 + i * 65, GLITCH_MS - 300 + i * 65, age));
      if (!open) return;
      const ix = pointer.active ? 0.31 * Math.tanh((pointer.x - x) / (w * 0.28)) : 0;
      const iy = pointer.active ? 0.115 * Math.tanh((pointer.y - y) / (h * 0.26)) : 0;
      const wink = motion.matches ? 0 : envelope(age - 1170 - i * 310, 245, 93, 150);
      ctx.globalAlpha = Math.min(open, strength) * 0.95;
      drawEye(smallGrid, x, y, ix, iy, 0.415 * open * (1 - wink), PUPIL, 0, 0, 0, strength, tick + i);
    });
    ctx.restore();
  }

  function interference(strength, tick) {
    ctx.save();
    ctx.globalAlpha = 0.18 * strength;
    ctx.fillStyle = '#000';
    for (let y = tick % 4; y < h; y += 4) ctx.fillRect(0, y, w, 1);
    for (let i = 0; i < 13; i++) {
      const seed = i * 35.17 + tick;
      const x = (0.32 + Math.sin(seed * 3.7) * 0.55) * w;
      const y = Math.floor((0.5 + Math.sin(seed * 9.4) * 0.48) * h);
      ctx.fillStyle = i % 2 ? '#ff1337' : '#3cdeff';
      ctx.globalAlpha = strength * (i % 3 ? 0.20 : 0.057);
      ctx.fillRect(x, y, w * (0.29 + Math.cos(seed) * 0.22), i % 3 ? 1 : 7 + i);
    }
    ctx.restore();
  }

  function draw(now) {
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, w, h);
    const age = Math.max(0, now - started);
    const still = motion.matches;
    const spiral = effect === 'spiral' ? envelope(age, SPIRAL_MS, 380, 1450) : 0;
    const glitch = effect === 'glitch' ? envelope(age, GLITCH_MS, 145, 500) : 0;
    const tick = still ? 0 : Math.floor(age / 105);
    const spin = still ? 0 : rotation * age * 0.0065;
    let hole = 0;
    if (effect === 'hole') hole = clamp(age / ABSORB_MS);
    if (effect === 'return') hole = returnFrom * (1 - smooth(0, 480, age));
    if (effect === 'flash' && age < 75) {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, w, h);
      return;
    }
    const reveal = effect === 'flash' ? smooth(75, 710, age) : 1;
    const pull = smooth(0, 0.32, hole);
    const wake = envelope(now - wokeAt, 880, 105, 740);
    const blink = envelope(now - blinkAt, 345, 90, 190);
    const focus = (1 - Math.max(pull, spiral, sleep)) * reveal;
    const shake = still ? 0 : nerves * nerves * focus * (1 - glitch);
    const dizzy = still ? 0 : spiral;
    const ix = 0.22 * gazeX * focus + Math.cos(spin) * dizzy * 0.12
             + shake * (Math.sin(now * 0.065) * 0.042 + Math.sin(now * 0.09) * 0.023);
    const iy = 0.11 * gazeY * focus + Math.sin(spin * 1.25) * dizzy * 0.065
             + shake * Math.cos(now * 0.081) * 0.035;
    const squint = near * focus * (1 - wake) * (1 - glitch);
    const opening = 0.008 + reveal * (1 - blink) * (1 - sleep) *
      (0.41 - 0.226 * squint + 0.13 * wake + 0.043 * spiral + 0.06 * pull);
    const size = PUPIL - 0.054 * wake - 0.048 * spiral + 0.009 * shake;
    drawEye(grid, cx, cy, ix, iy, opening, size, sleep * 0.105, spiral, spin, glitch, tick);
    if (glitch > 0) {
      echoes(glitch, tick, age);
      interference(glitch, tick);
    }
    if (hole > 0) blackHole(cx + scale * ix, cy + scale * iy, hole, now);
    if (effect === 'flash' && !still) {
      const alpha = envelope(age - 75, 590, 110, 480);
      const flash = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) * 0.68);
      flash.addColorStop(0, 'rgba(255,235,219,0.93)');
      flash.addColorStop(0.42, 'rgba(255,114,103,0.54)');
      flash.addColorStop(1, 'rgba(145,13,48,0.18)');
      ctx.globalAlpha = alpha;
      ctx.fillStyle = flash;
      ctx.fillRect(0, 0, w, h);
      ctx.globalAlpha = 1;
    }
  }

  function requestDraw() {
    clearTimeout(idleTimer);
    if (!frameId && !document.hidden) frameId = requestAnimationFrame(loop);
  }
  function loop(now) {
    frameId = 0;
    if (document.hidden) return;
    const dt = now - lastFrame;
    if (dt >= 31 || !lastFrame) {
      lastFrame = now;
      update(now, Math.min(120, dt));
      draw(now);
    }
    // Когда взгляд остановился, рисуем только при моргании или новом вводе.
    if (sleep === 1) return;
    if (!effect && !press && !sleep && now - lastInput > 1600 && now - blinkAt > 360) {
      const wake = Math.min(lastInput + SLEEP_MS, motion.matches ? Infinity : nextBlink);
      idleTimer = setTimeout(requestDraw, Math.max(1, wake - now));
    } else requestDraw();
  }

  function reset() {
    if (press && canvas.hasPointerCapture(press.id)) canvas.releasePointerCapture(press.id);
    press = null;
    pointer.active = false;
    lastInput = performance.now();
    sleep = near = nerves = gazeX = gazeY = lastFrame = 0;
    wokeAt = -Infinity;
    start('', lastInput);
    clearTimeout(idleTimer);
    cancelAnimationFrame(frameId);
    frameId = 0;
    requestDraw();
  }
  window.addEventListener('blur', reset);
  document.addEventListener('visibilitychange', reset);
  window.addEventListener('resize', resize);
  motion.addEventListener('change', reset);
  resize();
})();
