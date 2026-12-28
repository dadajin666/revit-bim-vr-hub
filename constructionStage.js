// RevitSync Hub — 保時捷風格滿版 3D 建築施工動畫舞台引擎
// 支援三種可即時切換動畫：4D 縮時施工 (build)、結構分層展開 (explode)、日照立面環繞 (orbit)
// 遵循 prefers-reduced-motion 並在離開入口頁時自動停止迴圈以節省資源

(function () {
  const STAGES = [
    { key: "foundation", label: "Foundation", desc: "Datum calibration, structural grid layout & reinforced mat footing.", categories: ["Floor"], maxLevelIdx: 0 },
    { key: "structure", label: "Structure", desc: "Cast-in-place RC columns & progressive multi-storey floor decks.", categories: ["Floor", "Column"], maxLevelIdx: 2 },
    { key: "envelope", label: "Envelope", desc: "Architectural concrete shear walls, core shafts & acoustic partitions.", categories: ["Floor", "Column", "Wall"], maxLevelIdx: 2 },
    { key: "curtain", label: "Glazing", desc: "Low-E double-glazed curtain facades & cantilevered glass balustrades.", categories: ["Floor", "Column", "Wall", "Curtain"], maxLevelIdx: 2 },
    { key: "mep", label: "MEP Systems", desc: "Primary HVAC supply trunks, chilled-water mains & fire suppression.", categories: ["Floor", "Column", "Wall", "Curtain", "MEP"], maxLevelIdx: 2 },
    { key: "handover", label: "Handover", desc: "Bespoke reception millwork, studio workstations & commissioning.", categories: ["Floor", "Column", "Wall", "Curtain", "MEP", "Furniture"], maxLevelIdx: 2 }
  ];

  const CAT_ORDER = { Floor: 0, Column: 1, Wall: 2, Curtain: 3, MEP: 4, Furniture: 5 };

  function easeOutExpo(t) {
    return t >= 1 ? 1 : 1 - Math.pow(2, -10 * Math.max(0, t));
  }

  function hexToRgb(hex) {
    const clean = (hex || "#94a3b8").replace("#", "");
    const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean;
    const num = parseInt(full, 16) || 0x94a3b8;
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function shadeRgba(hex, factor, alpha, warmTint = 0) {
    const [r, g, b] = hexToRgb(hex);
    const rr = Math.min(255, Math.max(0, Math.round(r * factor + warmTint * 28)));
    const gg = Math.min(255, Math.max(0, Math.round(g * factor + warmTint * 10)));
    const bb = Math.min(255, Math.max(0, Math.round(b * factor - warmTint * 12)));
    return `rgba(${rr},${gg},${bb},${alpha.toFixed(3)})`;
  }

  const BOX_VERTS = [
    [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
    [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]
  ];
  const BOX_FACES = [
    { idx: [3, 2, 1, 0], n: [0, 0, -1], shade: 0.84 },
    { idx: [4, 5, 6, 7], n: [0, 0, 1],  shade: 0.96 },
    { idx: [0, 4, 7, 3], n: [-1, 0, 0], shade: 0.74 },
    { idx: [1, 2, 6, 5], n: [1, 0, 0],  shade: 0.86 },
    { idx: [3, 7, 6, 2], n: [0, 1, 0],  shade: 1.04 },
    { idx: [0, 1, 5, 4], n: [0, -1, 0], shade: 0.60 }
  ];

  class ConstructionStage {
    constructor(canvas, getProject, onStateChange) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.getProject = getProject;
      this.onStateChange = onStateChange || (() => {});

      this.mode = "build"; // build | explode | orbit
      this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.playing = !this.reducedMotion;
      this.progress = this.reducedMotion ? 1.0 : 0.08; // 0..1 for build mode
      this.explodeAmount = 0; // 0..1 smooth state
      this.sunPhase = 0.25; // 0..1 daylight phase
      this.yaw = 0.62;
      this.pitch = 0.36;
      this.rafId = null;
      this.lastTime = 0;
      this.lastReportedStage = -1;
      this.lastReportedPct = -1;

      this.resize = this.resize.bind(this);
      this.loop = this.loop.bind(this);
      window.addEventListener("resize", this.resize);
      this.resize();
    }

    resize() {
      if (!this.canvas || !this.canvas.parentElement) return;
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(240, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
      }
      this.render();
    }

    setMode(mode) {
      this.mode = mode;
      if (mode === "build") {
        if (this.progress >= 0.99 && !this.reducedMotion) this.progress = 0.04;
      } else if (mode === "explode") {
        this.progress = 1.0;
        if (this.reducedMotion) this.explodeAmount = 1.0;
      } else if (mode === "orbit") {
        this.progress = 1.0;
        if (this.reducedMotion) this.explodeAmount = 0;
      }
      this.notify(true);
      this.render();
    }

    setPlaying(flag) {
      this.playing = Boolean(flag);
      this.notify(true);
    }

    togglePlay() {
      this.playing = !this.playing;
      if (this.playing && this.mode === "build" && this.progress >= 0.995) {
        this.progress = 0.02;
      }
      this.notify(true);
    }

    setProgress(val) {
      this.progress = Math.max(0, Math.min(1, val));
      if (this.mode !== "build") this.mode = "build";
      this.notify(true);
      this.render();
    }

    jumpToStage(stageIdx) {
      const clamped = Math.max(0, Math.min(STAGES.length - 1, stageIdx));
      this.mode = "build";
      this.progress = (clamped + 0.92) / STAGES.length;
      this.notify(true);
      this.render();
    }

    getCurrentStageIndex() {
      if (this.mode !== "build") return STAGES.length - 1;
      return Math.min(STAGES.length - 1, Math.floor(this.progress * STAGES.length));
    }

    notify(force = false) {
      const idx = this.getCurrentStageIndex();
      const pct = Math.round(this.progress * 100);
      if (force || idx !== this.lastReportedStage || Math.abs(pct - this.lastReportedPct) >= 2) {
        this.lastReportedStage = idx;
        this.lastReportedPct = pct;
        const base = STAGES[idx];
        const t = window.I18N ? window.I18N.t : (k => k);
        const localizedStage = {
          ...base,
          label: window.I18N ? t(`stage_${base.key}_label`) : base.label,
          desc: window.I18N ? t(`stage_${base.key}_desc`) : base.desc
        };
        this.onStateChange({
          mode: this.mode,
          playing: this.playing,
          progress: this.progress,
          percent: pct,
          stageIndex: idx,
          stage: localizedStage
        });
      }
    }

    start() {
      if (this.rafId) return;
      this.lastTime = performance.now();
      this.notify(true);
      this.rafId = requestAnimationFrame(this.loop);
    }

    stop() {
      if (this.rafId) {
        cancelAnimationFrame(this.rafId);
        this.rafId = null;
      }
    }

    destroy() {
      this.stop();
      window.removeEventListener("resize", this.resize);
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      if (this.playing) {
        if (this.mode === "build") {
          this.progress += dt * 0.085; // ~11.8 秒完整跑完六階段施工
          if (this.progress > 1.18) this.progress = 0.02; // 完工停留片刻後重播
          this.yaw += dt * 0.14;
          this.explodeAmount += (0 - this.explodeAmount) * Math.min(1, dt * 6);
        } else if (this.mode === "explode") {
          this.progress = 1.0;
          this.explodeAmount += (1 - this.explodeAmount) * Math.min(1, dt * 3.8);
          this.yaw += dt * 0.16;
        } else if (this.mode === "orbit") {
          this.progress = 1.0;
          this.explodeAmount += (0 - this.explodeAmount) * Math.min(1, dt * 6);
          this.yaw += dt * 0.24;
          this.sunPhase = (this.sunPhase + dt * 0.08) % 1;
        }
        this.notify(false);
      } else {
        // 即使暫停，模式切換的平滑過渡仍須完成
        const targetExp = this.mode === "explode" ? 1 : 0;
        if (Math.abs(this.explodeAmount - targetExp) > 0.005) {
          this.explodeAmount += (targetExp - this.explodeAmount) * Math.min(1, dt * 5);
        }
      }

      this.render();
      this.rafId = requestAnimationFrame(this.loop);
    }

    // 計算單一建築構件在 4D 施工進度下的出現進度 (0..1)
    getElementBuildProgress(el, levelIdx, totalLevels) {
      if (this.mode !== "build") return 1;
      const clampedProg = Math.min(1, this.progress);
      const catRank = CAT_ORDER[el.category] ?? 2;
      // 結構樓板與柱樑依樓層由下往上建，外牆與帷幕緊隨其後，MEP 與室內家具最後進場
      let startAt = 0;
      if (catRank === 0) {
        // 樓板：1F 最早 (0.00)，2F/3F 隨結構升起 (0.14, 0.26)，屋頂稍後 (0.42)
        const isRoof = (el.revitCategory || "").includes("Roof") || (el.name || "").includes("屋頂");
        startAt = isRoof ? 0.40 : (levelIdx * 0.13);
      } else if (catRank === 1) {
        startAt = 0.08 + levelIdx * 0.12;
      } else if (catRank === 2) {
        startAt = 0.30 + levelIdx * 0.09;
      } else if (catRank === 3) {
        startAt = 0.50 + levelIdx * 0.07;
      } else if (catRank === 4) {
        startAt = 0.68 + levelIdx * 0.05;
      } else {
        startAt = 0.80 + levelIdx * 0.04;
      }
      const span = 0.11;
      return Math.max(0, Math.min(1, (clampedProg - startAt) / span));
    }

    render() {
      const ctx = this.ctx;
      const w = this.w || 800;
      const h = this.h || 500;
      const dpr = this.dpr || 1;
      const proj = this.getProject();
      if (!proj || !Array.isArray(proj.elements)) return;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 1. 保時捷暗黑精品舞台背景（日照模式帶入柔和晨昏色溫變化）
      const sunAngle = this.sunPhase * Math.PI * 2;
      const warmTint = this.mode === "orbit" ? Math.max(0, Math.sin(sunAngle)) * 0.85 : 0;
      const bg = ctx.createRadialGradient(w * 0.62, h * 0.38, 40, w * 0.55, h * 0.48, Math.max(w, h) * 0.9);
      if (this.mode === "orbit") {
        const glowR = Math.round(28 + warmTint * 36);
        const glowG = Math.round(33 + warmTint * 20);
        const glowB = Math.round(46 - warmTint * 6);
        bg.addColorStop(0, `rgb(${glowR},${glowG},${glowB})`);
      } else {
        bg.addColorStop(0, "#1d222c");
      }
      bg.addColorStop(0.58, "#101217");
      bg.addColorStop(1, "#07080b");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // 計算模型包圍盒以支援內建或真實匯入之模型
      const els = proj.elements.slice(0, 420); // 控制入口舞台幀率穩定 60fps
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const el of els) {
        if (!Array.isArray(el.box) || el.box.length < 6) continue;
        minX = Math.min(minX, el.box[0]); maxX = Math.max(maxX, el.box[0] + el.box[3]);
        minY = Math.min(minY, el.box[1]); maxY = Math.max(maxY, el.box[1] + el.box[4]);
        minZ = Math.min(minZ, el.box[2]); maxZ = Math.max(maxZ, el.box[2] + el.box[5]);
      }
      if (!Number.isFinite(minX)) { ctx.restore(); return; }

      const cx = (minX + maxX) * 0.5;
      const cy = (minY + maxY) * 0.5 + this.explodeAmount * 2.2;
      const cz = (minZ + maxZ) * 0.5;
      const diag = Math.max(16, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ));
      const dist = diag * (w < 720 ? 1.48 : 1.18);

      // 攝影機向右偏置一點，把左下角空間留給保時捷式大標題與按鈕
      const screenCx = w < 780 ? w * 0.5 : w * 0.57;
      const screenCy = w < 780 ? h * 0.42 : h * 0.48;
      const focal = Math.min(w, h) * 1.16;

      const eye = [
        cx + dist * Math.cos(this.pitch) * Math.sin(this.yaw),
        cy + dist * Math.sin(this.pitch),
        cz + dist * Math.cos(this.pitch) * Math.cos(this.yaw)
      ];
      const cam = buildCamBasis(eye, [cx, cy, cz]);

      // 2. 建築工地極細參考地坪網格（Porsche 科技感銀灰細線）
      const gridHalf = Math.max(14, Math.ceil(Math.max(maxX - minX, maxZ - minZ) * 0.72));
      const gridStep = gridHalf > 26 ? 4 : 2;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.065)";
      ctx.lineWidth = 1;
      for (let gx = -gridHalf; gx <= gridHalf; gx += gridStep) {
        draw3dLine(ctx, [cx + gx, minY - 0.05, cz - gridHalf], [cx + gx, minY - 0.05, cz + gridHalf], cam, screenCx, screenCy, focal);
      }
      for (let gz = -gridHalf; gz <= gridHalf; gz += gridStep) {
        draw3dLine(ctx, [cx - gridHalf, minY - 0.05, cz + gz], [cx + gridHalf, minY - 0.05, cz + gz], cam, screenCx, screenCy, focal);
      }

      // 3. 4D 施工模式繪製精緻塔式起重機（Tower Crane）剪影線框，隨進度旋轉吊臂
      if (this.mode === "build" && this.progress < 0.96) {
        const craneAlpha = Math.min(1, (0.98 - this.progress) * 4);
        const crX = maxX + 3.2;
        const crZ = minZ - 2.2;
        const crH = (maxY - minY) + 7.5;
        const jibAngle = this.yaw * 1.3 + this.progress * 4.2;
        const jibLen = Math.max(12, (maxX - minX) * 0.78);
        const tipX = crX - Math.cos(jibAngle) * jibLen;
        const tipZ = crZ - Math.sin(jibAngle) * jibLen;
        const counterX = crX + Math.cos(jibAngle) * (jibLen * 0.28);
        const counterZ = crZ + Math.sin(jibAngle) * (jibLen * 0.28);
        const hookY = minY + (maxY - minY) * Math.min(0.95, this.progress + 0.12);

        ctx.strokeStyle = `rgba(214, 163, 128, ${(0.52 * craneAlpha).toFixed(2)})`;
        ctx.lineWidth = 1.4;
        // 塔身
        draw3dLine(ctx, [crX, minY, crZ], [crX, minY + crH, crZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [crX + 0.6, minY, crZ], [crX + 0.6, minY + crH - 1.2, crZ], cam, screenCx, screenCy, focal);
        // 吊臂與配重臂
        draw3dLine(ctx, [counterX, minY + crH - 1.4, counterZ], [tipX, minY + crH - 1.4, tipZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [crX, minY + crH + 1.6, crZ], [tipX, minY + crH - 1.4, tipZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [crX, minY + crH + 1.6, crZ], [counterX, minY + crH - 1.4, counterZ], cam, screenCx, screenCy, focal);
        // 吊索
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.35 * craneAlpha).toFixed(2)})`;
        ctx.lineWidth = 1;
        draw3dLine(ctx, [tipX * 0.7 + crX * 0.3, minY + crH - 1.4, tipZ * 0.7 + crZ * 0.3], [tipX * 0.7 + crX * 0.3, hookY, tipZ * 0.7 + crZ * 0.3], cam, screenCx, screenCy, focal);
      }

      // 4. 收集並排序所有建築構件面片
      const levels = proj.levels || [];
      const lvlIndexMap = new Map(levels.map((lv, i) => [lv.code, i]));
      const faces = [];

      // 日照方向向量（orbit 模式動態旋轉）
      const lightDir = this.mode === "orbit"
        ? [Math.cos(sunAngle), 0.72, Math.sin(sunAngle)]
        : [0.45, 0.78, 0.42];
      const lLen = Math.hypot(...lightDir) || 1;
      lightDir[0] /= lLen; lightDir[1] /= lLen; lightDir[2] /= lLen;

      for (const el of els) {
        if (!Array.isArray(el.box) || el.box.length < 6) continue;
        const lvlIdx = lvlIndexMap.get(el.level) ?? 0;
        const rawProg = this.getElementBuildProgress(el, lvlIdx, levels.length);
        if (rawProg <= 0.005) continue;

        const eased = easeOutExpo(rawProg);
        let [bx, by, bz, bw, bh, bd] = el.box;

        // 分層展開垂直位移
        const isRoof = (el.revitCategory || "").includes("Roof") || (el.name || "").includes("屋頂");
        const explodeShift = (lvlIdx + (isRoof ? 0.65 : 0)) * 2.75 * this.explodeAmount;
        by += explodeShift;

        // 4D 施工動畫：垂直柱牆自下而上長高，樓板與家具從上方精準降落定位
        if (this.mode === "build" && rawProg < 1) {
          if (el.category === "Column" || el.category === "Wall" || el.category === "Curtain") {
            bh = Math.max(0.05, bh * eased);
          } else {
            by += (1 - eased) * 1.45;
          }
        }

        const worldVerts = BOX_VERTS.map(([vx, vy, vz]) => [bx + vx * bw, by + vy * bh, bz + vz * bd]);
        const camVerts = worldVerts.map(v => toCamSpace(v, cam));

        const baseOpacity = (el.opacity ?? 1) * Math.min(1, eased * 1.25);
        const isGlass = el.category === "Curtain" || (el.opacity && el.opacity < 0.9);
        const isFresh = this.mode === "build" && rawProg > 0.05 && rawProg < 0.88;

        for (const f of BOX_FACES) {
          const v0 = worldVerts[f.idx[0]];
          const v2 = worldVerts[f.idx[2]];
          const fcx = (v0[0] + v2[0]) * 0.5;
          const fcy = (v0[1] + v2[1]) * 0.5;
          const fcz = (v0[2] + v2[2]) * 0.5;
          const dotEye = (cam.eye[0] - fcx) * f.n[0] + (cam.eye[1] - fcy) * f.n[1] + (cam.eye[2] - fcz) * f.n[2];
          if (!isGlass && dotEye <= 0) continue;

          const pts3d = f.idx.map(i => camVerts[i]);
          if (pts3d.some(p => p[2] < 0.4)) continue;

          const screenPts = pts3d.map(p => [screenCx + (p[0] * focal) / p[2], screenCy - (p[1] * focal) / p[2]]);
          let distSq = 0;
          for (const p of pts3d) distSq += p[0] * p[0] + p[1] * p[1] + p[2] * p[2];

          const nDotL = Math.max(0, f.n[0] * lightDir[0] + f.n[1] * lightDir[1] + f.n[2] * lightDir[2]);
          const shade = 0.56 + nDotL * 0.52;

          faces.push({
            pts: screenPts,
            depth: distSq / pts3d.length,
            color: el.color || "#94a3b8",
            shade,
            alpha: baseOpacity,
            isFresh,
            isGlass
          });
        }
      }

      faces.sort((a, b) => b.depth - a.depth);

      for (const fc of faces) {
        ctx.beginPath();
        ctx.moveTo(fc.pts[0][0], fc.pts[0][1]);
        for (let i = 1; i < fc.pts.length; i++) ctx.lineTo(fc.pts[i][0], fc.pts[i][1]);
        ctx.closePath();

        ctx.fillStyle = shadeRgba(fc.color, fc.shade, fc.alpha, warmTint);
        ctx.fill();

        if (fc.isFresh) {
          // 施工剛定位構件的精緻工程高光邊線
          ctx.strokeStyle = "rgba(244, 162, 128, 0.72)";
          ctx.lineWidth = 1.1;
          ctx.stroke();
        } else {
          ctx.strokeStyle = fc.isGlass ? "rgba(186, 230, 253, 0.32)" : "rgba(10, 12, 18, 0.34)";
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
      }

      // 5. 保時捷式上下柔和暗角漸層（確保頂部透明列與左下文字 100% 清晰易讀）
      const topScrim = ctx.createLinearGradient(0, 0, 0, 120);
      topScrim.addColorStop(0, "rgba(7, 8, 11, 0.76)");
      topScrim.addColorStop(1, "rgba(7, 8, 11, 0)");
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, w, 120);

      const botScrim = ctx.createLinearGradient(0, h - 240, 0, h);
      botScrim.addColorStop(0, "rgba(7, 8, 11, 0)");
      botScrim.addColorStop(0.55, "rgba(7, 8, 11, 0.56)");
      botScrim.addColorStop(1, "rgba(7, 8, 11, 0.88)");
      ctx.fillStyle = botScrim;
      ctx.fillRect(0, h - 240, w, 240);

      ctx.restore();
    }
  }

  function buildCamBasis(eye, target) {
    const fx = target[0] - eye[0], fy = target[1] - eye[1], fz = target[2] - eye[2];
    const fLen = Math.hypot(fx, fy, fz) || 1;
    const fwd = [fx / fLen, fy / fLen, fz / fLen];
    let rx = -fwd[2], ry = 0, rz = fwd[0];
    let rLen = Math.hypot(rx, ry, rz);
    if (rLen < 1e-5) { rx = 1; rz = 0; rLen = 1; }
    const right = [rx / rLen, 0, rz / rLen];
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0]
    ];
    return { eye, right, up, fwd };
  }

  function toCamSpace(p, cam) {
    const dx = p[0] - cam.eye[0], dy = p[1] - cam.eye[1], dz = p[2] - cam.eye[2];
    return [
      dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2],
      dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2],
      dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2]
    ];
  }

  function draw3dLine(ctx, a, b, cam, cx, cy, focal) {
    const ca = toCamSpace(a, cam);
    const cb = toCamSpace(b, cam);
    if (ca[2] < 0.4 || cb[2] < 0.4) return;
    ctx.beginPath();
    ctx.moveTo(cx + (ca[0] * focal) / ca[2], cy - (ca[1] * focal) / ca[2]);
    ctx.lineTo(cx + (cb[0] * focal) / cb[2], cy - (cb[1] * focal) / cb[2]);
    ctx.stroke();
  }

  window.ConstructionStage = ConstructionStage;
  window.CONSTRUCTION_STAGES = STAGES;
})();
