// RevitSync Hub — Synchronized 3D BIM, 2D Floor Plan & VR Application Controller

(function () {
  const project = structuredClone(window.DEFAULT_BIM_PROJECT);

  let portal;
  function safe(value) {
    const node = document.createElement("span");
    node.textContent = value ?? "";
    return node.innerHTML.replaceAll('"', '&quot;');
  }
  const state = {
    sample: project,
    project,
    layout: "tri", // tri | dual | 3d | 2d | vr
    activeLevel: "ALL", // ALL | 1F | 2F | 3F
    visibleCategories: {
      Wall: true,
      Column: true,
      Curtain: true,
      Floor: true,
      MEP: true,
      Furniture: true
    },
    renderMode: "shaded", // shaded | xray | wireframe
    sectionCutY: 12.0,
    selectedId: null,
    cam3d: {
      yaw: 0.65,
      pitch: 0.42,
      dist: 27,
      target: [0, 4.5, 0]
    },
    cam2d: {
      x: -0.4,
      z: -0.4,
      scale: 13.5
    },
    show2dGrid: true,
    tool2d: "teleport", // teleport | measure
    measurePoints: [],
    vr: {
      level: "1F",
      x: -1.5,
      z: 5.4,
      yaw: 0.32,
      pitch: -0.02,
      eyeHeight: 1.65
    },
    vrMode: "mono", // mono | stereo
    ws: null
  };

  const canvas3d = document.getElementById("canvas3d");
  const canvas2d = document.getElementById("canvas2d");
  const canvasVr = document.getElementById("canvasVr");

  const engine3d = new Bim3DEngine(canvas3d, canvasVr);
  const engine2d = new Bim2DEngine(canvas2d);

  // ================= LOGGING & BRIDGE =================
  function logSync(msg) {
    const logEl = document.getElementById("syncLog");
    if (!logEl) return;
    const time = new Date().toLocaleTimeString("zh-Hant", { hour12: false });
    const line = document.createElement("div");
    line.textContent = `[${time}] ${msg}`;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function broadcastSync(eventType, payload) {
    if (state.ws && state.ws.readyState === WebSocket.OPEN) {
      state.ws.send(JSON.stringify({ type: eventType, payload, ts: Date.now() }));
    }
  }

  // ================= RENDER LOOP =================
  let dirty = true;
  function requestRender() {
    dirty = true;
  }

  function tick() {
    if (dirty && !document.querySelector(".app-shell").hidden && !document.getElementById("hub").hidden) {
      dirty = false;
      const layout = state.layout;
      if (layout === "tri" || layout === "dual" || layout === "3d") {
        const count = engine3d.render3D(state);
        const modeMap = { shaded: "實體", xray: "透視", wireframe: "線框" };
        document.getElementById("hud3dInfo").textContent =
          `視角: ${modeMap[state.renderMode]} | 樓層: ${state.activeLevel} | 顯示構件: ${count}`;
      }
      if (layout === "tri" || layout === "dual" || layout === "2d") {
        engine2d.render(state);
        const planLvl = engine2d.getPlanLevel(state);
        const lvlInfo = state.project.levels.find(l => l.code === planLvl);
        document.getElementById("planLevelTitle").textContent =
          lvlInfo ? `${lvlInfo.code} ${lvlInfo.name}` : planLvl;
        document.getElementById("hud2dInfo").textContent =
          `樓層: ${planLvl} | 縮放: ${Math.round((state.cam2d.scale / 13.5) * 100)}% | 點擊可傳送 VR 或選取構件`;
      }
      if (layout === "tri" || layout === "vr") {
        engine3d.renderVR(state);
        const deg = Math.round(((state.vr.yaw * 180) / Math.PI) % 360);
        const normDeg = deg < 0 ? deg + 360 : deg;
        document.getElementById("hudVrInfo").textContent =
          `位置: X ${state.vr.x.toFixed(1)}m, Z ${state.vr.z.toFixed(1)}m | 樓層: ${state.vr.level} | 方位: ${normDeg}°`;
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  window.addEventListener("resize", requestRender);

  // ================= LAYOUT & LEVEL CONTROLS =================
  document.querySelectorAll(".view-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".view-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.layout = btn.dataset.layout;
      const grid = document.getElementById("viewportGrid");
      grid.className = `viewport-grid layout-${state.layout}`;
      setTimeout(requestRender, 20);
    });
  });

  function setLevel(lvlCode) {
    if (portal && portal.room?.level !== lvlCode) portal.room = null;
    if (lvlCode !== state.activeLevel) selectElement(null);
    state.activeLevel = lvlCode;
    document.querySelectorAll(".level-item").forEach(b => {
      b.classList.toggle("active", b.dataset.level === lvlCode);
    });
    if (lvlCode !== "ALL") {
      state.vr.level = lvlCode;
    }
    requestRender();
    logSync(`切換檢視樓層 -> ${lvlCode}`);
  }

  document.querySelectorAll(".level-item").forEach(btn => {
    btn.addEventListener("click", () => setLevel(btn.dataset.level));
  });

  document.getElementById("toggleLeftSidebar").addEventListener("click", () => {
    const sb = document.getElementById("leftSidebar");
    sb.classList.toggle("collapsed");
    document.getElementById("toggleLeftSidebar").textContent = sb.classList.contains("collapsed") ? "⟩" : "⟨";
    setTimeout(requestRender, 220);
  });

  // Category filters
  document.querySelectorAll("#layerList input[type='checkbox']").forEach(cb => {
    cb.addEventListener("change", () => {
      state.visibleCategories[cb.dataset.category] = cb.checked;
      requestRender();
    });
  });

  document.getElementById("btnResetLayers").addEventListener("click", () => {
    document.querySelectorAll("#layerList input[type='checkbox']").forEach(cb => {
      cb.checked = true;
      state.visibleCategories[cb.dataset.category] = true;
    });
    requestRender();
  });

  // ================= WAYPOINTS =================
  function renderWaypoints() {
    const list = document.getElementById("waypointList");
    list.innerHTML = "";
    state.project.waypoints.forEach(wp => {
      const btn = document.createElement("button");
      btn.className = "waypoint-btn";
      btn.innerHTML = `
        <div class="waypoint-top">
          <span>${safe(wp.name)}</span>
          <span class="waypoint-lvl">${safe(wp.level)}</span>
        </div>
        <div class="waypoint-sub">${safe(wp.desc)}</div>
      `;
      btn.addEventListener("click", () => {
        setLevel(wp.level);
        if (wp.level !== "ALL") state.vr.level = wp.level;
        Object.assign(state.vr, wp.vr);
        Object.assign(state.cam3d, wp.cam3d);
        requestRender();
        logSync(`套用聯動視角: ${safe(wp.name)}`);
      });
      list.appendChild(btn);
    });
  }
  renderWaypoints();

  // ================= SELECTION & PROPERTIES INSPECTOR =================
  function selectElement(el) {
    state.selectedId = el ? el.id : null;
    portal?.refreshInfo();
    const emptyBox = document.getElementById("noSelectionBox");
    const detailsBox = document.getElementById("selectionDetails");

    if (!el) {
      emptyBox.hidden = false;
      detailsBox.hidden = true;
      requestRender();
      return;
    }

    emptyBox.hidden = true;
    detailsBox.hidden = false;

    document.getElementById("propCategory").textContent = el.revitCategory || el.category;
    document.getElementById("propName").textContent = el.name;
    document.getElementById("propId").textContent = el.id;
    document.getElementById("propLevel").textContent = el.level;

    const [bx, by, bz, bw, bh, bd] = el.box;
    const rows = [
      ["族群類型", el.family || "-"],
      ["材質設定", el.material || "-"],
      ["幾何尺寸", `${bw.toFixed(2)} × ${bd.toFixed(2)} × H ${bh.toFixed(2)} m`],
      ["空間座標", `X:${bx.toFixed(1)} Y:${by.toFixed(1)} Z:${bz.toFixed(1)}`],
      ["表面積 / 面積", el.area || "-"],
      ["體積", el.volume || "-"],
      ["工程階段", el.phase || "新建工程"]
    ];

    const table = document.getElementById("propTable");
    table.innerHTML = rows.map(([k, v]) =>
      `<div class="prop-row"><div class="prop-key">${k}</div><div class="prop-val">${safe(v)}</div></div>`
    ).join("");

    // Switch to Properties tab
    activateRightTab("properties");
    requestRender();
    broadcastSync("elementSelected", { id: el.id, name: el.name });
    logSync(`選取構件 ${el.id} (${el.name})`);
  }

  document.getElementById("btnClearSelection").addEventListener("click", () => selectElement(null));

  document.getElementById("btnFocusSelected").addEventListener("click", () => {
    const el = state.project.elements.find(e => e.id === state.selectedId);
    if (!el) return;
    const [bx, by, bz, bw, bh, bd] = el.box;
    const cx = bx + bw * 0.5;
    const cy = by + bh * 0.5;
    const cz = bz + bd * 0.5;

    setLevel(el.level);
    state.cam3d.target = [cx, cy, cz];
    state.cam3d.dist = Math.max(10, Math.max(bw, bd) * 2.4);
    state.cam2d.x = cx;
    state.cam2d.z = cz;

    // Position VR 2.5m away looking toward element center
    const vx = cx - 2.6;
    const vz = cz + 2.6;
    state.vr.level = el.level;
    state.vr.x = vx;
    state.vr.z = vz;
    state.vr.yaw = Math.atan2(cx - vx, -(cz - vz));
    requestRender();
    logSync(`三視圖對焦至 ${el.id}`);
  });

  // ================= 3D INTERACTIONS =================
  document.querySelectorAll("#renderModeGroup .seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#renderModeGroup .seg-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.renderMode = btn.dataset.mode;
      requestRender();
    });
  });

  const sectionSlider = document.getElementById("sectionCutSlider");
  sectionSlider.addEventListener("input", () => {
    const val = parseFloat(sectionSlider.value);
    state.sectionCutY = val;
    document.getElementById("sectionCutVal").textContent = val >= 11.8 ? "全高" : `${val.toFixed(1)}m`;
    requestRender();
  });

  document.querySelectorAll(".quick-cam-bar .hud-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = btn.dataset.preset;
      state.cam3d.target = [0, 4.5, 0];
      if (p === "iso") { state.cam3d.yaw = 0.65; state.cam3d.pitch = 0.42; state.cam3d.dist = 27; }
      if (p === "top") { state.cam3d.yaw = 0.0; state.cam3d.pitch = 1.48; state.cam3d.dist = 28; }
      if (p === "front") { state.cam3d.yaw = 0.0; state.cam3d.pitch = 0.08; state.cam3d.dist = 26; }
      if (p === "right") { state.cam3d.yaw = Math.PI / 2; state.cam3d.pitch = 0.08; state.cam3d.dist = 28; }
      requestRender();
    });
  });

  document.getElementById("btnReset3dCam").addEventListener("click", () => {
    state.cam3d = { yaw: 0.65, pitch: 0.42, dist: 27, target: [0, 4.5, 0] };
    sectionSlider.value = 12;
    state.sectionCutY = 12;
    document.getElementById("sectionCutVal").textContent = "全高";
    requestRender();
  });

  let drag3d = null;
  canvas3d.addEventListener("contextmenu", e => e.preventDefault());
  canvas3d.addEventListener("mousedown", e => {
    drag3d = { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, btn: e.button, shift: e.shiftKey };
  });
  window.addEventListener("mousemove", e => {
    if (!drag3d) return;
    const dx = e.clientX - drag3d.x;
    const dy = e.clientY - drag3d.y;
    drag3d.x = e.clientX;
    drag3d.y = e.clientY;

    if (drag3d.btn === 2 || drag3d.shift) {
      const rightX = Math.cos(state.cam3d.yaw);
      const rightZ = -Math.sin(state.cam3d.yaw);
      const panSpeed = state.cam3d.dist * 0.0018;
      state.cam3d.target[0] -= dx * panSpeed * rightX;
      state.cam3d.target[2] -= dx * panSpeed * rightZ;
      state.cam3d.target[1] += dy * panSpeed;
    } else {
      state.cam3d.yaw -= dx * 0.008;
      state.cam3d.pitch = Math.max(-0.2, Math.min(1.5, state.cam3d.pitch + dy * 0.008));
    }
    requestRender();
  });
  window.addEventListener("mouseup", e => {
    if (!drag3d) return;
    const moved = Math.hypot(e.clientX - drag3d.startX, e.clientY - drag3d.startY);
    if (moved < 4 && drag3d.btn === 0) {
      const rect = canvas3d.getBoundingClientRect();
      const picked = engine3d.pickElementAt(e.clientX - rect.left, e.clientY - rect.top);
      selectElement(picked);
    }
    drag3d = null;
  });
  canvas3d.addEventListener("wheel", e => {
    e.preventDefault();
    state.cam3d.dist = Math.max(6, Math.min(60, state.cam3d.dist + e.deltaY * 0.02));
    requestRender();
  }, { passive: false });

  // ================= 2D FLOOR PLAN INTERACTIONS =================
  document.getElementById("btn2dTeleport").addEventListener("click", () => {
    state.tool2d = "teleport";
    document.getElementById("btn2dTeleport").classList.add("active");
    document.getElementById("btn2dMeasure").classList.remove("active");
  });
  document.getElementById("btn2dMeasure").addEventListener("click", () => {
    state.tool2d = "measure";
    state.measurePoints = [];
    document.getElementById("measureBadge").hidden = true;
    document.getElementById("btn2dMeasure").classList.add("active");
    document.getElementById("btn2dTeleport").classList.remove("active");
    requestRender();
  });
  document.getElementById("btnClearMeasure").addEventListener("click", () => {
    state.measurePoints = [];
    document.getElementById("measureBadge").hidden = true;
    requestRender();
  });
  document.getElementById("btn2dGrid").addEventListener("click", () => {
    state.show2dGrid = !state.show2dGrid;
    document.getElementById("btn2dGrid").classList.toggle("active", state.show2dGrid);
    requestRender();
  });
  document.getElementById("btn2dGrid").classList.add("active");

  function fit2dCam() {
    const rect = canvas2d.parentElement.getBoundingClientRect();
    const fitScale = Math.max(9, Math.min(36, Math.min((rect.width || 400) / 27, (rect.height || 300) / 20)));
    state.cam2d = { x: -0.4, z: -0.4, scale: fitScale };
    requestRender();
  }
  setTimeout(fit2dCam, 40);

  document.getElementById("btnReset2dCam").addEventListener("click", fit2dCam);

  let drag2d = null;
  canvas2d.addEventListener("contextmenu", e => e.preventDefault());
  canvas2d.addEventListener("mousedown", e => {
    const rect = canvas2d.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;
    const [wx, wz] = engine2d.screenToWorld(sx, sy, state.cam2d, rect.width, rect.height);
    drag2d = { startX: sx, startY: sy, lastX: sx, lastY: sy, wx, wz, btn: e.button, aiming: false };
  });
  window.addEventListener("mousemove", e => {
    if (!drag2d) return;
    const rect = canvas2d.getBoundingClientRect();
    const sx = e.clientX - rect.left;
    const sy = e.clientY - rect.top;

    if (drag2d.btn === 2 || drag2d.btn === 1) {
      state.cam2d.x -= (sx - drag2d.lastX) / state.cam2d.scale;
      state.cam2d.z -= (sy - drag2d.lastY) / state.cam2d.scale;
      drag2d.lastX = sx;
      drag2d.lastY = sy;
      requestRender();
    } else if (drag2d.btn === 0 && state.tool2d === "teleport") {
      const distPx = Math.hypot(sx - drag2d.startX, sy - drag2d.startY);
      if (distPx > 6) {
        drag2d.aiming = true;
        const [tx, tz] = engine2d.screenToWorld(sx, sy, state.cam2d, rect.width, rect.height);
        state.vr.level = engine2d.getPlanLevel(state);
        state.vr.x = drag2d.wx;
        state.vr.z = drag2d.wz;
        state.vr.yaw = Math.atan2(tx - drag2d.wx, -(tz - drag2d.wz));
        requestRender();
      }
    }
  });
  window.addEventListener("mouseup", e => {
    if (!drag2d) return;
    if (drag2d.btn === 0 && !drag2d.aiming) {
      const rect = canvas2d.getBoundingClientRect();
      const sx = e.clientX - rect.left;
      const sy = e.clientY - rect.top;
      const [wx, wz] = engine2d.screenToWorld(sx, sy, state.cam2d, rect.width, rect.height);

      if (state.tool2d === "measure") {
        if (state.measurePoints.length >= 2) state.measurePoints = [];
        state.measurePoints.push({ x: wx, z: wz });
        if (state.measurePoints.length === 2) {
          const d = Math.hypot(state.measurePoints[1].x - state.measurePoints[0].x, state.measurePoints[1].z - state.measurePoints[0].z);
          document.getElementById("measureValue").textContent = `${d.toFixed(2)} m`;
          document.getElementById("measureBadge").hidden = false;
        }
        requestRender();
      } else {
        const picked = engine2d.pickElementAt(sx, sy);
        if (picked) {
          selectElement(picked);
        } else {
          state.vr.level = engine2d.getPlanLevel(state);
          state.vr.x = wx;
          state.vr.z = wz;
          requestRender();
          broadcastSync("vrTeleport", state.vr);
          logSync(`從 2D 平面圖傳送 VR 至 (${wx.toFixed(1)}, ${wz.toFixed(1)})`);
        }
      }
    }
    drag2d = null;
  });

  canvas2d.addEventListener("wheel", e => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.12 : 0.89;
    state.cam2d.scale = Math.max(8, Math.min(70, state.cam2d.scale * factor));
    requestRender();
  }, { passive: false });

  // ================= VR INTERACTIONS =================
  document.querySelectorAll("#vrModeGroup .seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#vrModeGroup .seg-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.vrMode = btn.dataset.vrmode;
      requestRender();
    });
  });

  document.getElementById("vrEyeHeight").addEventListener("change", e => {
    state.vr.eyeHeight = parseFloat(e.target.value);
    requestRender();
  });

  let dragVr = null;
  canvasVr.addEventListener("mousedown", e => {
    dragVr = { x: e.clientX, y: e.clientY };
  });
  window.addEventListener("mousemove", e => {
    if (!dragVr) return;
    const dx = e.clientX - dragVr.x;
    const dy = e.clientY - dragVr.y;
    dragVr.x = e.clientX;
    dragVr.y = e.clientY;
    state.vr.yaw += dx * 0.006;
    state.vr.pitch = Math.max(-0.8, Math.min(0.8, state.vr.pitch - dy * 0.005));
    requestRender();
  });
  window.addEventListener("mouseup", () => { dragVr = null; });

  function moveVr(action) {
    const step = 0.45;
    const turn = 0.14;
    if (action === "forward") {
      state.vr.x += Math.sin(state.vr.yaw) * step;
      state.vr.z -= Math.cos(state.vr.yaw) * step;
    } else if (action === "backward") {
      state.vr.x -= Math.sin(state.vr.yaw) * step;
      state.vr.z += Math.cos(state.vr.yaw) * step;
    } else if (action === "left") {
      state.vr.x -= Math.cos(state.vr.yaw) * step;
      state.vr.z -= Math.sin(state.vr.yaw) * step;
    } else if (action === "right") {
      state.vr.x += Math.cos(state.vr.yaw) * step;
      state.vr.z += Math.sin(state.vr.yaw) * step;
    } else if (action === "turnLeft") {
      state.vr.yaw -= turn;
    } else if (action === "turnRight") {
      state.vr.yaw += turn;
    }
    requestRender();
  }

  let dpadTimer = null;
  document.querySelectorAll(".dpad-btn").forEach(btn => {
    const startMove = () => {
      moveVr(btn.dataset.move);
      clearInterval(dpadTimer);
      dpadTimer = setInterval(() => moveVr(btn.dataset.move), 70);
    };
    const stopMove = () => clearInterval(dpadTimer);
    btn.addEventListener("mousedown", startMove);
    btn.addEventListener("mouseup", stopMove);
    btn.addEventListener("mouseleave", stopMove);
  });

  window.addEventListener("keydown", e => {
    if (!["model","tour"].includes(portal?.page) || !issueModal.hidden) return;
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) return;
    const k = e.key.toLowerCase();
    if (k === "w" || k === "arrowup") moveVr("forward");
    else if (k === "s" || k === "arrowdown") moveVr("backward");
    else if (k === "a") moveVr("left");
    else if (k === "d") moveVr("right");
    else if (k === "q" || k === "arrowleft") moveVr("turnLeft");
    else if (k === "e" || k === "arrowright") moveVr("turnRight");
  });

  // ================= RIGHT SIDEBAR TABS & ISSUES =================
  function activateRightTab(tabName) {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.toggle("active", b.dataset.tab === tabName));
    document.querySelectorAll(".tab-panel").forEach(p => p.classList.toggle("active", p.id === `tab-${tabName}`));
  }

  document.querySelectorAll(".tab-btn").forEach(btn => {
    btn.addEventListener("click", () => activateRightTab(btn.dataset.tab));
  });

  function renderIssues() {
    const list = document.getElementById("issueList");
    document.getElementById("issueCountBadge").textContent = state.project.issues.length;
    const sevText = { high: "高優先", medium: "中優先", low: "一般備註" };

    list.innerHTML = "";
    state.project.issues.forEach(iss => {
      const card = document.createElement("div");
      card.className = "issue-card";
      card.innerHTML = `
        <div class="issue-head">
          <span class="severity-tag sev-${safe(iss.severity)}">${sevText[iss.severity] || "備註"}</span>
          <span class="issue-meta">${safe(iss.id)} ・ ${safe(iss.level)} ・ ${safe(iss.author)}</span>
        </div>
        <div class="issue-title">${safe(iss.title)}</div>
        <div class="issue-desc">${safe(iss.desc)}</div>
      `;
      card.addEventListener("click", () => {
        setLevel(iss.level);
        state.vr.level = iss.level;
        state.vr.x = iss.x;
        state.vr.z = iss.z;
        state.vr.yaw = iss.yaw || 0;
        state.vr.pitch = iss.pitch || 0;
        if (iss.camera) Object.assign(state.vr,iss.camera);
        if(portal)portal.room=state.project.rooms.find(r=>r.number===iss.roomNumber&&r.level===iss.level)||null;
        selectElement(state.project.elements.find(el=>el.id===iss.elementId)||null);
        activateRightTab('issues');
        state.cam2d.x = iss.x;
        state.cam2d.z = iss.z;
        const lv = state.project.levels.find(l => l.code === iss.level);
        state.cam3d.target = [iss.x, (lv ? lv.elevation : 0) + 1.8, iss.z];
        state.cam3d.dist = 14;
        requestRender();
        logSync(`跳轉至審查標註 ${safe(iss.id)}`);
      });
      list.appendChild(card);
    });
  }
  renderIssues();

  const issueModal = document.getElementById("issueModal");
  const openIssueModal = () => {
    document.getElementById("issueAuthor").value = portal.role;
    document.getElementById("contextLabel").textContent = ["意見類型",state.vr.level,portal.room?.name,state.selectedId].filter(Boolean).join(" · ");
    issueModal.hidden = false;
    document.getElementById("issueTitle").focus();
  };
  const closeIssueModal = () => { issueModal.hidden = true; };

  document.getElementById("btnAddVrPin").addEventListener("click", openIssueModal);
  document.getElementById("btnNewIssueModal").addEventListener("click", openIssueModal);
  document.getElementById("closeIssueModal").addEventListener("click", closeIssueModal);
  document.getElementById("cancelIssueModal").addEventListener("click", closeIssueModal);

  document.getElementById("issueForm").addEventListener("submit", e => {
    e.preventDefault();
    let n=state.project.issues.length+1;
    while(state.project.issues.some(x=>x.id==="ISS-"+String(n).padStart(2,"0")))n++;
    const num=String(n).padStart(2,"0");
    const selected=state.project.elements.find(el=>el.id===state.selectedId);
    const anchor=selected?.box;
    const camera={...state.vr};
    if(anchor && state.layout!=="vr"){
      camera.x=anchor[0]+anchor[3]/2;
      camera.z=anchor[2]+anchor[5]/2+1.8;
      camera.yaw=0;
      if(state.project.levels.some(l=>l.code===selected.level))camera.level=selected.level;
    }
    const newIssue = {
      id: `ISS-${num}`,
      title: document.getElementById("issueTitle").value.trim(),
      severity: document.getElementById("issueSeverity").value,
      author: document.getElementById("issueAuthor").value.trim() || "設計團隊",
      level: camera.level,
      x: anchor ? anchor[0]+anchor[3]/2 : camera.x,
      z: anchor ? anchor[2]+anchor[5]/2 : camera.z,
      yaw: camera.yaw, camera,
      kind: document.getElementById("issueKind").value,
      roomName: portal.room?.name, roomNumber: portal.room?.number,
      elementId: state.selectedId, status:"待處理",
      desc: document.getElementById("issueDesc").value.trim() || "由 VR 沉浸視圖標註"
    };
    state.project.issues.unshift(newIssue);
    portal.save(newIssue);
    activateRightTab("issues");
    e.target.reset();
    closeIssueModal();
    requestRender();
    logSync(`新增審查標註 ${newIssue.id}: ${newIssue.title}`);
  });

  // ================= REVIT PLUGIN BRIDGE & IMPORT/EXPORT =================
  document.getElementById("btnRevitBridge").addEventListener("click", () => {
    activateRightTab("bridge");
  });

  document.getElementById("btnConnectWs").addEventListener("click", () => {
    const url = document.getElementById("wsEndpointInput").value.trim();
    if (!url) return;
    const badge = document.getElementById("wsStateBadge");
    const topDot = document.getElementById("bridgeStatusDot");
    const topText = document.getElementById("bridgeStatusText");

    logSync(`嘗試連線至 Revit 外掛服務 ${url} ...`);
    try {
      const ws = new WebSocket(url);
      ws.onopen = () => {
        state.ws = ws;
        badge.textContent = "已連線 Revit API";
        badge.classList.add("online");
        topDot.className = "status-dot connected";
        topText.textContent = "Revit 即時同步中";
        logSync("WebSocket 連線成功！等待 Revit 推送資料...");
      };
      ws.onmessage = evt => {
        try {
          const msg = JSON.parse(evt.data);
          logSync(`收到 Revit 訊息: ${msg.type || "payload"}`);
          if (msg.project) loadProjectJson(msg.project);
        } catch {
          logSync("收到非 JSON 格式封包");
        }
      };
      ws.onerror = () => {
        logSync("無法連線到本機 WebSocket (請確認 Revit 外掛已啟動伺服器，目前維持離線模擬模式)");
      };
      ws.onclose = () => {
        state.ws = null;
        badge.textContent = "離線 / 模擬中";
        badge.classList.remove("online");
        topDot.className = "status-dot simulated";
        topText.textContent = "模擬模式 (本地展示)";
      };
    } catch (err) {
      logSync(`連線建立失敗: ${err.message}`);
    }
  });

  document.getElementById("btnSimulateRevitPush").addEventListener("click", () => {
    const newId = "#" + (409000 + Math.floor(Math.random() * 900));
    const el = {
      id: newId,
      name: "Revit 即時新增隔音設備機箱",
      category: "MEP",
      revitCategory: "OST_MechanicalEquipment",
      family: "空調箱: AHU-2F-04 (來自 Revit 推送)",
      level: "2F",
      box: [6.0, 3.8, -4.8, 1.8, 1.5, 1.2],
      color: "#f59e0b",
      material: "鍍鋅防音鋼板",
      area: "11.2 m²",
      volume: "3.24 m³",
      phase: "新建工程"
    };
    state.project.elements.push(el);
    setLevel("2F");
    selectElement(el);
    logSync(`模擬 Revit Add-in 推送新構件 ${newId}，三視圖已同步更新！`);
  });

  function loadProjectJson(data) {
    if (!data || !Array.isArray(data.elements)) {
      alert("JSON 格式不符：需包含 elements 陣列。可先至「Revit 串接」分頁下載格式範例。");
      return;
    }
    data.projectName ||= "匯入專案.rvt";
    data.levels ||= project.levels;
    for(const field of ["rooms","waypoints","issues"])data[field] ||= [];
    state.project = data;
    portal.room=null;
    setLevel("ALL");
    selectElement(null);
    portal.restore();
    document.getElementById("projectLabel").textContent=data.projectName;
    document.getElementById("release").textContent=data.revitVersion||"版本未提供";
    document.getElementById("alerts").textContent="待處理 "+data.issues.filter(x=>x.status!=="已結案").length;
    document.getElementById("projectNameLabel").textContent = data.projectName || "匯入專案.rvt";
    state.selectedId = null;
    renderWaypoints();
    renderIssues();
    requestRender();
    logSync(`成功載入專案 JSON (${data.elements.length} 個構件)`);
  }

  document.getElementById("btnImportJson").addEventListener("click", () => {
    document.getElementById("jsonFileInput").click();
  });

  document.getElementById("jsonFileInput").addEventListener("change", e => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        loadProjectJson(JSON.parse(reader.result));
      } catch (err) {
        alert("JSON 解析失敗：" + err.message);
      }
    };
    reader.readAsText(file);
    e.target.value = "";
  });

  function downloadJson(filename, obj) {
    const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  document.getElementById("btnDownloadSchema").addEventListener("click", () => {
    downloadJson("revit-export-schema-example.json", state.project);
    logSync("已下載 Revit 模型 JSON 格式範例");
  });

  document.getElementById("btnExportReport").addEventListener("click", () => {
    downloadJson("bim-vr-review-report.json", {
      exportedAt: new Date().toISOString(),
      projectName: state.project.projectName,
      totalElements: state.project.elements.length,
      vrCameraState: state.vr,
      issues: state.project.issues
    });
    logSync("已匯出 BIM × VR 審查報告 JSON");
  });

  portal = window.startHub({state, setLevel, selectElement, requestRender, activateRightTab, renderIssues, openIssueModal});
  logSync("RevitSync Hub 初始化完成 (3D / 2D / VR 三視圖已同步)");
})();
