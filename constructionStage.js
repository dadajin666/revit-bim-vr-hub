// RevitSync Hub — 首頁 3D 建築與 VR 空間互動展示舞台引擎
// 支援四種即時切換模式：
// 1. VR 空間互動展示 (vr，預設) — 第一人稱室內建築空間、動態移動/旋轉桌椅、3D XYZ Gizmo 與多人空間協作游標
// 2. 4D 縮時施工 (build) — 6 階段建築工地與塔吊建構動畫
// 3. 結構分層展開 (explode) — 各樓層垂直爆炸視圖
// 4. 日照立面環繞 (orbit) — 360° 晨昏光影環繞研究
// 遵循 prefers-reduced-motion 並在離開入口頁時自動停止迴圈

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

  const VR_MAT_PALETTES = [
    { nameEn: "Nero Marquina", nameZh: "黑白根大理石", top: "#242934", leg: "#14171f", accent: "#60a5fa" },
    { nameEn: "European White Oak", nameZh: "歐洲白橡木", top: "#b58b63", leg: "#23262e", accent: "#f59e0b" },
    { nameEn: "Fair-Faced Concrete", nameZh: "建築清水模", top: "#8d95a3", leg: "#1c2028", accent: "#38bdf8" }
  ];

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

  // 將已旋轉的 3D 長方體（以中心 cx, cy, cz 及 Y 軸旋轉角 rotY）加入繪製面片
  function pushRotatedBox(faces, cx, cy, cz, w, h, d, rotY, color, alpha, lightDir, cam, screenCx, screenCy, focal, opts = {}) {
    const hw = w * 0.5, hh = h * 0.5, hd = d * 0.5;
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const localVerts = [
      [-hw, -hh, -hd], [hw, -hh, -hd], [hw, hh, -hd], [-hw, hh, -hd],
      [-hw, -hh, hd],  [hw, -hh, hd],  [hw, hh, hd],  [-hw, hh, hd]
    ];
    const worldVerts = localVerts.map(([lx, ly, lz]) => [
      cx + lx * c - lz * s,
      cy + ly,
      cz + lx * s + lz * c
    ]);
    const camVerts = worldVerts.map(v => toCamSpace(v, cam));

    for (const f of BOX_FACES) {
      // 旋轉法向量
      const nx = f.n[0] * c - f.n[2] * s;
      const ny = f.n[1];
      const nz = f.n[0] * s + f.n[2] * c;

      const v0 = worldVerts[f.idx[0]];
      const v2 = worldVerts[f.idx[2]];
      const fcx = (v0[0] + v2[0]) * 0.5;
      const fcy = (v0[1] + v2[1]) * 0.5;
      const fcz = (v0[2] + v2[2]) * 0.5;
      const dotEye = (cam.eye[0] - fcx) * nx + (cam.eye[1] - fcy) * ny + (cam.eye[2] - fcz) * nz;
      if (!opts.doubleSide && dotEye <= 0) continue;

      const pts3d = f.idx.map(i => camVerts[i]);
      if (pts3d.some(p => p[2] < 0.25)) continue;

      const screenPts = pts3d.map(p => [screenCx + (p[0] * focal) / p[2], screenCy - (p[1] * focal) / p[2]]);
      let distSq = 0;
      for (const p of pts3d) distSq += p[0] * p[0] + p[1] * p[1] + p[2] * p[2];

      const nDotL = Math.max(0, nx * lightDir[0] + ny * lightDir[1] + nz * lightDir[2]);
      const shade = (opts.baseShade ?? 0.52) + nDotL * 0.54;

      faces.push({
        pts: screenPts,
        depth: distSq / pts3d.length,
        color,
        shade,
        alpha,
        isFresh: Boolean(opts.highlight),
        highlightColor: opts.highlightColor || "rgba(96, 165, 250, 0.85)",
        isGlass: Boolean(opts.isGlass),
        strokeColor: opts.strokeColor || null
      });
    }
  }

  // 繪製 3D 現代人體工學辦公椅（椅腳十字星、氣壓桿、座墊、靠背與扶手，支援即時滑動與旋轉！）
  function pushChair(faces, x, y, z, rotY, seatColor, frameColor, lightDir, cam, sx, sy, focal, highlight = false) {
    // 十字腳座
    pushRotatedBox(faces, x, y + 0.05, z, 0.62, 0.05, 0.08, rotY, frameColor, 0.96, lightDir, cam, sx, sy, focal);
    pushRotatedBox(faces, x, y + 0.05, z, 0.08, 0.05, 0.62, rotY, frameColor, 0.96, lightDir, cam, sx, sy, focal);
    // 氣壓中柱
    pushRotatedBox(faces, x, y + 0.24, z, 0.07, 0.36, 0.07, rotY, frameColor, 0.96, lightDir, cam, sx, sy, focal);
    // 座墊
    pushRotatedBox(faces, x, y + 0.46, z, 0.54, 0.08, 0.52, rotY, seatColor, 0.98, lightDir, cam, sx, sy, focal, { highlight });
    // 靠背（依 rotY 偏移後方）
    const bx = x - Math.sin(rotY) * 0.24;
    const bz = z - Math.cos(rotY) * 0.24;
    pushRotatedBox(faces, bx, y + 0.78, bz, 0.52, 0.56, 0.07, rotY, seatColor, 0.98, lightDir, cam, sx, sy, focal, { highlight });
    // 左右扶手
    const lx = x - Math.cos(rotY) * 0.26;
    const lz = z + Math.sin(rotY) * 0.26;
    const rx = x + Math.cos(rotY) * 0.26;
    const rz = z - Math.sin(rotY) * 0.26;
    pushRotatedBox(faces, lx, y + 0.62, lz, 0.05, 0.06, 0.38, rotY, frameColor, 0.95, lightDir, cam, sx, sy, focal);
    pushRotatedBox(faces, rx, y + 0.62, rz, 0.05, 0.06, 0.38, rotY, frameColor, 0.95, lightDir, cam, sx, sy, focal);
  }

  // 繪製 3D 建築事務所工作桌／會議桌（桌面、桌腳與薄型螢幕，支援即時平移動畫與材質切換！）
  function pushDesk(faces, x, y, z, w, d, rotY, topColor, legColor, lightDir, cam, sx, sy, focal, opts = {}) {
    const h = opts.height || 0.76;
    // 桌面
    pushRotatedBox(faces, x, y + h, z, w, 0.06, d, rotY, topColor, 0.98, lightDir, cam, sx, sy, focal, {
      highlight: opts.highlight,
      highlightColor: opts.highlightColor
    });
    // 四角纖細金屬桌腳
    const c = Math.cos(rotY), s = Math.sin(rotY);
    const ox = w * 0.44, oz = d * 0.42;
    const corners = [[-ox, -oz], [ox, -oz], [ox, oz], [-ox, oz]];
    for (const [lx, lz] of corners) {
      pushRotatedBox(faces, x + lx * c - lz * s, y + h * 0.5, z + lx * s + lz * c, 0.05, h, 0.05, rotY, legColor, 0.96, lightDir, cam, sx, sy, focal);
    }
    // 若開啟工作站螢幕，繪製極簡雙螢幕剪影（呼應 Spline 參考圖室內工作室氛圍）
    if (opts.withMonitor) {
      const mx = x - Math.sin(rotY) * 0.14;
      const mz = z - Math.cos(rotY) * 0.14;
      pushRotatedBox(faces, mx, y + h + 0.12, mz, 0.06, 0.20, 0.06, rotY, "#1f242e", 0.96, lightDir, cam, sx, sy, focal);
      pushRotatedBox(faces, mx, y + h + 0.36, mz, 0.66, 0.38, 0.04, rotY, "#12161f", 0.98, lightDir, cam, sx, sy, focal, {
        strokeColor: "rgba(148, 163, 184, 0.35)"
      });
    }
  }

  class ConstructionStage {
    constructor(canvas, getProject, onStateChange) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.getProject = getProject;
      this.onStateChange = onStateChange || (() => {});

      // 預設進入「VR 空間互動展示」模式（強調 VR 室內實境與桌椅動態交互優勢）
      this.mode = "vr"; // vr | build | explode | orbit
      this.reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      this.playing = !this.reducedMotion;
      this.progress = this.reducedMotion ? 1.0 : 0.08;
      this.explodeAmount = 0;
      this.sunPhase = 0.25;
      this.vrTime = 1.4;
      this.yaw = 0.62;
      this.pitch = 0.36;
      this.pointerX = 0;
      this.pointerY = 0;
      this.smoothPtrX = 0;
      this.smoothPtrY = 0;
      this.rafId = null;
      this.lastTime = 0;
      this.lastReportedStage = -1;
      this.lastReportedPct = -1;
      this.lastReportedMode = "";

      this.resize = this.resize.bind(this);
      this.loop = this.loop.bind(this);
      this.onPointerMove = this.onPointerMove.bind(this);
      window.addEventListener("resize", this.resize);
      window.addEventListener("pointermove", this.onPointerMove, { passive: true });
      this.resize();
    }

    onPointerMove(e) {
      if (!this.w || !this.h) return;
      this.pointerX = ((e.clientX / this.w) - 0.5) * 2;
      this.pointerY = ((e.clientY / this.h) - 0.5) * 2;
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
      if (force || this.mode !== this.lastReportedMode || idx !== this.lastReportedStage || Math.abs(pct - this.lastReportedPct) >= 2) {
        this.lastReportedMode = this.mode;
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
      window.removeEventListener("pointermove", this.onPointerMove);
    }

    loop(now) {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;

      // 滑鼠柔和視差追蹤（營造 VR 頭戴式微運鏡體感）
      this.smoothPtrX += (this.pointerX - this.smoothPtrX) * Math.min(1, dt * 4.5);
      this.smoothPtrY += (this.pointerY - this.smoothPtrY) * Math.min(1, dt * 4.5);

      if (this.playing) {
        if (this.mode === "vr") {
          this.vrTime += dt;
        } else if (this.mode === "build") {
          this.progress += dt * 0.085;
          if (this.progress > 1.18) this.progress = 0.02;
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
        const targetExp = this.mode === "explode" ? 1 : 0;
        if (Math.abs(this.explodeAmount - targetExp) > 0.005) {
          this.explodeAmount += (targetExp - this.explodeAmount) * Math.min(1, dt * 5);
        }
      }

      this.render();
      this.rafId = requestAnimationFrame(this.loop);
    }

    // ================= MODE 1（預設）：VR 室內空間實境與動態桌椅展示舞台 =================
    renderVrShowcase(ctx, w, h) {
      const t = this.vrTime;
      const isZh = window.I18N && window.I18N.getLang() === "zh";

      // 1. 現代建築室內空間光影底色（落地窗天光透入 + 清水模天花板與反光地坪）
      const skyGrad = ctx.createLinearGradient(0, 0, 0, h);
      skyGrad.addColorStop(0, "#141821");
      skyGrad.addColorStop(0.42, "#242b38");
      skyGrad.addColorStop(0.58, "#161a23");
      skyGrad.addColorStop(1, "#090b0f");
      ctx.fillStyle = skyGrad;
      ctx.fillRect(0, 0, w, h);

      // VR 第一人稱緩慢呼吸感運鏡 + 滑鼠微視差
      const camYaw = Math.sin(t * 0.28) * 0.22 + this.smoothPtrX * 0.14;
      const camPitch = -0.05 + Math.cos(t * 0.22) * 0.025 - this.smoothPtrY * 0.06;
      const eye = [
        Math.sin(t * 0.24) * 0.65 + this.smoothPtrX * 0.35,
        1.72 + Math.sin(t * 0.55) * 0.04,
        6.15 + Math.cos(t * 0.2) * 0.28
      ];
      const target = [
        eye[0] - Math.sin(camYaw) * 6.4,
        1.25 + Math.sin(camPitch) * 3.5,
        eye[2] - Math.cos(camYaw) * 6.4
      ];
      const cam = buildCamBasis(eye, target);
      const sx = w * 0.54;
      const sy = h * 0.49;
      const focal = Math.min(w, h) * 0.96;

      // 2. 落地帷幕玻璃窗外柔和建築天光與格柵投影
      const backZ = -4.2;
      const winTL = projectPt([-6.8, 3.85, backZ], cam, sx, sy, focal);
      const winTR = projectPt([6.8, 3.85, backZ], cam, sx, sy, focal);
      const winBR = projectPt([6.8, 0.0, backZ], cam, sx, sy, focal);
      const winBL = projectPt([-6.8, 0.0, backZ], cam, sx, sy, focal);
      if (winTL && winTR && winBR && winBL) {
        const winGrad = ctx.createLinearGradient(0, Math.min(winTL[1], winTR[1]), 0, Math.max(winBL[1], winBR[1]));
        winGrad.addColorStop(0, "rgba(186, 214, 245, 0.34)");
        winGrad.addColorStop(0.55, "rgba(226, 236, 248, 0.24)");
        winGrad.addColorStop(1, "rgba(42, 52, 68, 0.35)");
        ctx.beginPath();
        ctx.moveTo(winTL[0], winTL[1]);
        ctx.lineTo(winTR[0], winTR[1]);
        ctx.lineTo(winBR[0], winBR[1]);
        ctx.lineTo(winBL[0], winBL[1]);
        ctx.closePath();
        ctx.fillStyle = winGrad;
        ctx.fill();

        // 落地窗細膩深色鋁框分格（建築帷幕立面結構）
        ctx.strokeStyle = "rgba(15, 19, 27, 0.72)";
        ctx.lineWidth = 2.2;
        for (let wx = -6; wx <= 6; wx += 1.5) {
          draw3dLine(ctx, [wx, 0, backZ], [wx, 3.85, backZ], cam, sx, sy, focal);
        }
        for (let wy = 0.95; wy <= 3.8; wy += 0.95) {
          draw3dLine(ctx, [-6.8, wy, backZ], [6.8, wy, backZ], cam, sx, sy, focal);
        }
      }

      // 3. 室內清水模天花結構樑與線型吊燈光帶
      ctx.strokeStyle = "rgba(255, 255, 255, 0.08)";
      ctx.lineWidth = 1;
      for (let cz = -4; cz <= 4; cz += 2) {
        draw3dLine(ctx, [-7, 3.85, cz], [7, 3.85, cz], cam, sx, sy, focal);
      }
      // 室內地坪透視網格（對齊 VR 空間精準尺度）
      ctx.strokeStyle = "rgba(255, 255, 255, 0.085)";
      ctx.lineWidth = 1;
      for (let gx = -7; gx <= 7; gx += 1) {
        draw3dLine(ctx, [gx, 0, -4.2], [gx, 0, 5.5], cam, sx, sy, focal);
      }
      for (let gz = -4; gz <= 5; gz += 1) {
        draw3dLine(ctx, [-7, 0, gz], [7, 0, gz], cam, sx, sy, focal);
      }

      // 4. 動態室內桌椅配置動畫參數（桌椅滑動、旋轉、微浮空定位 + 材質輪換）
      const phase = t * 0.75;
      const matIdx = Math.floor((t * 0.22) % VR_MAT_PALETTES.length);
      const activeMat = VR_MAT_PALETTES[matIdx];

      // 中央主協作會議桌：平順左右微移 + 輕微懸浮定位效果（展現 VR 即時拖放佈局）
      const heroDeskX = Math.sin(phase * 0.65) * 0.42;
      const heroDeskZ = -0.35 + Math.cos(phase * 0.45) * 0.22;
      const heroDeskLift = Math.max(0, Math.sin(phase * 0.9)) * 0.14;
      const heroDeskRot = Math.sin(phase * 0.5) * 0.12;

      // 四把動態旋轉辦公椅：依時間輪流拉開、旋轉對向會議桌或轉向窗景
      const chair1Pull = 0.55 + Math.sin(phase * 0.95) * 0.28;
      const chair1Rot = 0.35 + Math.sin(phase * 1.15) * 0.55;

      const chair2Pull = 0.52 + Math.cos(phase * 0.85) * 0.30;
      const chair2Rot = -0.35 + Math.cos(phase * 1.05) * 0.62;

      const chair3Pull = 0.68 + Math.sin(phase * 0.8 + 1.8) * 0.24;
      const chair3Rot = Math.PI + Math.sin(phase * 0.9) * 0.48;

      const chair4Pull = 0.65 + Math.cos(phase * 0.75 + 2.2) * 0.26;
      const chair4Rot = Math.PI - 0.3 + Math.cos(phase * 1.1) * 0.52;

      // 左右兩側工作室雙人書桌（微節奏推移對齊）
      const leftDeskZ = -1.65 + Math.sin(phase * 0.55 + 1.0) * 0.32;
      const rightDeskZ = -1.45 + Math.cos(phase * 0.52) * 0.34;
      const sideChairLeftRot = 2.65 + Math.sin(phase * 1.3) * 0.55;
      const sideChairRightRot = -2.55 + Math.cos(phase * 1.2) * 0.58;

      // 繪製地面柔和投影圈（桌椅浮起定位時投影收縮，增強立體空間感）
      const drawFloorShadow = (fx, fz, radX, radZ, alpha) => {
        const pts = [];
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2;
          const p = projectPt([fx + Math.cos(a) * radX, 0.01, fz + Math.sin(a) * radZ], cam, sx, sy, focal);
          if (p) pts.push(p);
        }
        if (pts.length < 4) return;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
        ctx.closePath();
        ctx.fillStyle = `rgba(0, 0, 0, ${alpha.toFixed(3)})`;
        ctx.fill();
      };

      drawFloorShadow(heroDeskX, heroDeskZ, 1.35, 0.72, 0.36 - heroDeskLift * 0.8);
      drawFloorShadow(-3.2, leftDeskZ, 1.15, 0.6, 0.28);
      drawFloorShadow(3.15, rightDeskZ, 1.15, 0.6, 0.28);

      // 磁吸定位對齊虛線（當主桌移動時投影於地坪）
      ctx.save();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = "rgba(96, 165, 250, 0.48)";
      ctx.lineWidth = 1.2;
      draw3dLine(ctx, [heroDeskX - 1.5, 0.02, heroDeskZ], [heroDeskX + 1.5, 0.02, heroDeskZ], cam, sx, sy, focal);
      draw3dLine(ctx, [heroDeskX, 0.02, heroDeskZ - 1.3], [heroDeskX, 0.02, heroDeskZ + 1.3], cam, sx, sy, focal);
      ctx.restore();

      // 5. 組裝所有 3D 建築與動態家具面片並依深度排序繪製
      const faces = [];
      const lightDir = [0.22, 0.84, 0.49];

      // 室內清水模結構柱（左右兩側）
      pushRotatedBox(faces, -5.2, 1.92, -3.5, 0.55, 3.85, 0.55, 0, "#5e6573", 0.96, lightDir, cam, sx, sy, focal);
      pushRotatedBox(faces, 5.2, 1.92, -3.5, 0.55, 3.85, 0.55, 0, "#5e6573", 0.96, lightDir, cam, sx, sy, focal);
      pushRotatedBox(faces, -5.5, 1.92, 1.2, 0.55, 3.85, 0.55, 0, "#4f5664", 0.96, lightDir, cam, sx, sy, focal);
      pushRotatedBox(faces, 5.5, 1.92, 1.2, 0.55, 3.85, 0.55, 0, "#4f5664", 0.96, lightDir, cam, sx, sy, focal);

      // 懸吊線型建築燈具
      pushRotatedBox(faces, heroDeskX * 0.4, 3.25, -0.35, 2.6, 0.06, 0.12, 0, "#e2e8f0", 0.95, lightDir, cam, sx, sy, focal, { baseShade: 0.95 });

      // 左側建築工作站書桌 + 螢幕 + 動態旋轉椅
      pushDesk(faces, -3.15, 0, leftDeskZ, 1.95, 0.88, 0.14, "#d6dce5", "#272c38", lightDir, cam, sx, sy, focal, { withMonitor: true });
      pushChair(faces, -3.05 + Math.sin(phase * 0.7) * 0.25, 0, leftDeskZ + 0.86, sideChairLeftRot, "#1e232d", "#4b5563", lightDir, cam, sx, sy, focal);

      // 右側建築工作站書桌 + 螢幕 + 動態旋轉椅
      pushDesk(faces, 3.15, 0, rightDeskZ, 1.95, 0.88, -0.14, "#d6dce5", "#272c38", lightDir, cam, sx, sy, focal, { withMonitor: true });
      pushChair(faces, 3.05 + Math.cos(phase * 0.75) * 0.24, 0, rightDeskZ + 0.84, sideChairRightRot, "#1e232d", "#4b5563", lightDir, cam, sx, sy, focal);

      // 中央主角：可即時切換材質與拖放位移的協作中島桌 + 4 張動態滑動旋轉椅
      pushDesk(faces, heroDeskX, heroDeskLift, heroDeskZ, 2.35, 1.12, heroDeskRot, activeMat.top, activeMat.leg, lightDir, cam, sx, sy, focal, {
        highlight: true,
        highlightColor: activeMat.accent
      });
      // 中央桌面上的浮動建築量體模型（呼應第一張圖中央懸浮 3D 雕塑物件！）
      const sculpY = heroDeskLift + 1.38 + Math.sin(phase * 1.45) * 0.12;
      const sculpRot = t * 0.65;
      pushRotatedBox(faces, heroDeskX, sculpY, heroDeskZ, 0.56, 0.56, 0.56, sculpRot, "#3b82f6", 0.92, lightDir, cam, sx, sy, focal, {
        highlight: true,
        highlightColor: "rgba(147, 197, 253, 0.9)"
      });
      pushRotatedBox(faces, heroDeskX + Math.cos(sculpRot) * 0.42, sculpY + 0.18, heroDeskZ + Math.sin(sculpRot) * 0.42, 0.26, 0.26, 0.26, -sculpRot * 1.4, "#60a5fa", 0.88, lightDir, cam, sx, sy, focal);
      pushRotatedBox(faces, heroDeskX - Math.cos(sculpRot) * 0.45, sculpY - 0.12, heroDeskZ - Math.sin(sculpRot) * 0.45, 0.22, 0.22, 0.22, sculpRot * 1.6, "#93c5fd", 0.86, lightDir, cam, sx, sy, focal);

      // 四張圍繞主桌、會流暢滑移並旋轉的椅子
      pushChair(faces, heroDeskX - 0.62, 0, heroDeskZ + chair1Pull + 0.42, chair1Rot, "#252b36", "#525b6e", lightDir, cam, sx, sy, focal, true);
      pushChair(faces, heroDeskX + 0.65, 0, heroDeskZ + chair2Pull + 0.42, chair2Rot, "#252b36", "#525b6e", lightDir, cam, sx, sy, focal, false);
      pushChair(faces, heroDeskX - 0.62, 0, heroDeskZ - chair3Pull - 0.42, chair3Rot, "#2d3544", "#525b6e", lightDir, cam, sx, sy, focal, false);
      pushChair(faces, heroDeskX + 0.64, 0, heroDeskZ - chair4Pull - 0.42, chair4Rot, "#2d3544", "#525b6e", lightDir, cam, sx, sy, focal, false);

      faces.sort((a, b) => b.depth - a.depth);
      for (const fc of faces) {
        ctx.beginPath();
        ctx.moveTo(fc.pts[0][0], fc.pts[0][1]);
        for (let i = 1; i < fc.pts.length; i++) ctx.lineTo(fc.pts[i][0], fc.pts[i][1]);
        ctx.closePath();

        ctx.fillStyle = shadeRgba(fc.color, fc.shade, fc.alpha, 0);
        ctx.fill();

        if (fc.isFresh) {
          ctx.strokeStyle = fc.highlightColor || "rgba(96, 165, 250, 0.85)";
          ctx.lineWidth = 1.15;
          ctx.stroke();
        } else {
          ctx.strokeStyle = fc.strokeColor || "rgba(8, 10, 14, 0.36)";
          ctx.lineWidth = 0.7;
          ctx.stroke();
        }
      }

      // 6. 3D XYZ 變形軸心 Gizmo（呼應參考圖 1 的空間互動 3D 軸線）
      const gizmoOrigin = projectPt([heroDeskX, heroDeskLift + 0.82, heroDeskZ], cam, sx, sy, focal);
      const gizmoX = projectPt([heroDeskX + 0.85, heroDeskLift + 0.82, heroDeskZ], cam, sx, sy, focal);
      const gizmoY = projectPt([heroDeskX, heroDeskLift + 1.65, heroDeskZ], cam, sx, sy, focal);
      const gizmoZ = projectPt([heroDeskX, heroDeskLift + 0.82, heroDeskZ + 0.85], cam, sx, sy, focal);
      if (gizmoOrigin && gizmoX && gizmoY && gizmoZ) {
        const drawAxis = (to, color) => {
          ctx.beginPath();
          ctx.moveTo(gizmoOrigin[0], gizmoOrigin[1]);
          ctx.lineTo(to[0], to[1]);
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.2;
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(to[0], to[1], 4, 0, Math.PI * 2);
          ctx.fillStyle = color;
          ctx.fill();
        };
        drawAxis(gizmoX, "#f87171");
        drawAxis(gizmoY, "#34d399");
        drawAxis(gizmoZ, "#60a5fa");
        ctx.beginPath();
        ctx.arc(gizmoOrigin[0], gizmoOrigin[1], 5, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }

      // 7. 多人 VR 協作空間游標與即時材質標籤（呼應第一張圖的浮動協作標記）
      const drawSpatialTag = (worldPt, label, bgColor, textColor = "#ffffff") => {
        const p = projectPt(worldPt, cam, sx, sy, focal);
        if (!p || p[0] < 40 || p[0] > w - 40 || p[1] < 70 || p[1] > h - 140) return;
        ctx.save();
        // 小指標三角形
        ctx.beginPath();
        ctx.moveTo(p[0], p[1]);
        ctx.lineTo(p[0] + 11, p[1] + 5);
        ctx.lineTo(p[0] + 5, p[1] + 11);
        ctx.closePath();
        ctx.fillStyle = bgColor;
        ctx.fill();

        ctx.font = '600 11.5px Figtree, "PingFang TC", "Microsoft JhengHei", sans-serif';
        const tw = ctx.measureText(label).width;
        const bx = p[0] + 10, by = p[1] + 10, bw = tw + 16, bh = 23;
        ctx.fillStyle = bgColor;
        roundRect(ctx, bx, by, bw, bh, 999);
        ctx.fill();
        ctx.fillStyle = textColor;
        ctx.fillText(label, bx + 8, by + 15.5);
        ctx.restore();
      };

      drawSpatialTag(
        [heroDeskX - 0.85, heroDeskLift + 1.12, heroDeskZ + 0.52],
        isZh ? `業主 · ${activeMat.nameZh}` : `Owner · ${activeMat.nameEn}`,
        "#f59e0b",
        "#0a0b0e"
      );
      drawSpatialTag(
        [heroDeskX + 0.55, sculpY + 0.45, heroDeskZ - 0.15],
        isZh ? "建築師 · 即時動線" : "Architect · Live Flow",
        "#10b981",
        "#052e16"
      );
      drawSpatialTag(
        [heroDeskX + 1.15, 0.92, heroDeskZ + chair2Pull + 0.45],
        isZh ? "BIM · 家具定位" : "BIM · Spatial Snap",
        "#3b82f6",
        "#ffffff"
      );

      // 8. 上下柔和暗角漸層，確保頂部導覽列與左下標題 100% 清晰易讀
      const topScrim = ctx.createLinearGradient(0, 0, 0, 125);
      topScrim.addColorStop(0, "rgba(7, 8, 11, 0.82)");
      topScrim.addColorStop(1, "rgba(7, 8, 11, 0)");
      ctx.fillStyle = topScrim;
      ctx.fillRect(0, 0, w, 125);

      const botScrim = ctx.createLinearGradient(0, h - 250, 0, h);
      botScrim.addColorStop(0, "rgba(7, 8, 11, 0)");
      botScrim.addColorStop(0.55, "rgba(7, 8, 11, 0.62)");
      botScrim.addColorStop(1, "rgba(7, 8, 11, 0.92)");
      ctx.fillStyle = botScrim;
      ctx.fillRect(0, h - 250, w, 250);
    }

    getElementBuildProgress(el, levelIdx) {
      if (this.mode !== "build") return 1;
      const clampedProg = Math.min(1, this.progress);
      const catRank = CAT_ORDER[el.category] ?? 2;
      let startAt = 0;
      if (catRank === 0) {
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

      ctx.save();
      ctx.scale(dpr, dpr);

      if (this.mode === "vr") {
        this.renderVrShowcase(ctx, w, h);
        ctx.restore();
        return;
      }

      if (!proj || !Array.isArray(proj.elements)) { ctx.restore(); return; }

      // 建築 4D 施工 / 分層展開 / 日照立面模式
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

      const els = proj.elements.slice(0, 420);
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

      const screenCx = w < 780 ? w * 0.5 : w * 0.57;
      const screenCy = w < 780 ? h * 0.42 : h * 0.48;
      const focal = Math.min(w, h) * 1.16;

      const eye = [
        cx + dist * Math.cos(this.pitch) * Math.sin(this.yaw),
        cy + dist * Math.sin(this.pitch),
        cz + dist * Math.cos(this.pitch) * Math.cos(this.yaw)
      ];
      const cam = buildCamBasis(eye, [cx, cy, cz]);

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
        draw3dLine(ctx, [crX, minY, crZ], [crX, minY + crH, crZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [crX + 0.6, minY, crZ], [crX + 0.6, minY + crH - 1.2, crZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [counterX, minY + crH - 1.4, counterZ], [tipX, minY + crH - 1.4, tipZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [crX, minY + crH + 1.6, crZ], [tipX, minY + crH - 1.4, tipZ], cam, screenCx, screenCy, focal);
        draw3dLine(ctx, [crX, minY + crH + 1.6, crZ], [counterX, minY + crH - 1.4, counterZ], cam, screenCx, screenCy, focal);
        ctx.strokeStyle = `rgba(255, 255, 255, ${(0.35 * craneAlpha).toFixed(2)})`;
        ctx.lineWidth = 1;
        draw3dLine(ctx, [tipX * 0.7 + crX * 0.3, minY + crH - 1.4, tipZ * 0.7 + crZ * 0.3], [tipX * 0.7 + crX * 0.3, hookY, tipZ * 0.7 + crZ * 0.3], cam, screenCx, screenCy, focal);
      }

      const levels = proj.levels || [];
      const lvlIndexMap = new Map(levels.map((lv, i) => [lv.code, i]));
      const faces = [];

      const lightDir = this.mode === "orbit"
        ? [Math.cos(sunAngle), 0.72, Math.sin(sunAngle)]
        : [0.45, 0.78, 0.42];
      const lLen = Math.hypot(...lightDir) || 1;
      lightDir[0] /= lLen; lightDir[1] /= lLen; lightDir[2] /= lLen;

      for (const el of els) {
        if (!Array.isArray(el.box) || el.box.length < 6) continue;
        const lvlIdx = lvlIndexMap.get(el.level) ?? 0;
        const rawProg = this.getElementBuildProgress(el, lvlIdx);
        if (rawProg <= 0.005) continue;

        const eased = easeOutExpo(rawProg);
        let [bx, by, bz, bw, bh, bd] = el.box;

        const isRoof = (el.revitCategory || "").includes("Roof") || (el.name || "").includes("屋頂");
        const explodeShift = (lvlIdx + (isRoof ? 0.65 : 0)) * 2.75 * this.explodeAmount;
        by += explodeShift;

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
          ctx.strokeStyle = "rgba(244, 162, 128, 0.72)";
          ctx.lineWidth = 1.1;
          ctx.stroke();
        } else {
          ctx.strokeStyle = fc.isGlass ? "rgba(186, 230, 253, 0.32)" : "rgba(10, 12, 18, 0.34)";
          ctx.lineWidth = 0.65;
          ctx.stroke();
        }
      }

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

  function roundRect(ctx, x, y, w, h, r) {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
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

  function projectPt(pt, cam, cx, cy, focal) {
    const c = toCamSpace(pt, cam);
    if (c[2] < 0.25) return null;
    return [cx + (c[0] * focal) / c[2], cy - (c[1] * focal) / c[2]];
  }

  function draw3dLine(ctx, a, b, cam, cx, cy, focal) {
    const ca = toCamSpace(a, cam);
    const cb = toCamSpace(b, cam);
    if (ca[2] < 0.25 || cb[2] < 0.25) return;
    ctx.beginPath();
    ctx.moveTo(cx + (ca[0] * focal) / ca[2], cy - (ca[1] * focal) / ca[2]);
    ctx.lineTo(cx + (cb[0] * focal) / cb[2], cy - (cb[1] * focal) / cb[2]);
    ctx.stroke();
  }

  window.ConstructionStage = ConstructionStage;
  window.CONSTRUCTION_STAGES = STAGES;
})();
