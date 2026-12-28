// 3D BIM Orbital & VR First-Person / Stereoscopic Canvas Engine
// Zero external dependencies, works offline and via file://

(function () {
  const BOX_VERTICES = [
    [0, 0, 0], [1, 0, 0], [1, 1, 0], [0, 1, 0],
    [0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]
  ];

  // Faces with outward normals for directional lighting
  const BOX_FACES = [
    { idx: [3, 2, 1, 0], n: [0, 0, -1], shade: 0.88 }, // North (-Z)
    { idx: [4, 5, 6, 7], n: [0, 0, 1],  shade: 0.96 }, // South (+Z)
    { idx: [0, 4, 7, 3], n: [-1, 0, 0], shade: 0.78 }, // West (-X)
    { idx: [1, 2, 6, 5], n: [1, 0, 0],  shade: 0.84 }, // East (+X)
    { idx: [3, 7, 6, 2], n: [0, 1, 0],  shade: 1.00 }, // Top (+Y)
    { idx: [0, 1, 5, 4], n: [0, -1, 0], shade: 0.65 }  // Bottom (-Y)
  ];

  function hexToRgb(hex) {
    const clean = (hex || "#94a3b8").replace("#", "");
    const num = parseInt(clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function shadeColor(hex, factor, alpha = 1) {
    const [r, g, b] = hexToRgb(hex);
    const rr = Math.min(255, Math.max(0, Math.round(r * factor)));
    const gg = Math.min(255, Math.max(0, Math.round(g * factor)));
    const bb = Math.min(255, Math.max(0, Math.round(b * factor)));
    return alpha < 1 ? `rgba(${rr},${gg},${bb},${alpha})` : `rgb(${rr},${gg},${bb})`;
  }

  // Build camera basis vectors (right, up, forward) where forward points into scene (+camZ)
  function buildCameraBasis(eye, target) {
    const fx = target[0] - eye[0];
    const fy = target[1] - eye[1];
    const fz = target[2] - eye[2];
    const fLen = Math.hypot(fx, fy, fz) || 1;
    const fwd = [fx / fLen, fy / fLen, fz / fLen];

    // World up = [0, 1, 0]; right = normalize(fwd x worldUp)
    let rx = -fwd[2];
    let ry = 0;
    let rz = fwd[0];
    let rLen = Math.hypot(rx, ry, rz);
    if (rLen < 1e-5) {
      rx = 1; ry = 0; rz = 0; rLen = 1;
    }
    const right = [rx / rLen, ry / rLen, rz / rLen];

    // up = right x fwd
    const up = [
      right[1] * fwd[2] - right[2] * fwd[1],
      right[2] * fwd[0] - right[0] * fwd[2],
      right[0] * fwd[1] - right[1] * fwd[0]
    ];

    return { eye, right, up, fwd };
  }

  function toCamSpace(p, cam) {
    const dx = p[0] - cam.eye[0];
    const dy = p[1] - cam.eye[1];
    const dz = p[2] - cam.eye[2];
    return [
      dx * cam.right[0] + dy * cam.right[1] + dz * cam.right[2],
      dx * cam.up[0] + dy * cam.up[1] + dz * cam.up[2],
      dx * cam.fwd[0] + dy * cam.fwd[1] + dz * cam.fwd[2]
    ];
  }

  // Sutherland-Hodgman clip polygon against z >= zNear
  function clipNearPlane(poly, zNear) {
    if (!poly.length) return [];
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const curr = poly[i];
      const prev = poly[(i + poly.length - 1) % poly.length];
      const currIn = curr[2] >= zNear;
      const prevIn = prev[2] >= zNear;
      if (currIn !== prevIn) {
        const t = (zNear - prev[2]) / (curr[2] - prev[2]);
        out.push([
          prev[0] + t * (curr[0] - prev[0]),
          prev[1] + t * (curr[1] - prev[1]),
          zNear
        ]);
      }
      if (currIn) out.push(curr);
    }
    return out;
  }

  function projectCamPt(cp, cx, cy, focal) {
    const invZ = focal / Math.max(0.05, cp[2]);
    return [cx + cp[0] * invZ, cy - cp[1] * invZ];
  }

  function pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1];
      const xj = pts[j][0], yj = pts[j][1];
      const intersect = ((yi > y) !== (yj > y)) && (x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-9) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  class Bim3DEngine {
    constructor(canvas3d, canvasVr) {
      this.canvas3d = canvas3d;
      this.ctx3d = canvas3d.getContext("2d");
      this.canvasVr = canvasVr;
      this.ctxVr = canvasVr.getContext("2d");
      this.last3dPolys = []; // For click hit-testing
    }

    resizeCanvas(canvas) {
      const rect = canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(100, Math.floor(rect.width));
      const h = Math.max(100, Math.floor(rect.height));
      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }
      return { w, h, dpr };
    }

    getFilteredElements(state) {
      const { project, activeLevel, visibleCategories, sectionCutY, build4d } = state;
      const levels = project.levels || [];
      const totalSlots = Math.max(1, levels.length) * 6 + 0.5;
      const catOrder = { Floor: 0, Column: 1, Wall: 2, Curtain: 3, MEP: 4, Furniture: 5 };
      return project.elements.filter((el) => {
        if (activeLevel !== "ALL" && el.level !== activeLevel) return false;
        if (!visibleCategories[el.category]) return false;
        if (el.box[1] >= sectionCutY) return false;
        if (build4d && build4d.enabled) {
          const lvlIdx = Math.max(0, levels.findIndex(l => l.code === el.level));
          const isRoof = (el.revitCategory || "").includes("Roof") || (el.name || "").includes("屋頂");
          const slot = isRoof ? (levels.length * 6) : (lvlIdx * 6 + (catOrder[el.category] ?? 3));
          if (slot / totalSlots > build4d.progress) return false;
        }
        return true;
      });
    }

    collectFaces(elements, cam, cx, cy, focal, sectionCutY, selectedId, renderMode) {
      const faces = [];
      const zNear = 0.2;

      for (const el of elements) {
        const [bx, by, bz, bw, rawBh, bd] = el.box;
        const bh = Math.min(rawBh, Math.max(0.05, sectionCutY - by));
        const isSelected = el.id === selectedId;
        const isCut = by + rawBh > sectionCutY;

        // World corners
        const worldVerts = BOX_VERTICES.map(([vx, vy, vz]) => [
          bx + vx * bw,
          by + vy * bh,
          bz + vz * bd
        ]);
        const camVerts = worldVerts.map(v => toCamSpace(v, cam));

        for (const f of BOX_FACES) {
          // Backface check using face normal in world space vs vector from face center to eye
          const v0 = worldVerts[f.idx[0]];
          const v2 = worldVerts[f.idx[2]];
          const fcx = (v0[0] + v2[0]) * 0.5;
          const fcy = (v0[1] + v2[1]) * 0.5;
          const fcz = (v0[2] + v2[2]) * 0.5;
          const toEyeX = cam.eye[0] - fcx;
          const toEyeY = cam.eye[1] - fcy;
          const toEyeZ = cam.eye[2] - fcz;
          const dot = toEyeX * f.n[0] + toEyeY * f.n[1] + toEyeZ * f.n[2];

          const isTransparent = renderMode === "xray" || renderMode === "wireframe" || (el.opacity && el.opacity < 1);
          if (!isTransparent && dot <= 0) continue;

          const clipped = clipNearPlane(f.idx.map(i => camVerts[i]), zNear);
          if (clipped.length < 3) continue;

          const screenPts = clipped.map(cp => projectCamPt(cp, cx, cy, focal));
          // Average depth for painter sort
          let sumZ = 0;
          let sumDist = 0;
          for (const cp of clipped) {
            sumZ += cp[2];
            sumDist += cp[0] * cp[0] + cp[1] * cp[1] + cp[2] * cp[2];
          }
          const avgDist = sumDist / clipped.length;

          faces.push({
            el,
            pts: screenPts,
            depth: avgDist,
            avgZ: sumZ / clipped.length,
            shade: f.shade,
            isSelected,
            isCutTop: isCut && f.n[1] === 1
          });
        }
      }

      // Painter's algorithm: far to near
      faces.sort((a, b) => b.depth - a.depth);
      return faces;
    }

    drawGridFloor(ctx, cam, cx, cy, focal, clipRect) {
      ctx.save();
      if (clipRect) {
        ctx.beginPath();
        ctx.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
        ctx.clip();
      }
      ctx.strokeStyle = "rgba(148, 163, 184, 0.16)";
      ctx.lineWidth = 1;
      const zNear = 0.25;

      const drawSeg = (a, b) => {
        const ca = toCamSpace(a, cam);
        const cb = toCamSpace(b, cam);
        if (ca[2] < zNear && cb[2] < zNear) return;
        let p1 = ca, p2 = cb;
        if (p1[2] < zNear) {
          const t = (zNear - p1[2]) / (p2[2] - p1[2]);
          p1 = [p1[0] + t * (p2[0] - p1[0]), p1[1] + t * (p2[1] - p1[1]), zNear];
        } else if (p2[2] < zNear) {
          const t = (zNear - p2[2]) / (p1[2] - p2[2]);
          p2 = [p2[0] + t * (p1[0] - p2[0]), p2[1] + t * (p1[1] - p2[1]), zNear];
        }
        const s1 = projectCamPt(p1, cx, cy, focal);
        const s2 = projectCamPt(p2, cx, cy, focal);
        ctx.beginPath();
        ctx.moveTo(s1[0], s1[1]);
        ctx.lineTo(s2[0], s2[1]);
        ctx.stroke();
      };

      for (let x = -16; x <= 16; x += 2) {
        drawSeg([x, -0.26, -12], [x, -0.26, 12]);
      }
      for (let z = -12; z <= 12; z += 2) {
        drawSeg([-16, -0.26, z], [16, -0.26, z]);
      }
      ctx.restore();
    }

    drawFaces(ctx, faces, renderMode) {
      for (const face of faces) {
        const { el, pts, shade, isSelected, isCutTop } = face;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.closePath();

        if (renderMode === "wireframe") {
          ctx.strokeStyle = isSelected ? "#38bdf8" : shadeColor(el.color, 1.05, 0.78);
          ctx.lineWidth = isSelected ? 1.8 : 0.9;
          ctx.stroke();
        } else {
          let alpha = el.opacity ?? 1;
          if (renderMode === "xray") alpha = Math.min(alpha, 0.28);
          if (isSelected) alpha = Math.max(alpha, 0.88);

          const fillCol = isCutTop
            ? "#f97316"
            : isSelected
              ? shadeColor("#3b82f6", shade * 1.1, alpha)
              : shadeColor(el.color, shade, alpha);

          ctx.fillStyle = fillCol;
          ctx.fill();

          ctx.strokeStyle = isSelected
            ? "#60a5fa"
            : renderMode === "xray"
              ? "rgba(148, 163, 184, 0.45)"
              : "rgba(15, 23, 42, 0.25)";
          ctx.lineWidth = isSelected ? 1.8 : 0.75;
          ctx.stroke();
        }
      }
    }

    render3D(state) {
      const { w, h, dpr } = this.resizeCanvas(this.canvas3d);
      const ctx = this.ctx3d;
      ctx.save();
      ctx.scale(dpr, dpr);

      // Background gradient
      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, "#0f172a");
      bg.addColorStop(1, "#1e293b");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const { cam3d, vr, project, renderMode, sectionCutY, selectedId, activeLevel } = state;
      const eye = [
        cam3d.target[0] + cam3d.dist * Math.cos(cam3d.pitch) * Math.sin(cam3d.yaw),
        cam3d.target[1] + cam3d.dist * Math.sin(cam3d.pitch),
        cam3d.target[2] + cam3d.dist * Math.cos(cam3d.pitch) * Math.cos(cam3d.yaw)
      ];
      const cam = buildCameraBasis(eye, cam3d.target);
      const focal = Math.min(w, h) * 1.05;
      const cx = w * 0.5;
      const cy = h * 0.5;

      this.drawGridFloor(ctx, cam, cx, cy, focal);

      const elements = this.getFilteredElements(state);
      const faces = this.collectFaces(elements, cam, cx, cy, focal, sectionCutY, selectedId, renderMode);
      this.drawFaces(ctx, faces, renderMode);
      this.last3dPolys = faces;

      // Draw live VR Camera / Avatar marker inside 3D model
      const levelObj = project.levels.find(l => l.code === vr.level) || project.levels[0];
      const vrBaseY = levelObj ? levelObj.elevation : 0;
      const vrHeadPos = [vr.x, vrBaseY + vr.eyeHeight, vr.z];
      const vrLookPos = [
        vr.x + Math.sin(vr.yaw) * 2.4,
        vrBaseY + vr.eyeHeight + Math.sin(vr.pitch) * 1.5,
        vr.z - Math.cos(vr.yaw) * 2.4
      ];
      const cHead = toCamSpace(vrHeadPos, cam);
      const cBase = toCamSpace([vr.x, vrBaseY, vr.z], cam);
      const cLook = toCamSpace(vrLookPos, cam);

      if (cHead[2] > 0.2 && cBase[2] > 0.2) {
        const sHead = projectCamPt(cHead, cx, cy, focal);
        const sBase = projectCamPt(cBase, cx, cy, focal);
        ctx.strokeStyle = "#10b981";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(sBase[0], sBase[1]);
        ctx.lineTo(sHead[0], sHead[1]);
        ctx.stroke();

        if (cLook[2] > 0.2) {
          const sLook = projectCamPt(cLook, cx, cy, focal);
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.moveTo(sHead[0], sHead[1]);
          ctx.lineTo(sLook[0], sLook[1]);
          ctx.stroke();
          ctx.setLineDash([]);
        }

        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(sHead[0], sHead[1], 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();

        ctx.font = "600 11px sans-serif";
        ctx.fillStyle = "#6ee7b7";
        ctx.fillText("VR Cam", sHead[0] + 8, sHead[1] - 6);
      }

      // Draw Issue Pins in 3D
      for (const iss of project.issues) {
        if (activeLevel !== "ALL" && iss.level !== activeLevel) continue;
        const lv = project.levels.find(l => l.code === iss.level);
        const iy = (lv ? lv.elevation : 0) + 2.2;
        const cp = toCamSpace([iss.x, iy, iss.z], cam);
        if (cp[2] <= 0.2) continue;
        const sp = projectCamPt(cp, cx, cy, focal);
        ctx.fillStyle = iss.severity === "high" ? "#ef4444" : iss.severity === "medium" ? "#f59e0b" : "#38bdf8";
        ctx.beginPath();
        ctx.arc(sp[0], sp[1], 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#fff";
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }

      ctx.restore();
      return elements.length;
    }

    pickElementAt(px, py) {
      // Iterate reverse (nearest to camera first)
      for (let i = this.last3dPolys.length - 1; i >= 0; i--) {
        const face = this.last3dPolys[i];
        if (pointInPoly(px, py, face.pts)) {
          return face.el;
        }
      }
      return null;
    }

    renderVR(state) {
      const { w, h, dpr } = this.resizeCanvas(this.canvasVr);
      const ctx = this.ctxVr;
      ctx.save();
      ctx.scale(dpr, dpr);

      const { vr, vrMode, project, selectedId } = state;
      const levelObj = project.levels.find(l => l.code === vr.level) || project.levels[0];
      const baseElev = levelObj ? levelObj.elevation : 0;
      const eyeY = baseElev + vr.eyeHeight;

      // Render all elements in building so user sees ceilings, upper floors, and adjacent spaces realistically
      const elements = project.elements.filter(el => state.visibleCategories[el.category]);

      const renderEye = (viewRect, eyeOffset) => {
        ctx.save();
        ctx.beginPath();
        ctx.rect(viewRect.x, viewRect.y, viewRect.w, viewRect.h);
        ctx.clip();

        // Sky & interior horizon gradient
        const horizonY = viewRect.y + viewRect.h * (0.5 + vr.pitch * 0.7);
        const skyGrad = ctx.createLinearGradient(0, viewRect.y, 0, viewRect.y + viewRect.h);
        skyGrad.addColorStop(0, "#1e3a5f");
        skyGrad.addColorStop(Math.max(0.05, Math.min(0.95, (horizonY - viewRect.y) / viewRect.h)), "#64748b");
        skyGrad.addColorStop(1, "#1e293b");
        ctx.fillStyle = skyGrad;
        ctx.fillRect(viewRect.x, viewRect.y, viewRect.w, viewRect.h);

        // Compute VR camera eye + target (yaw=0 looks toward -Z North)
        const rightX = Math.cos(vr.yaw);
        const rightZ = Math.sin(vr.yaw);
        const eye = [
          vr.x + rightX * eyeOffset,
          eyeY,
          vr.z + rightZ * eyeOffset
        ];
        const target = [
          eye[0] + Math.sin(vr.yaw) * Math.cos(vr.pitch),
          eye[1] + Math.sin(vr.pitch),
          eye[2] - Math.cos(vr.yaw) * Math.cos(vr.pitch)
        ];

        const cam = buildCameraBasis(eye, target);
        const focal = viewRect.h * 0.82;
        const cx = viewRect.x + viewRect.w * 0.5;
        const cy = viewRect.y + viewRect.h * 0.5;

        this.drawGridFloor(ctx, cam, cx, cy, focal, viewRect);

        const faces = this.collectFaces(elements, cam, cx, cy, focal, 99, selectedId, "shaded");
        this.drawFaces(ctx, faces, "shaded");

        // Floating Issue pins visible inside VR
        for (const iss of project.issues) {
          if (iss.level !== vr.level) continue;
          const cp = toCamSpace([iss.x, baseElev + 1.9, iss.z], cam);
          if (cp[2] <= 0.3) continue;
          const sp = projectCamPt(cp, cx, cy, focal);
          ctx.fillStyle = iss.severity === "high" ? "#ef4444" : iss.severity === "medium" ? "#f59e0b" : "#38bdf8";
          ctx.beginPath();
          ctx.arc(sp[0], sp[1], 7, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.font = "600 11px sans-serif";
          ctx.fillStyle = "#ffffff";
          ctx.fillText(iss.id, sp[0] + 10, sp[1] + 4);
        }

        // Per-eye centered VR reticle
        ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(cx, cy, 4.5, 0, Math.PI * 2);
        ctx.stroke();

        ctx.restore();
      };

      if (vrMode === "stereo") {
        const halfW = w * 0.5;
        renderEye({ x: 0, y: 0, w: halfW - 1, h }, -0.045);
        renderEye({ x: halfW + 1, y: 0, w: halfW - 1, h }, 0.045);

        // VR Headset vignette & center divider
        ctx.fillStyle = "#020617";
        ctx.fillRect(halfW - 2, 0, 4, h);
        ctx.font = "600 10.5px sans-serif";
        ctx.fillStyle = "rgba(226, 232, 240, 0.7)";
        ctx.fillText("L-EYE (WebXR SBS)", 12, 20);
        ctx.fillText("R-EYE (WebXR SBS)", halfW + 14, 20);
      } else {
        renderEye({ x: 0, y: 0, w, h }, 0);
      }

      ctx.restore();
    }
  }

  window.Bim3DEngine = Bim3DEngine;
})();
