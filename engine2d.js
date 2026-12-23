// Interactive 2D Architectural Floor Plan Engine (CAD-style Blueprint + Live VR Sync)

(function () {
  class Bim2DEngine {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d");
      this.drawnElements = [];
    }

    resize() {
      const rect = this.canvas.parentElement.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(100, Math.floor(rect.width));
      const h = Math.max(100, Math.floor(rect.height));
      if (this.canvas.width !== Math.floor(w * dpr) || this.canvas.height !== Math.floor(h * dpr)) {
        this.canvas.width = Math.floor(w * dpr);
        this.canvas.height = Math.floor(h * dpr);
      }
      return { w, h, dpr };
    }

    worldToScreen(wx, wz, cam2d, w, h) {
      return [
        w * 0.5 + (wx - cam2d.x) * cam2d.scale,
        h * 0.5 + (wz - cam2d.z) * cam2d.scale
      ];
    }

    screenToWorld(sx, sy, cam2d, w, h) {
      return [
        cam2d.x + (sx - w * 0.5) / cam2d.scale,
        cam2d.z + (sy - h * 0.5) / cam2d.scale
      ];
    }

    getPlanLevel(state) {
      return state.activeLevel === "ALL" ? state.vr.level : state.activeLevel;
    }

    render(state) {
      const { w, h, dpr } = this.resize();
      const ctx = this.ctx;
      const { project, cam2d, show2dGrid, visibleCategories, selectedId, vr, measurePoints } = state;
      const planLevel = this.getPlanLevel(state);
      const useWebIfc = Boolean(window.IfcWebEngine && window.IfcWebEngine.active);

      if (useWebIfc) {
        // 先以 Three.js 正交水平剖切渲染 1:1 真實 IFC 平面圖作為底圖
        window.IfcWebEngine.render2DUnderlay(this.canvas, state, planLevel);
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      if (!useWebIfc) {
        // Drafting paper background
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, 0, w, h);
      }

      // Background subtle 1m drafting grid
      if (show2dGrid) {
        ctx.strokeStyle = useWebIfc ? "rgba(148, 163, 184, 0.22)" : "#e2e8f0";
        ctx.lineWidth = 0.6;
        const minGx = Math.floor(cam2d.x - w / (2 * cam2d.scale)) - 1;
        const maxGx = Math.ceil(cam2d.x + w / (2 * cam2d.scale)) + 1;
        const minGz = Math.floor(cam2d.z - h / (2 * cam2d.scale)) - 1;
        const maxGz = Math.ceil(cam2d.z + h / (2 * cam2d.scale)) + 1;
        const step = (maxGx - minGx) > 60 ? 5 : 1;
        for (let gx = Math.floor(minGx / step) * step; gx <= maxGx; gx += step) {
          const [sx] = this.worldToScreen(gx, 0, cam2d, w, h);
          ctx.beginPath();
          ctx.moveTo(sx, 0);
          ctx.lineTo(sx, h);
          ctx.stroke();
        }
        for (let gz = Math.floor(minGz / step) * step; gz <= maxGz; gz += step) {
          const [, sz] = this.worldToScreen(0, gz, cam2d, w, h);
          ctx.beginPath();
          ctx.moveTo(0, sz);
          ctx.lineTo(w, sz);
          ctx.stroke();
        }
      }

      this.drawnElements = [];

      if (!useWebIfc) {
        // Draw Floor Slab footprint first
        const levelEls = project.elements.filter(el => el.level === planLevel && visibleCategories[el.category]);

        const order = { Floor: 1, Furniture: 2, Curtain: 3, Wall: 4, Column: 5, MEP: 6 };
        const sorted = [...levelEls].sort((a, b) => (order[a.category] || 3) - (order[b.category] || 3));

        for (const el of sorted) {
          const [bx, , bz, bw, , bd] = el.box;
          const [sx, sy] = this.worldToScreen(bx, bz, cam2d, w, h);
          const sw = bw * cam2d.scale;
          const sh = bd * cam2d.scale;
          const isSelected = el.id === selectedId;

          if (el.category === "Floor") {
            ctx.fillStyle = el.color === "#d97706" ? "#fef3c7" : "#ffffff";
            ctx.fillRect(sx, sy, sw, sh);
            ctx.strokeStyle = isSelected ? "#2563eb" : "#94a3b8";
            ctx.lineWidth = isSelected ? 2 : 1;
            ctx.strokeRect(sx, sy, sw, sh);
          } else if (el.category === "Wall") {
            ctx.fillStyle = isSelected ? "#2563eb" : "#334155";
            ctx.fillRect(sx, sy, Math.max(2, sw), Math.max(2, sh));
          } else if (el.category === "Column") {
            ctx.fillStyle = isSelected ? "#2563eb" : "#0f172a";
            ctx.fillRect(sx, sy, sw, sh);
          } else if (el.category === "Curtain") {
            ctx.fillStyle = isSelected ? "#2563eb" : "#bae6fd";
            ctx.fillRect(sx, sy, Math.max(3, sw), Math.max(3, sh));
            ctx.strokeStyle = "#0284c7";
            ctx.lineWidth = 1;
            ctx.strokeRect(sx, sy, Math.max(3, sw), Math.max(3, sh));
          } else if (el.category === "Furniture") {
            ctx.fillStyle = isSelected ? "rgba(37, 99, 235, 0.25)" : "rgba(16, 185, 129, 0.16)";
            ctx.fillRect(sx, sy, sw, sh);
            ctx.strokeStyle = isSelected ? "#2563eb" : "#059669";
            ctx.lineWidth = isSelected ? 2 : 1;
            ctx.strokeRect(sx, sy, sw, sh);
          } else if (el.category === "MEP") {
            ctx.save();
            ctx.setLineDash([5, 3]);
            ctx.fillStyle = isSelected ? "rgba(37, 99, 235, 0.35)" : "rgba(245, 158, 11, 0.28)";
            ctx.fillRect(sx, sy, Math.max(4, sw), Math.max(4, sh));
            ctx.strokeStyle = isSelected ? "#2563eb" : "#d97706";
            ctx.lineWidth = 1.4;
            ctx.strokeRect(sx, sy, Math.max(4, sw), Math.max(4, sh));
            ctx.restore();
          }

          if (el.category !== "Floor") {
            this.drawnElements.push({ el, x: sx, y: sy, w: Math.max(6, sw), h: Math.max(6, sh) });
          }
        }
      }

      // Doors with CAD swing arcs
      const doors = (project.doors || []).filter(d => d.level === planLevel);
      ctx.strokeStyle = "#0f172a";
      ctx.lineWidth = 1.1;
      for (const d of doors) {
        const [dx, dy] = this.worldToScreen(d.x, d.z, cam2d, w, h);
        const r = d.width * cam2d.scale;
        ctx.save();
        ctx.fillStyle = "#ffffff";
        if (d.dir === "in-north" || d.dir === "in-south") {
          ctx.fillRect(dx, dy - 3, r, 6);
          ctx.beginPath();
          ctx.moveTo(dx, dy);
          if (d.dir === "in-north") {
            ctx.lineTo(dx, dy - r);
            ctx.arc(dx, dy, r, -Math.PI / 2, 0);
          } else {
            ctx.lineTo(dx, dy + r);
            ctx.arc(dx, dy, r, Math.PI / 2, 0, true);
          }
          ctx.stroke();
        } else {
          ctx.fillRect(dx - 3, dy, 6, r);
          ctx.beginPath();
          ctx.moveTo(dx, dy);
          ctx.lineTo(dx + r, dy);
          ctx.arc(dx, dy, r, 0, Math.PI / 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Structural Grid Axes & Bubbles
      if (show2dGrid && project.gridAxes) {
        ctx.save();
        ctx.font = "700 11px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";

        const minZPos = project.gridAxes.z.length ? Math.min(...project.gridAxes.z.map(a => a.pos)) : -7;
        const maxZPos = project.gridAxes.z.length ? Math.max(...project.gridAxes.z.map(a => a.pos)) : 7;
        const minXPos = project.gridAxes.x.length ? Math.min(...project.gridAxes.x.map(a => a.pos)) : -10;
        const maxXPos = project.gridAxes.x.length ? Math.max(...project.gridAxes.x.map(a => a.pos)) : 10;

        const [topY] = [this.worldToScreen(0, minZPos - 1.8, cam2d, w, h)[1]];
        const [, botY] = this.worldToScreen(0, maxZPos + 1.5, cam2d, w, h);
        for (const ax of project.gridAxes.x) {
          const [sx] = this.worldToScreen(ax.pos, 0, cam2d, w, h);
          ctx.strokeStyle = "rgba(100, 116, 139, 0.45)";
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(sx, topY + 12);
          ctx.lineTo(sx, botY);
          ctx.stroke();
          ctx.setLineDash([]);

          // Axis bubble
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(sx, topY, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = "#0f172a";
          ctx.fillText(ax.label, sx, topY + 0.5);
        }

        const [leftX] = this.worldToScreen(minXPos - 2.2, 0, cam2d, w, h);
        const [rightX] = this.worldToScreen(maxXPos + 1.4, 0, cam2d, w, h);
        for (const az of project.gridAxes.z) {
          const [, sy] = this.worldToScreen(0, az.pos, cam2d, w, h);
          ctx.strokeStyle = "rgba(100, 116, 139, 0.45)";
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(leftX + 12, sy);
          ctx.lineTo(rightX, sy);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(leftX, sy, 10, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#475569";
          ctx.lineWidth = 1.2;
          ctx.stroke();
          ctx.fillStyle = "#0f172a";
          ctx.fillText(az.label, leftX, sy + 0.5);
        }
        ctx.restore();
      }

      // Room Labels
      const rooms = (project.rooms || []).filter(r => r.level === planLevel);
      ctx.save();
      ctx.textAlign = "center";
      for (const rm of rooms) {
        const [rx, ry] = this.worldToScreen(rm.x, rm.z, cam2d, w, h);
        ctx.fillStyle = "rgba(255, 255, 255, 0.88)";
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(rx - 52, ry - 18, 104, 34, 4);
        ctx.fill();
        ctx.stroke();

        ctx.font = "700 11px sans-serif";
        ctx.fillStyle = "#0f172a";
        ctx.fillText(`${rm.number} ${rm.name}`, rx, ry - 3);
        ctx.font = "600 10px Consolas, monospace";
        ctx.fillStyle = "#64748b";
        ctx.fillText(rm.area, rx, ry + 11);
      }
      ctx.restore();

      // Issue Markers on 2D Plan
      for (const iss of project.issues) {
        if (iss.level !== planLevel) continue;
        const [ix, iy] = this.worldToScreen(iss.x, iss.z, cam2d, w, h);
        ctx.fillStyle = iss.severity === "high" ? "#ef4444" : iss.severity === "medium" ? "#f59e0b" : "#0284c7";
        ctx.beginPath();
        ctx.arc(ix, iy, 6.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.font = "700 10px sans-serif";
        ctx.fillStyle = "#0f172a";
        ctx.fillText(iss.id, ix + 9, iy + 3);
      }

      // Live VR Camera Position & Viewing Frustum Cone
      if (vr.level === planLevel || state.activeLevel === "ALL") {
        const [vx, vy] = this.worldToScreen(vr.x, vr.z, cam2d, w, h);
        // yaw=0 points North (-Z -> screen -Y)
        const dirAngle = vr.yaw - Math.PI / 2;
        const fovHalf = 0.52;
        const coneLen = 3.4 * cam2d.scale;

        ctx.save();
        const grad = ctx.createRadialGradient(vx, vy, 2, vx, vy, coneLen);
        grad.addColorStop(0, "rgba(16, 185, 129, 0.48)");
        grad.addColorStop(1, "rgba(16, 185, 129, 0.03)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.arc(vx, vy, coneLen, dirAngle - fovHalf, dirAngle + fovHalf);
        ctx.closePath();
        ctx.fill();

        // Center gaze ray
        ctx.strokeStyle = "#059669";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(vx, vy);
        ctx.lineTo(vx + Math.cos(dirAngle) * coneLen * 0.85, vy + Math.sin(dirAngle) * coneLen * 0.85);
        ctx.stroke();

        // Avatar circle
        ctx.fillStyle = "#10b981";
        ctx.beginPath();
        ctx.arc(vx, vy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();
      }

      // Distance Measurement Line
      if (measurePoints && measurePoints.length > 0) {
        const pts = measurePoints.map(p => this.worldToScreen(p.x, p.z, cam2d, w, h));
        ctx.save();
        ctx.fillStyle = "#dc2626";
        pts.forEach(([px, py]) => {
          ctx.beginPath();
          ctx.arc(px, py, 4.5, 0, Math.PI * 2);
          ctx.fill();
        });
        if (pts.length === 2) {
          ctx.strokeStyle = "#dc2626";
          ctx.lineWidth = 2;
          ctx.setLineDash([5, 3]);
          ctx.beginPath();
          ctx.moveTo(pts[0][0], pts[0][1]);
          ctx.lineTo(pts[1][0], pts[1][1]);
          ctx.stroke();
          ctx.setLineDash([]);

          const dist = Math.hypot(measurePoints[1].x - measurePoints[0].x, measurePoints[1].z - measurePoints[0].z);
          const mx = (pts[0][0] + pts[1][0]) * 0.5;
          const my = (pts[0][1] + pts[1][1]) * 0.5;
          ctx.fillStyle = "#0f172a";
          ctx.fillRect(mx - 28, my - 11, 56, 20);
          ctx.fillStyle = "#ffffff";
          ctx.font = "700 11px Consolas, monospace";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`${dist.toFixed(2)} m`, mx, my - 1);
        }
        ctx.restore();
      }

      ctx.restore();
    }

    pickElementAt(sx, sy) {
      for (let i = this.drawnElements.length - 1; i >= 0; i--) {
        const item = this.drawnElements[i];
        if (sx >= item.x && sx <= item.x + item.w && sy >= item.y && sy <= item.y + item.h) {
          return item.el;
        }
      }
      return null;
    }
  }

  window.Bim2DEngine = Bim2DEngine;
})();
