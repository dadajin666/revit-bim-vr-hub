// RevitSync Hub — Synchronized 3D BIM, 2D Floor Plan & VR Application Controller
// 支援 Revit (.rvt/.rfa/.rte) / IFC / JSON 識別匯入，以及業主設計變更前後差異追蹤系統

(function () {
  const STORAGE_KEY = "revitsync_hub_state_v3_en";

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function loadSavedWorkspace() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && parsed.project && Array.isArray(parsed.project.elements)) {
        return parsed;
      }
    } catch {
      // 略過損毀的本機快取
    }
    return null;
  }

  const saved = loadSavedWorkspace();
  const sampleProject = structuredClone(window.DEFAULT_BIM_PROJECT);
  const initialProject = saved ? saved.project : sampleProject;
  let portal = null;
  if (!initialProject.loadedFileMeta) {
    initialProject.loadedFileMeta = {
      fileName: initialProject.projectName || "Atelier_Tower_2025.rvt",
      fileTypeLabel: "Reference Revit Project (.rvt)",
      revitVersion: initialProject.revitVersion || "Autodesk Revit 2025",
      verified: true,
      sizeLabel: "Built-in Sample",
      sha256: "BUILTIN-DEMO",
      importedAt: "Default Reference"
    };
  }

  const state = {
    sample: sampleProject,
    project: initialProject,
    changeLogs: saved && Array.isArray(saved.changeLogs) ? saved.changeLogs : [],
    actor: saved && saved.actor ? saved.actor : { role: "Owner", name: "Client Lead" },
    layout: "tri", // tri | dual | 3d | 2d | vr
    activeLevel: "ALL",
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
      level: initialProject.levels[0]?.code || "1F",
      x: -1.5,
      z: 5.4,
      yaw: 0.32,
      pitch: -0.02,
      eyeHeight: 1.65
    },
    vrMode: "mono", // mono | stereo
    ws: null,
    sceneRevision: 0,
    build4d: {
      enabled: false,
      playing: false,
      progress: 1.0
    }
  };

  let pendingImport = null;

  const canvas3d = document.getElementById("canvas3d");
  const canvas2d = document.getElementById("canvas2d");
  const canvasVr = document.getElementById("canvasVr");

  const engine3d = new Bim3DEngine(canvas3d, canvasVr);
  const engine2d = new Bim2DEngine(canvas2d);

  // ================= PERSISTENCE & VIEWPORT SYNC =================
  let toastTimer = null;
  function showToast(msg) {
    const el = document.getElementById("appToast");
    if (!el) return;
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 4200);
  }

  function persistWorkspace() {
    try {
      const safeProject = structuredClone(state.project);
      if (safeProject.loadedFileMeta && safeProject.loadedFileMeta.previewDataUrl && safeProject.loadedFileMeta.previewDataUrl.length > 180000) {
        delete safeProject.loadedFileMeta.previewDataUrl;
      }
      // 大型 IFC 模型避免超出 localStorage 容量，僅儲存核心中繼與變更紀錄
      if (safeProject.isWebIfcModel && Array.isArray(safeProject.elements) && safeProject.elements.length > 250) {
        safeProject.elements = safeProject.elements.slice(0, 250);
      }
      const payload = {
        project: safeProject,
        changeLogs: state.changeLogs,
        actor: state.actor
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      const pill = document.getElementById("autosavePill");
      if (pill) {
        pill.textContent = `Saved ${new Date().toLocaleTimeString("en-US", { hour12: false })}`;
      }
    } catch {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
          changeLogs: state.changeLogs,
          actor: state.actor
        }));
      } catch {}
    }
  }

  function updateProjectHeader() {
    const name = state.project.projectName || "未命名專案.rvt";
    document.getElementById("projectNameLabel").textContent = name;
    const model3dTitle = document.getElementById("model3dTitle");
    if (model3dTitle) model3dTitle.textContent = name;
    const verRaw = state.project.revitVersion || "Revit 2025";
    const shortVer = verRaw.replace(/^Autodesk\s+/i, "");
    document.getElementById("projectVersionTag").textContent = shortVer;

    const previewFloat = document.getElementById("rvtPreviewFloat");
    const previewImg = document.getElementById("rvtPreviewImg");
    const previewUrl = state.project.loadedFileMeta && state.project.loadedFileMeta.previewDataUrl;
    if (previewFloat && previewImg) {
      if (previewUrl) {
        previewImg.src = previewUrl;
        previewFloat.hidden = false;
      } else {
        previewFloat.hidden = true;
      }
    }
  }

  const btnCloseRvtPreview = document.getElementById("btnCloseRvtPreview");
  if (btnCloseRvtPreview) {
    btnCloseRvtPreview.addEventListener("click", () => {
      document.getElementById("rvtPreviewFloat").hidden = true;
    });
  }

  // 依據目前專案所有構件的邊界框，自動重設並對焦 3D、2D 與 VR 三個視圖
  function autoFitAllViewports() {
    const els = state.project.elements || [];
    if (!els.length) {
      requestRender();
      return;
    }
    let minX = Infinity, maxX = -Infinity;
    let minY = Infinity, maxY = -Infinity;
    let minZ = Infinity, maxZ = -Infinity;

    for (const el of els) {
      if (!Array.isArray(el.box) || el.box.length < 6) continue;
      const [bx, by, bz, bw, bh, bd] = el.box;
      minX = Math.min(minX, bx);
      maxX = Math.max(maxX, bx + bw);
      minY = Math.min(minY, by);
      maxY = Math.max(maxY, by + bh);
      minZ = Math.min(minZ, bz);
      maxZ = Math.max(maxZ, bz + bd);
    }

    if (!Number.isFinite(minX)) return;
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const spanX = Math.max(6, maxX - minX);
    const spanZ = Math.max(6, maxZ - minZ);
    const spanY = Math.max(3, maxY - minY);
    const diag = Math.hypot(spanX, spanY, spanZ);

    // 重設全部圖層為顯示，避免新匯入構件被先前勾選狀態隱藏
    document.querySelectorAll("#layerList input[type='checkbox']").forEach(cb => {
      cb.checked = true;
      state.visibleCategories[cb.dataset.category] = true;
    });

    // 1. 3D 鏡頭對焦（支援大型真實 Revit 基地尺寸）
    state.cam3d = {
      yaw: 0.68,
      pitch: 0.44,
      dist: Math.max(10, Math.min(240, diag * 1.15)),
      target: [cx, cy, cz]
    };

    // 2. 2D 平面圖置中縮放
    const rect2d = canvas2d.parentElement.getBoundingClientRect();
    const scaleX = (rect2d.width || 420) / (spanX + Math.max(4, spanX * 0.15));
    const scaleZ = (rect2d.height || 300) / (spanZ + Math.max(4, spanZ * 0.15));
    state.cam2d = {
      x: cx,
      z: cz,
      scale: Math.max(1.2, Math.min(48, Math.min(scaleX, scaleZ)))
    };

    // 3. VR 攝影機置於建築正面開闊入口外望向建築中心（避免貼牆造成一片灰）
    const firstLevel = state.project.levels[0]?.code || "1F";
    const vrX = cx - spanX * 0.08;
    const vrZ = maxZ + Math.min(8.0, Math.max(3.8, spanZ * 0.25));
    state.vr.level = firstLevel;
    state.vr.x = Number(vrX.toFixed(2));
    state.vr.z = Number(vrZ.toFixed(2));
    state.vr.yaw = Math.atan2(cx - vrX, -(cz - vrZ));
    state.vr.pitch = 0.04;

    // 立即重繪三個視圖
    state.sceneRevision++;
    requestRender("all");
  }

  updateProjectHeader();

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

  // ================= RENDER LOOP (分視圖獨立髒標記，提升大型 IFC 操作流暢度) =================
  let dirty3d = true;
  let dirty2d = true;
  let dirtyVr = true;
  function requestRender(target = "all") {
    if (target === "3d") dirty3d = true;
    else if (target === "2d") dirty2d = true;
    else if (target === "vr") dirtyVr = true;
    else {
      dirty3d = true;
      dirty2d = true;
      dirtyVr = true;
    }
  }

  function tick() {
    const shell = document.querySelector(".app-shell");
    const hubEl = document.getElementById("hub");
    const viewerVisible = shell && !shell.hidden && hubEl && !hubEl.hidden;
    if ((dirty3d || dirty2d || dirtyVr) && viewerVisible) {
      const layout = state.layout;
      const useWebIfc = Boolean(window.IfcWebEngine && window.IfcWebEngine.active);

      if (dirty3d && (layout === "tri" || layout === "dual" || layout === "3d")) {
        dirty3d = false;
        const count = useWebIfc
          ? window.IfcWebEngine.render3D(canvas3d, state)
          : engine3d.render3D(state);
        const modeMap = { shaded: "Shaded", xray: "X-Ray", wireframe: "Wireframe" };
        const engineTag = useWebIfc ? "WebGL 1:1" : "Standard";
        document.getElementById("hud3dInfo").textContent =
          `Engine: ${engineTag} | Mode: ${modeMap[state.renderMode]} | Level: ${state.activeLevel} | Elements: ${count}`;
      } else {
        dirty3d = false;
      }

      if (dirty2d && (layout === "tri" || layout === "dual" || layout === "2d")) {
        dirty2d = false;
        engine2d.render(state);
        const planLvl = engine2d.getPlanLevel(state);
        const lvlInfo = state.project.levels.find(l => l.code === planLvl);
        document.getElementById("planLevelTitle").textContent =
          lvlInfo ? `${lvlInfo.code} ${lvlInfo.name}` : planLvl;
        document.getElementById("hud2dInfo").textContent =
          `Level: ${planLvl} | Zoom: ${Math.round((state.cam2d.scale / 13.5) * 100)}% | ${useWebIfc ? "1:1 IFC Horizontal Cut (Click to Teleport VR)" : "Click plan to teleport VR or pick element"}`;
      } else {
        dirty2d = false;
      }

      if (dirtyVr && (layout === "tri" || layout === "vr")) {
        dirtyVr = false;
        if (useWebIfc) {
          window.IfcWebEngine.renderVR(canvasVr, state);
        } else {
          engine3d.renderVR(state);
        }
        const deg = Math.round(((state.vr.yaw * 180) / Math.PI) % 360);
        const normDeg = deg < 0 ? deg + 360 : deg;
        document.getElementById("hudVrInfo").textContent =
          `Pos: X ${state.vr.x.toFixed(1)}m, Z ${state.vr.z.toFixed(1)}m | Level: ${state.vr.level} | Heading: ${normDeg}°`;
      } else {
        dirtyVr = false;
      }
    }
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
  window.addEventListener("resize", requestRender);

  // ================= LAYOUT & DYNAMIC LEVEL CONTROLS =================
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

  function renderLevels() {
    const list = document.getElementById("levelList");
    const levels = state.project.levels || [];
    document.getElementById("levelCountBadge").textContent = `${levels.length} Floors`;

    const maxElev = levels.reduce((acc, lv) => Math.max(acc, (lv.elevation || 0) + (lv.height || 3.8)), 11.4);
    const sectionSlider = document.getElementById("sectionCutSlider");
    const sliderMax = Math.ceil(maxElev + 0.6);
    sectionSlider.max = String(sliderMax);
    sectionSlider.value = String(sliderMax);
    state.sectionCutY = sliderMax;
    document.getElementById("sectionCutVal").textContent = "Full";

    list.innerHTML = "";
    const allBtn = document.createElement("button");
    allBtn.className = `level-item${state.activeLevel === "ALL" ? " active" : ""}`;
    allBtn.dataset.level = "ALL";
    allBtn.innerHTML = `
      <span class="level-code">ALL</span>
      <span class="level-name">Full Building View</span>
      <span class="level-elev">0.0m ~ ${maxElev.toFixed(1)}m</span>
    `;
    allBtn.addEventListener("click", () => setLevel("ALL"));
    list.appendChild(allBtn);

    levels.forEach(lv => {
      const btn = document.createElement("button");
      btn.className = `level-item${state.activeLevel === lv.code ? " active" : ""}`;
      btn.dataset.level = lv.code;
      const sign = lv.elevation >= 0 ? "+" : "";
      btn.innerHTML = `
        <span class="level-code">${escapeHtml(lv.code)}</span>
        <span class="level-name">${escapeHtml(lv.name)}</span>
        <span class="level-elev">${sign}${Number(lv.elevation || 0).toFixed(2)} m</span>
      `;
      btn.addEventListener("click", () => setLevel(lv.code));
      list.appendChild(btn);
    });
  }
  renderLevels();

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
    (state.project.waypoints || []).forEach(wp => {
      const btn = document.createElement("button");
      btn.className = "waypoint-btn";
      btn.innerHTML = `
        <div class="waypoint-top">
          <span>${escapeHtml(wp.name)}</span>
          <span class="waypoint-lvl">${escapeHtml(wp.level)}</span>
        </div>
        <div class="waypoint-sub">${escapeHtml(wp.desc || "")}</div>
      `;
      btn.addEventListener("click", () => {
        setLevel(wp.level);
        if (wp.level !== "ALL") state.vr.level = wp.level;
        Object.assign(state.vr, wp.vr);
        Object.assign(state.cam3d, wp.cam3d);
        requestRender();
        logSync(`套用聯動視角: ${wp.name}`);
      });
      list.appendChild(btn);
    });
  }
  renderWaypoints();

  // ================= CLIENT CHANGE TRACKER =================
  const actorRoleSelect = document.getElementById("actorRoleSelect");
  const actorNameInput = document.getElementById("actorNameInput");
  actorRoleSelect.value = state.actor.role || "業主";
  actorNameInput.value = state.actor.name || "業主代表";

  actorRoleSelect.addEventListener("change", () => {
    state.actor.role = actorRoleSelect.value;
    persistWorkspace();
  });
  actorNameInput.addEventListener("input", () => {
    state.actor.name = actorNameInput.value.trim() || state.actor.role;
    persistWorkspace();
  });

  function recordChange({ category, action, title, targetId, level, location, diffs, note, snapshotBefore }) {
    const seq = String(state.changeLogs.length + 1).padStart(3, "0");
    const now = new Date();
    const entry = {
      id: `CHG-${seq}`,
      timestamp: now.toISOString(),
      timeLabel: now.toLocaleString("zh-Hant", {
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false
      }),
      category: category || "element", // element | issue | import
      action: action || "modify", // modify | add | delete | issue | import | revert
      actorRole: state.actor.role || "業主",
      actorName: state.actor.name || "業主代表",
      title,
      targetId: targetId || "-",
      level: level || state.activeLevel || "ALL",
      location: location || null,
      diffs: Array.isArray(diffs) ? diffs : [],
      note: note || "",
      snapshotBefore: snapshotBefore ? structuredClone(snapshotBefore) : null,
      reverted: false
    };
    state.changeLogs.unshift(entry);
    persistWorkspace();
    renderChangeLogs();
    if (portal) {
      if (portal.page === "changes" || portal.page === "home") portal.refreshActivePage();
      else if (typeof portal.refreshInfo === "function") portal.refreshInfo();
    }
    broadcastSync("clientChange", entry);
    logSync(`[變更紀錄 ${entry.id}] ${entry.actorRole}(${entry.actorName}) - ${entry.title}`);
    return entry;
  }

  function locateChangeById(changeId) {
    const chg = state.changeLogs.find(c => c.id === changeId);
    if (!chg) return;
    const found = state.project.elements.find(e => e.id === chg.targetId);
    if (found) {
      selectElement(found);
      focusOnElement(found);
    } else if (chg.location) {
      setLevel(chg.level || "1F");
      state.vr.level = chg.level === "ALL" ? state.vr.level : chg.level;
      state.vr.x = chg.location.x;
      state.vr.z = chg.location.z;
      if (typeof chg.location.yaw === "number") state.vr.yaw = chg.location.yaw;
      state.cam2d.x = chg.location.x;
      state.cam2d.z = chg.location.z;
      state.cam3d.target = [chg.location.x, chg.location.y || 1.8, chg.location.z];
      state.cam3d.dist = 14;
      requestRender("all");
    }
  }

  function focusLevelView(lvlCode) {
    const els = (state.project.elements || []).filter(e => lvlCode === "ALL" || e.level === lvlCode);
    if (!els.length) {
      autoFitAllViewports();
      return;
    }
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const el of els) {
      if (!Array.isArray(el.box) || el.box.length < 6) continue;
      minX = Math.min(minX, el.box[0]); maxX = Math.max(maxX, el.box[0] + el.box[3]);
      minY = Math.min(minY, el.box[1]); maxY = Math.max(maxY, el.box[1] + el.box[4]);
      minZ = Math.min(minZ, el.box[2]); maxZ = Math.max(maxZ, el.box[2] + el.box[5]);
    }
    if (!Number.isFinite(minX)) return;
    const diag = Math.hypot(maxX - minX, maxY - minY, maxZ - minZ);
    state.cam3d.target = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
    state.cam3d.dist = Math.max(12, Math.min(240, diag * 1.15));
    requestRender("all");
  }

  function focusOnElement(el) {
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

    const vx = cx - 2.6;
    const vz = cz + 2.6;
    state.vr.level = el.level;
    state.vr.x = vx;
    state.vr.z = vz;
    state.vr.yaw = Math.atan2(cx - vx, -(cz - vz));
    requestRender();
  }

  function revertChange(changeId) {
    const chg = state.changeLogs.find(c => c.id === changeId);
    if (!chg || chg.reverted || !chg.snapshotBefore) return;

    const snap = structuredClone(chg.snapshotBefore);
    if (chg.action === "modify") {
      const idx = state.project.elements.findIndex(e => e.id === snap.id);
      if (idx === -1) {
        alert("Original element not found (it may have been removed or replaced by a new model).");
        return;
      }
      state.project.elements[idx] = snap;
      state.sceneRevision++;
      chg.reverted = true;
      recordChange({
        category: "element",
        action: "revert",
        title: `Reverted Edit: ${snap.name}`,
        targetId: snap.id,
        level: snap.level,
        diffs: [{ field: "Target", before: chg.id, after: "Restored previous baseline" }],
        note: `Reverted revision ${chg.id}`
      });
      selectElement(snap);
      focusOnElement(snap);
    } else if (chg.action === "delete") {
      const exists = state.project.elements.some(e => e.id === snap.id);
      if (!exists) {
        state.project.elements.push(snap);
      }
      state.sceneRevision++;
      chg.reverted = true;
      recordChange({
        category: "element",
        action: "revert",
        title: `Restored Element: ${snap.name}`,
        targetId: snap.id,
        level: snap.level,
        diffs: [{ field: "Status", before: "Removed", after: "Restored to model" }],
        note: `Restored element removed in ${chg.id}`
      });
      selectElement(snap);
      focusOnElement(snap);
    }
    requestRender();
  }

  function renderChangeLogs() {
    const list = document.getElementById("changeLogList");
    const filter = document.getElementById("changeFilterType").value;
    const all = state.changeLogs;

    document.getElementById("changeCountBadge").textContent = all.length;
    document.getElementById("statTotalChanges").textContent = all.length;
    document.getElementById("statElemChanges").textContent = all.filter(c => c.category === "element").length;
    document.getElementById("statIssueChanges").textContent = all.filter(c => c.category === "issue").length;
    document.getElementById("statImportChanges").textContent = all.filter(c => c.category === "import").length;

    const filtered = filter === "all" ? all : all.filter(c => c.category === filter);

    if (filtered.length === 0) {
      list.innerHTML = `
        <div class="empty-state" style="padding:22px 10px;">
          <p>No revisions logged yet.<br/>Select any element in 3D / 2D and click <strong>Edit Element</strong>, pin an annotation, or import a Revit/IFC file to record before-and-after diffs.</p>
        </div>
      `;
      return;
    }

    const actionMeta = {
      modify: { label: "Modified", cls: "ct-modify", cardCls: "type-modify" },
      delete: { label: "Removed", cls: "ct-delete", cardCls: "type-delete" },
      add: { label: "Added", cls: "ct-add", cardCls: "type-add" },
      import: { label: "Import", cls: "ct-import", cardCls: "type-import" },
      issue: { label: "Request", cls: "ct-issue", cardCls: "type-issue" },
      revert: { label: "Reverted", cls: "ct-revert", cardCls: "type-revert" }
    };

    list.innerHTML = "";
    filtered.forEach(chg => {
      const am = actionMeta[chg.action] || actionMeta.modify;
      const card = document.createElement("div");
      card.className = `change-card ${am.cardCls}${chg.reverted ? " is-reverted" : ""}`;

      const diffsHtml = chg.diffs.length
        ? `<div class="change-diffs">${chg.diffs.map(d => `
            <div class="diff-line">
              <span class="diff-field">${escapeHtml(d.field)}:</span>
              ${d.before !== undefined && d.before !== "" ? `<span class="diff-old">${escapeHtml(d.before)}</span><span class="diff-arrow">→</span>` : ""}
              <span class="diff-new">${escapeHtml(d.after)}</span>
            </div>
          `).join("")}</div>`
        : "";

      const noteHtml = chg.note
        ? `<div class="change-note">${escapeHtml(chg.note)}</div>`
        : "";

      const canLocate = Boolean(
        state.project.elements.some(e => e.id === chg.targetId) ||
        (chg.location && typeof chg.location.x === "number")
      );
      const canRevert = Boolean(
        !chg.reverted &&
        chg.snapshotBefore &&
        (chg.action === "modify" || chg.action === "delete")
      );

      card.innerHTML = `
        <div class="change-card-head">
          <span class="change-type-tag ${am.cls}">${am.label}${chg.reverted ? " (Reverted)" : ""}</span>
          <span class="change-time">${escapeHtml(chg.timeLabel)}</span>
        </div>
        <div class="change-title">${escapeHtml(chg.title)}</div>
        <div class="change-meta">
          ${escapeHtml(chg.id)} · <strong>${escapeHtml(chg.actorRole)} (${escapeHtml(chg.actorName)})</strong> · ${escapeHtml(chg.level)} · <code>${escapeHtml(chg.targetId)}</code>
        </div>
        ${diffsHtml}
        ${noteHtml}
        <div class="change-card-actions">
          ${canLocate ? `<button type="button" class="change-mini-btn btn-chg-locate">Locate</button>` : ""}
          ${canRevert ? `<button type="button" class="change-mini-btn btn-chg-revert">Undo</button>` : ""}
        </div>
      `;

      const locBtn = card.querySelector(".btn-chg-locate");
      if (locBtn) {
        locBtn.addEventListener("click", () => {
          const found = state.project.elements.find(e => e.id === chg.targetId);
          if (found) {
            selectElement(found);
            focusOnElement(found);
          } else if (chg.location) {
            setLevel(chg.level || "1F");
            state.vr.level = chg.level === "ALL" ? state.vr.level : chg.level;
            state.vr.x = chg.location.x;
            state.vr.z = chg.location.z;
            if (typeof chg.location.yaw === "number") state.vr.yaw = chg.location.yaw;
            state.cam2d.x = chg.location.x;
            state.cam2d.z = chg.location.z;
            state.cam3d.target = [chg.location.x, chg.location.y || 1.8, chg.location.z];
            state.cam3d.dist = 14;
            requestRender();
          }
        });
      }

      const revBtn = card.querySelector(".btn-chg-revert");
      if (revBtn) {
        revBtn.addEventListener("click", () => revertChange(chg.id));
      }

      list.appendChild(card);
    });
  }

  document.getElementById("changeFilterType").addEventListener("change", renderChangeLogs);
  renderChangeLogs();

  // Manual Client Change Modal
  const manualChangeModal = document.getElementById("manualChangeModal");
  document.getElementById("btnAddManualChange").addEventListener("click", () => {
    manualChangeModal.hidden = false;
    document.getElementById("manualChangeTitle").focus();
  });
  const closeManualModal = () => { manualChangeModal.hidden = true; };
  document.getElementById("closeManualChangeModal").addEventListener("click", closeManualModal);
  document.getElementById("cancelManualChangeModal").addEventListener("click", closeManualModal);

  document.getElementById("manualChangeForm").addEventListener("submit", e => {
    e.preventDefault();
    const title = document.getElementById("manualChangeTitle").value.trim();
    const before = document.getElementById("manualChangeBefore").value.trim();
    const after = document.getElementById("manualChangeAfter").value.trim();
    const note = document.getElementById("manualChangeNote").value.trim();
    const lv = state.project.levels.find(l => l.code === state.vr.level);

    recordChange({
      category: "issue",
      action: "issue",
      title,
      targetId: "空間需求",
      level: state.vr.level,
      location: { x: state.vr.x, y: (lv ? lv.elevation : 0) + 1.6, z: state.vr.z, yaw: state.vr.yaw },
      diffs: [{ field: "設計方案", before: before || "原設計", after }],
      note
    });
    e.target.reset();
    closeManualModal();
    activateRightTab("changes");
  });

  // Export CSV / JSON & Reset
  function csvCell(val) {
    const s = String(val ?? "").replace(/"/g, '""');
    return `"${s}"`;
  }

  document.getElementById("btnExportChangesCsv").addEventListener("click", () => {
    const header = ["變更編號", "時間", "身分", "操作者", "動作類型", "樓層", "目標構件", "變更主旨", "前後差異明細", "備註原因", "狀態"];
    const rows = state.changeLogs.map(c => {
      const diffText = c.diffs
        .map(d => `${d.field}: ${d.before ? `${d.before} -> ` : ""}${d.after}`)
        .join(" | ");
      return [
        c.id,
        c.timeLabel,
        c.actorRole,
        c.actorName,
        c.action,
        c.level,
        c.targetId,
        c.title,
        diffText,
        c.note,
        c.reverted ? "已還原" : "有效"
      ].map(csvCell).join(",");
    });
    const csvContent = "\uFEFF" + [header.map(csvCell).join(","), ...rows].join("\r\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `業主變更紀錄_${(state.project.projectName || "project").replace(/\.[^.]+$/, "")}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    logSync(`已匯出業主變更明細 CSV（共 ${state.changeLogs.length} 筆）`);
  });

  document.getElementById("btnExportChangesJson").addEventListener("click", () => {
    downloadJson("client-change-history.json", {
      exportedAt: new Date().toISOString(),
      projectName: state.project.projectName,
      revitVersion: state.project.revitVersion,
      loadedFileMeta: state.project.loadedFileMeta,
      totalChanges: state.changeLogs.length,
      changeLogs: state.changeLogs
    });
    logSync(`已匯出業主變更紀錄 JSON（共 ${state.changeLogs.length} 筆）`);
  });

  document.getElementById("btnResetProjectData").addEventListener("click", () => {
    if (!confirm("確定要清除本機所有修改與業主變更紀錄，並恢復成初始示範模型嗎？")) return;
    localStorage.removeItem(STORAGE_KEY);
    if (window.IfcWebEngine) window.IfcWebEngine.clearModel();
    state.project = structuredClone(window.DEFAULT_BIM_PROJECT);
    state.project.loadedFileMeta = {
      fileName: state.project.projectName,
      fileTypeLabel: "內建範例 Revit 專案 (.rvt)",
      revitVersion: state.project.revitVersion,
      verified: true,
      sizeLabel: "範例模型（內建）",
      sha256: "BUILTIN-DEMO",
      importedAt: "系統預設載入"
    };
    state.changeLogs = [];
    state.selectedId = null;
    state.activeLevel = "ALL";
    updateProjectHeader();
    renderLevels();
    renderWaypoints();
    renderIssues();
    renderChangeLogs();
    selectElement(null);
    autoFitAllViewports();
    if (portal) {
      portal.room = null;
      portal.restore();
      portal.refreshActivePage();
    }
    requestRender("all");
    logSync("已重置為初始示範模型並清除變更紀錄");
  });

  // ================= SELECTION, PROPERTIES INSPECTOR & CLIENT EDIT =================
  const clientEditForm = document.getElementById("clientEditForm");
  const editColorInput = document.getElementById("editColor");
  const editColorHex = document.getElementById("editColorHex");

  editColorInput.addEventListener("input", () => {
    editColorHex.textContent = editColorInput.value.toLowerCase();
  });

  function populateEditForm(el) {
    if (!el) return;
    const [bx, , bz, bw, bh, bd] = el.box;
    document.getElementById("editName").value = el.name || "";
    document.getElementById("editMaterial").value = el.material || "";
    const hex = /^#[0-9a-fA-F]{6}$/.test(el.color || "") ? el.color : "#94a3b8";
    editColorInput.value = hex;
    editColorHex.textContent = hex.toLowerCase();
    document.getElementById("editPosX").value = Number(bx).toFixed(2);
    document.getElementById("editPosZ").value = Number(bz).toFixed(2);
    document.getElementById("editSizeW").value = Number(bw).toFixed(2);
    document.getElementById("editSizeH").value = Number(bh).toFixed(2);
    document.getElementById("editSizeD").value = Number(bd).toFixed(2);
    document.getElementById("editReason").value = "";
  }

  function selectElement(el) {
    state.selectedId = el ? el.id : null;
    const emptyBox = document.getElementById("noSelectionBox");
    const detailsBox = document.getElementById("selectionDetails");

    if (!el) {
      emptyBox.hidden = false;
      detailsBox.hidden = true;
      clientEditForm.hidden = true;
      if (portal && typeof portal.refreshInfo === "function") portal.refreshInfo();
      requestRender("all");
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
      ["Family / Type", el.family || "-"],
      ["Material", el.material || "-"],
      ["Surface Hex", el.color || "#94a3b8"],
      ["Dimensions", `${bw.toFixed(2)} × ${bd.toFixed(2)} × H ${bh.toFixed(2)} m`],
      ["Coordinates", `X:${bx.toFixed(2)} Y:${by.toFixed(2)} Z:${bz.toFixed(2)}`],
      ["Area", el.area || "-"],
      ["Volume", el.volume || "-"],
      ["Phase", el.phase || "New Construction"]
    ];

    const table = document.getElementById("propTable");
    table.innerHTML = rows.map(([k, v]) =>
      `<div class="prop-row"><div class="prop-key">${escapeHtml(k)}</div><div class="prop-val">${escapeHtml(v)}</div></div>`
    ).join("");

    populateEditForm(el);
    // 在全棟視角點選 3D 構件時，同步讓 2D 平面圖切換至該構件樓層
    if (state.activeLevel === "ALL" && el.level) {
      state.vr.level = el.level;
    }
    activateRightTab("properties");
    if (portal && typeof portal.refreshInfo === "function") portal.refreshInfo();
    requestRender("all");
    broadcastSync("elementSelected", { id: el.id, name: el.name });
    logSync(`選取構件 ${el.id} (${el.name})`);
  }

  document.getElementById("btnClearSelection").addEventListener("click", () => selectElement(null));

  document.getElementById("btnFocusSelected").addEventListener("click", () => {
    const el = state.project.elements.find(e => e.id === state.selectedId);
    if (!el) return;
    focusOnElement(el);
    logSync(`三視圖對焦至 ${el.id}`);
  });

  document.getElementById("btnToggleClientEdit").addEventListener("click", () => {
    const el = state.project.elements.find(e => e.id === state.selectedId);
    if (!el) return;
    clientEditForm.hidden = !clientEditForm.hidden;
    if (!clientEditForm.hidden) {
      populateEditForm(el);
      document.getElementById("editMaterial").focus();
    }
  });

  document.getElementById("btnCancelClientEdit").addEventListener("click", () => {
    clientEditForm.hidden = true;
  });

  clientEditForm.addEventListener("submit", e => {
    e.preventDefault();
    const el = state.project.elements.find(item => item.id === state.selectedId);
    if (!el) return;

    const beforeSnap = structuredClone(el);
    const newName = document.getElementById("editName").value.trim() || el.name;
    const newMaterial = document.getElementById("editMaterial").value.trim() || el.material;
    const newColor = editColorInput.value.toLowerCase();
    const newX = parseFloat(document.getElementById("editPosX").value);
    const newZ = parseFloat(document.getElementById("editPosZ").value);
    const newW = Math.max(0.05, parseFloat(document.getElementById("editSizeW").value));
    const newH = Math.max(0.1, parseFloat(document.getElementById("editSizeH").value));
    const newD = Math.max(0.05, parseFloat(document.getElementById("editSizeD").value));
    const reason = document.getElementById("editReason").value.trim();

    const [oldX, oldY, oldZ, oldW, oldH, oldD] = el.box;
    const diffs = [];

    if (newName !== el.name) {
      diffs.push({ field: "Name", before: el.name, after: newName });
    }
    if (newMaterial !== (el.material || "")) {
      diffs.push({ field: "Material", before: el.material || "Unassigned", after: newMaterial });
    }
    if (newColor !== (el.color || "").toLowerCase()) {
      diffs.push({ field: "Color", before: el.color || "#94a3b8", after: newColor });
    }
    if (!Number.isNaN(newX) && Math.abs(newX - oldX) >= 0.01) {
      diffs.push({ field: "Pos X", before: `${oldX.toFixed(2)}m`, after: `${newX.toFixed(2)}m` });
    }
    if (!Number.isNaN(newZ) && Math.abs(newZ - oldZ) >= 0.01) {
      diffs.push({ field: "Pos Z", before: `${oldZ.toFixed(2)}m`, after: `${newZ.toFixed(2)}m` });
    }
    if (!Number.isNaN(newW) && Math.abs(newW - oldW) >= 0.01) {
      diffs.push({ field: "Width W", before: `${oldW.toFixed(2)}m`, after: `${newW.toFixed(2)}m` });
    }
    if (!Number.isNaN(newH) && Math.abs(newH - oldH) >= 0.01) {
      diffs.push({ field: "Height H", before: `${oldH.toFixed(2)}m`, after: `${newH.toFixed(2)}m` });
    }
    if (!Number.isNaN(newD) && Math.abs(newD - oldD) >= 0.01) {
      diffs.push({ field: "Depth D", before: `${oldD.toFixed(2)}m`, after: `${newD.toFixed(2)}m` });
    }

    if (diffs.length === 0 && !reason) {
      alert("No parameters were changed. Update at least one field or enter a revision rationale.");
      return;
    }

    el.name = newName;
    el.material = newMaterial;
    if (newColor !== (el.color || "").toLowerCase()) {
      el._colorModified = true;
    }
    el.color = newColor;
    el.box = [
      Number.isNaN(newX) ? oldX : newX,
      oldY,
      Number.isNaN(newZ) ? oldZ : newZ,
      Number.isNaN(newW) ? oldW : newW,
      Number.isNaN(newH) ? oldH : newH,
      Number.isNaN(newD) ? oldD : newD
    ];
    el.area = `${(el.box[3] * el.box[5]).toFixed(1)} m²`;
    el.volume = `${(el.box[3] * el.box[4] * el.box[5]).toFixed(2)} m³`;
    state.sceneRevision++;

    recordChange({
      category: "element",
      action: "modify",
      title: `Edited Element: ${el.name}`,
      targetId: el.id,
      level: el.level,
      diffs: diffs.length ? diffs : [{ field: "Note", before: "-", after: reason }],
      note: reason,
      snapshotBefore: beforeSnap
    });

    clientEditForm.hidden = true;
    selectElement(el);
    requestRender();
  });

  document.getElementById("btnDeleteSelected").addEventListener("click", () => {
    const idx = state.project.elements.findIndex(e => e.id === state.selectedId);
    if (idx === -1) return;
    const target = state.project.elements[idx];
    const reason = prompt(`確定要標記移除「${target.name}」嗎？\n請輸入移除原因（將寫入業主變更紀錄，日後可一鍵還原）：`, "業主評估需移除此構件");
    if (reason === null) return;

    const snap = structuredClone(target);
    state.project.elements.splice(idx, 1);
    state.sceneRevision++;
    recordChange({
      category: "element",
      action: "delete",
      title: `移除構件：${snap.name}`,
      targetId: snap.id,
      level: snap.level,
      location: { x: snap.box[0] + snap.box[3] * 0.5, y: snap.box[1] + 1.5, z: snap.box[2] + snap.box[5] * 0.5 },
      diffs: [{ field: "構件狀態", before: `${snap.name} (${snap.level})`, after: "已標記移除" }],
      note: reason.trim() || "業主移除構件",
      snapshotBefore: snap
    });
    selectElement(null);
    activateRightTab("changes");
    requestRender();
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
    const maxVal = parseFloat(sectionSlider.max);
    state.sectionCutY = val;
    document.getElementById("sectionCutVal").textContent = val >= maxVal - 0.2 ? "Full" : `${val.toFixed(1)}m`;
    requestRender();
  });

  document.querySelectorAll(".quick-cam-bar .hud-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      const p = btn.dataset.preset;
      autoFitAllViewports();
      if (p === "iso") { state.cam3d.yaw = 0.68; state.cam3d.pitch = 0.44; }
      if (p === "top") { state.cam3d.yaw = 0.0; state.cam3d.pitch = 1.48; }
      if (p === "front") { state.cam3d.yaw = 0.0; state.cam3d.pitch = 0.08; }
      if (p === "right") { state.cam3d.yaw = Math.PI / 2; state.cam3d.pitch = 0.08; }
      requestRender();
    });
  });

  document.getElementById("btnReset3dCam").addEventListener("click", () => {
    autoFitAllViewports();
    const maxVal = parseFloat(sectionSlider.max);
    sectionSlider.value = String(maxVal);
    state.sectionCutY = maxVal;
    document.getElementById("sectionCutVal").textContent = "Full";
    requestRender("all");
  });

  // ================= WORKSPACE 4D CONSTRUCTION SIMULATION =================
  const btn4dBuild = document.getElementById("btn4dBuild");
  const build4dBar = document.getElementById("build4dBar");
  const btn4dPlayToggle = document.getElementById("btn4dPlayToggle");
  const build4dSlider = document.getElementById("build4dSlider");
  const build4dStageLabel = document.getElementById("build4dStageLabel");
  const btn4dClose = document.getElementById("btn4dClose");
  let build4dTimer = null;

  function update4dLabel() {
    const pct = Math.round(state.build4d.progress * 100);
    build4dSlider.value = String(pct);
    const levels = state.project.levels || [];
    const totalLvls = Math.max(1, levels.length);
    const catNames = ["Floor Slab", "Structure", "Envelope", "Glazing", "MEP Systems", "Interiors"];
    if (pct >= 99) {
      build4dStageLabel.textContent = "Handover · 100%";
    } else {
      const slot = Math.floor(state.build4d.progress * totalLvls * 6);
      const lvlIdx = Math.min(totalLvls - 1, Math.floor(slot / 6));
      const catIdx = slot % 6;
      const lvCode = levels[lvlIdx]?.code || `${lvlIdx + 1}F`;
      build4dStageLabel.textContent = `${lvCode} ${catNames[catIdx]} · ${pct}%`;
    }
    btn4dPlayToggle.textContent = state.build4d.playing ? "❚❚ Pause" : "▶ Play";
  }

  function stop4dLoop() {
    state.build4d.playing = false;
    clearInterval(build4dTimer);
    build4dTimer = null;
    update4dLabel();
  }

  function start4dLoop() {
    if (state.build4d.progress >= 0.99) state.build4d.progress = 0.02;
    state.build4d.enabled = true;
    state.build4d.playing = true;
    build4dBar.hidden = false;
    btn4dBuild.classList.add("active");
    clearInterval(build4dTimer);
    build4dTimer = setInterval(() => {
      state.build4d.progress += 0.014;
      if (state.build4d.progress >= 1.0) {
        state.build4d.progress = 1.0;
        stop4dLoop();
      }
      update4dLabel();
      requestRender("all");
    }, 85);
    update4dLabel();
    requestRender("all");
  }

  function startWorkspace4D() {
    state.build4d.progress = 0.02;
    start4dLoop();
    logSync("啟動工作區 4D 建築逐層施工模擬");
  }

  if (btn4dBuild) {
    btn4dBuild.addEventListener("click", () => {
      if (state.build4d.enabled) {
        stop4dLoop();
        state.build4d.enabled = false;
        state.build4d.progress = 1.0;
        build4dBar.hidden = true;
        btn4dBuild.classList.remove("active");
        requestRender("all");
      } else {
        startWorkspace4D();
      }
    });
  }
  if (btn4dPlayToggle) {
    btn4dPlayToggle.addEventListener("click", () => {
      if (state.build4d.playing) stop4dLoop();
      else start4dLoop();
    });
  }
  if (build4dSlider) {
    build4dSlider.addEventListener("input", () => {
      stop4dLoop();
      state.build4d.enabled = true;
      state.build4d.progress = parseFloat(build4dSlider.value) / 100;
      update4dLabel();
      requestRender("all");
    });
  }
  if (btn4dClose) {
    btn4dClose.addEventListener("click", () => {
      stop4dLoop();
      state.build4d.enabled = false;
      state.build4d.progress = 1.0;
      build4dBar.hidden = true;
      btn4dBuild.classList.remove("active");
      requestRender("all");
    });
  }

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
      state.cam3d.yaw -= dx * 0.007;
      state.cam3d.pitch = Math.max(-0.2, Math.min(1.5, state.cam3d.pitch + dy * 0.007));
    }
    requestRender("3d");
  });
  window.addEventListener("mouseup", e => {
    if (!drag3d) return;
    const moved = Math.hypot(e.clientX - drag3d.startX, e.clientY - drag3d.startY);
    if (moved < 4 && drag3d.btn === 0) {
      const rect = canvas3d.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const picked = (window.IfcWebEngine && window.IfcWebEngine.active)
        ? window.IfcWebEngine.pickElement3D(px, py, canvas3d, state)
        : engine3d.pickElementAt(px, py);
      selectElement(picked);
    }
    drag3d = null;
  });
  canvas3d.addEventListener("wheel", e => {
    e.preventDefault();
    const clamped = Math.max(-140, Math.min(140, e.deltaY));
    state.cam3d.dist = Math.max(2, Math.min(280, state.cam3d.dist * Math.pow(1.001, clamped)));
    requestRender("3d");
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
    const els = state.project.elements || [];
    const rect = canvas2d.parentElement.getBoundingClientRect();
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const el of els) {
      if (!Array.isArray(el.box) || el.box.length < 6) continue;
      minX = Math.min(minX, el.box[0]);
      maxX = Math.max(maxX, el.box[0] + el.box[3]);
      minZ = Math.min(minZ, el.box[2]);
      maxZ = Math.max(maxZ, el.box[2] + el.box[5]);
    }
    if (!Number.isFinite(minX)) {
      state.cam2d = { x: 0, z: 0, scale: 13.5 };
    } else {
      const spanX = Math.max(6, maxX - minX);
      const spanZ = Math.max(6, maxZ - minZ);
      const fitScale = Math.max(1.2, Math.min(48, Math.min((rect.width || 420) / (spanX * 1.18 + 3), (rect.height || 300) / (spanZ * 1.18 + 3))));
      state.cam2d = { x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5, scale: fitScale };
    }
    requestRender("2d");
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
      requestRender("2d");
    } else if (drag2d.btn === 0 && state.tool2d === "teleport") {
      const distPx = Math.hypot(sx - drag2d.startX, sy - drag2d.startY);
      if (distPx > 6) {
        drag2d.aiming = true;
        const [tx, tz] = engine2d.screenToWorld(sx, sy, state.cam2d, rect.width, rect.height);
        state.vr.level = engine2d.getPlanLevel(state);
        state.vr.x = drag2d.wx;
        state.vr.z = drag2d.wz;
        state.vr.yaw = Math.atan2(tx - drag2d.wx, -(tz - drag2d.wz));
        requestRender("2d");
        requestRender("vr");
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
        const picked = (window.IfcWebEngine && window.IfcWebEngine.active)
          ? window.IfcWebEngine.pickElement2D(sx, sy, canvas2d, state, engine2d.getPlanLevel(state))
          : engine2d.pickElementAt(sx, sy);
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
    const factor = e.deltaY < 0 ? 1.1 : 0.91;
    state.cam2d.scale = Math.max(1.0, Math.min(80, state.cam2d.scale * factor));
    requestRender("2d");
  }, { passive: false });

  // ================= VR INTERACTIONS =================
  document.querySelectorAll("#vrModeGroup .seg-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      document.querySelectorAll("#vrModeGroup .seg-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      state.vrMode = btn.dataset.vrmode;
      requestRender("vr");
    });
  });

  document.getElementById("vrEyeHeight").addEventListener("change", e => {
    state.vr.eyeHeight = parseFloat(e.target.value);
    requestRender("vr");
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
    requestRender("vr");
    requestRender("2d");
  });
  window.addEventListener("mouseup", () => { dragVr = null; });

  function moveVr(action) {
    const step = 0.6;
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
    requestRender("vr");
    requestRender("2d");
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
    document.getElementById("issueCountBadge").textContent = (state.project.issues || []).length;
    const sevText = { high: "高優先", medium: "中優先", low: "一般備註" };

    list.innerHTML = "";
    (state.project.issues || []).forEach(iss => {
      const card = document.createElement("div");
      card.className = "issue-card";
      card.innerHTML = `
        <div class="issue-head">
          <span class="severity-tag sev-${escapeHtml(iss.severity)}">${sevText[iss.severity] || "備註"}</span>
          <span class="issue-meta">${escapeHtml(iss.id)} ・ ${escapeHtml(iss.level)} ・ ${escapeHtml(iss.author)}</span>
        </div>
        <div class="issue-title">${escapeHtml(iss.title)}</div>
        <div class="issue-desc">${escapeHtml(iss.desc)}</div>
      `;
      card.addEventListener("click", () => {
        setLevel(iss.level);
        state.vr.level = iss.level;
        state.vr.x = iss.x;
        state.vr.z = iss.z;
        state.vr.yaw = iss.yaw || 0;
        state.cam2d.x = iss.x;
        state.cam2d.z = iss.z;
        const lv = state.project.levels.find(l => l.code === iss.level);
        state.cam3d.target = [iss.x, (lv ? lv.elevation : 0) + 1.8, iss.z];
        state.cam3d.dist = 14;
        requestRender();
        logSync(`跳轉至審查標註 ${iss.id}`);
      });
      list.appendChild(card);
    });
  }
  renderIssues();

  const issueModal = document.getElementById("issueModal");
  const openIssueModal = () => {
    issueModal.hidden = false;
    const activeRole = portal ? portal.role : state.actor.role;
    document.getElementById("issueAuthor").value = activeRole === state.actor.role
      ? `${state.actor.role} (${state.actor.name})`
      : activeRole;
    const el = state.project.elements.find(e => e.id === state.selectedId);
    const ctxParts = [state.activeLevel === "ALL" ? state.vr.level : state.activeLevel, portal?.room?.name, el?.name].filter(Boolean);
    const ctxLbl = document.getElementById("contextLabel");
    if (ctxLbl) ctxLbl.textContent = ctxParts.length ? `Discipline (Context: ${ctxParts.join(" / ")})` : "Discipline / Category";
    document.getElementById("issueTitle").focus();
  };
  const closeIssueModal = () => { issueModal.hidden = true; };

  document.getElementById("btnAddVrPin").addEventListener("click", openIssueModal);
  document.getElementById("btnNewIssueModal").addEventListener("click", openIssueModal);
  document.getElementById("closeIssueModal").addEventListener("click", closeIssueModal);
  document.getElementById("cancelIssueModal").addEventListener("click", closeIssueModal);

  document.getElementById("issueForm").addEventListener("submit", e => {
    e.preventDefault();
    const num = String(state.project.issues.length + 1).padStart(2, "0");
    const kindEl = document.getElementById("issueKind");
    const newIssue = {
      id: `ISS-${num}`,
      kind: kindEl ? kindEl.value : "Spatial",
      status: "Open",
      title: document.getElementById("issueTitle").value.trim(),
      severity: document.getElementById("issueSeverity").value,
      author: document.getElementById("issueAuthor").value.trim() || state.actor.name,
      level: state.vr.level,
      roomName: portal?.room?.name || "",
      roomNumber: portal?.room?.number || "",
      elementId: state.selectedId || "",
      x: Number((state.vr.x + Math.sin(state.vr.yaw) * 1.4).toFixed(2)),
      z: Number((state.vr.z - Math.cos(state.vr.yaw) * 1.4).toFixed(2)),
      yaw: state.vr.yaw,
      desc: document.getElementById("issueDesc").value.trim() || "Pinned from VR walkthrough"
    };
    state.project.issues.unshift(newIssue);
    if (portal && typeof portal.save === "function") portal.save(newIssue);
    else renderIssues();

    const lv = state.project.levels.find(l => l.code === newIssue.level);
    recordChange({
      category: "issue",
      action: "issue",
      title: `New Annotation: ${newIssue.title}`,
      targetId: newIssue.id,
      level: newIssue.level,
      location: { x: newIssue.x, y: (lv ? lv.elevation : 0) + 1.8, z: newIssue.z, yaw: newIssue.yaw },
      diffs: [{ field: `Annotation (${newIssue.kind})`, before: "", after: newIssue.desc }],
      note: `Coords (${newIssue.x}, ${newIssue.z}) · Priority: ${newIssue.severity}`
    });

    activateRightTab("issues");
    e.target.reset();
    closeIssueModal();
    requestRender("all");
    logSync(`新增審查標註 ${newIssue.id}: ${newIssue.title}`);
  });

  // ================= REVIT / IFC / JSON RECOGNITION & IMPORT CENTER =================
  const importModal = document.getElementById("importModal");
  const importDropzone = document.getElementById("importDropzone");
  const importResultBox = document.getElementById("importResultBox");
  const currentFileMetaBox = document.getElementById("currentFileMetaBox");
  const btnConfirmImport = document.getElementById("btnConfirmImport");
  const revitFileInput = document.getElementById("revitFileInput");
  const globalDropOverlay = document.getElementById("globalDropOverlay");

  function renderCurrentFileMeta() {
    const m = state.project.loadedFileMeta;
    if (!m) {
      currentFileMetaBox.hidden = true;
      return;
    }
    currentFileMetaBox.hidden = false;
    currentFileMetaBox.innerHTML = `
      <div class="section-title" style="margin-bottom:6px;">
        <span>Active Workspace File Metadata</span>
        <span class="badge-count">${escapeHtml(m.verified ? "Verified" : "Unverified")}</span>
      </div>
      <div class="meta-grid" style="margin-bottom:0;">
        <div class="meta-k">File Name</div><div class="meta-v">${escapeHtml(m.fileName || state.project.projectName)}</div>
        <div class="meta-k">File Format</div><div class="meta-v">${escapeHtml(m.fileTypeLabel || "-")}</div>
        <div class="meta-k">BIM Standard</div><div class="meta-v">${escapeHtml(m.revitVersion || state.project.revitVersion || "-")}</div>
        <div class="meta-k">Fingerprint</div><div class="meta-v"><code>${escapeHtml(m.sha256 || "-")}</code> (${escapeHtml(m.sizeLabel || "-")})</div>
      </div>
    `;
  }

  function openImportModal() {
    pendingImport = null;
    importResultBox.hidden = true;
    btnConfirmImport.hidden = true;
    renderCurrentFileMeta();
    importModal.hidden = false;
  }

  function closeImportModal() {
    importModal.hidden = true;
    pendingImport = null;
  }

  document.getElementById("btnImportRevit").addEventListener("click", openImportModal);
  document.getElementById("btnProjectInfo").addEventListener("click", openImportModal);
  document.getElementById("closeImportModal").addEventListener("click", closeImportModal);
  document.getElementById("cancelImportModal").addEventListener("click", closeImportModal);
  document.getElementById("btnChooseRevitFile").addEventListener("click", e => {
    e.stopPropagation();
    revitFileInput.click();
  });
  importDropzone.addEventListener("click", () => revitFileInput.click());

  function computeJsonDiffSummary(oldElements, newElements) {
    const oldMap = new Map(oldElements.map(e => [e.id, e]));
    const newMap = new Map(newElements.map(e => [e.id, e]));
    let added = 0;
    let removed = 0;
    let modified = 0;

    for (const [id, el] of newMap.entries()) {
      const prev = oldMap.get(id);
      if (!prev) {
        added++;
      } else if (
        prev.name !== el.name ||
        prev.material !== el.material ||
        prev.color !== el.color ||
        JSON.stringify(prev.box) !== JSON.stringify(el.box)
      ) {
        modified++;
      }
    }
    for (const id of oldMap.keys()) {
      if (!newMap.has(id)) removed++;
    }
    return { added, removed, modified };
  }

  async function handleFileInspect(file) {
    if (!file) return;
    importModal.hidden = false;
    importResultBox.hidden = false;
    btnConfirmImport.hidden = true;
    importResultBox.innerHTML = `<div class="verify-banner verify-info">Inspecting binary header and BIM metadata for <strong>${escapeHtml(file.name)}</strong>...</div>`;

    try {
      const result = await window.RevitFileParser.parseFile(file, (statusMsg) => {
        importResultBox.innerHTML = `<div class="verify-banner verify-info">${escapeHtml(statusMsg)}</div>`;
      });
      pendingImport = result;

      if (result.kind === "revit-binary") {
        const m = result.meta;
        const bannerCls = m.verified ? "verify-ok" : (m.isOle2 ? "verify-info" : "verify-warn");
        const bannerMsg = m.verified
          ? `<strong>Verified Autodesk Revit File (OLE2 Structured Storage Valid)</strong><br/>Extracted BasicFileInfo metadata and Revit build version.`
          : m.isOle2
            ? `<strong>OLE2 Compound Container Detected</strong> — partial metadata found; ready for project binding.`
            : `<strong>Non-Standard OLE2 Header</strong>: Extension is .${escapeHtml(result.extension)}, but binary signature does not match native Revit OLE2. You may still load it for tracking.`;

        const previewHtml = m.previewDataUrl
          ? `<div class="modal-preview-wrap"><div class="section-title" style="margin-bottom:4px;"><span>Extracted Embedded Revit Preview</span></div><img src="${m.previewDataUrl}" alt="Revit Preview" /></div>`
          : "";

        importResultBox.innerHTML = `
          <div class="verify-banner ${bannerCls}">${bannerMsg}</div>
          ${previewHtml}
          <div class="meta-grid">
            <div class="meta-k">File Name</div><div class="meta-v"><strong>${escapeHtml(result.fileName)}</strong></div>
            <div class="meta-k">Format</div><div class="meta-v">${escapeHtml(m.fileTypeLabel)}</div>
            <div class="meta-k">Revit Version</div><div class="meta-v">${escapeHtml(m.revitVersion)}</div>
            <div class="meta-k">Build String</div><div class="meta-v">${escapeHtml(m.buildInfo)}</div>
            <div class="meta-k">File Size</div><div class="meta-v">${escapeHtml(result.sizeLabel)}</div>
            <div class="meta-k">SHA-256</div><div class="meta-v"><code>${escapeHtml(result.sha256)}</code></div>
            <div class="meta-k">Last Author</div><div class="meta-v">${escapeHtml(m.username)}</div>
            <div class="meta-k">Worksharing</div><div class="meta-v">${escapeHtml(m.worksharing)}</div>
            <div class="meta-k">Central Path</div><div class="meta-v">${escapeHtml(m.centralPath)}</div>
            <div class="meta-k">Spatial Model</div><div class="meta-v">${result.project.levels.length} Levels · ${result.project.elements.length} BIM Elements</div>
          </div>
          <label class="import-mode-check">
            <input type="checkbox" id="chkRebuildTriView" checked />
            <span>Sync 3D / 2D / VR Tri-View to this Revit project (${result.project.levels.length} levels · ${result.project.elements.length} elements)</span>
          </label>
          <div class="verify-banner verify-info" style="margin-top:8px;margin-bottom:0;">
            Metadata${m.previewDataUrl ? " and embedded 3D thumbnail" : ""} verified. For 100% raw 1:1 Revit mesh geometry directly in-browser, export <code>.ifc</code> from Revit and drop it here.
          </div>
        `;
        btnConfirmImport.hidden = false;
      } else if (result.kind === "ifc-web") {
        const ifc = result.ifc;
        const typeSummary = Object.entries(ifc.countsByType)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 8)
          .map(([k, v]) => `${k}: ${v}`)
          .join(", ") || "True Mesh Geometry";
        const [bx, by, bz] = ifc.bounds.size;
        importResultBox.innerHTML = `
          <div class="verify-banner verify-ok">
            <strong>1:1 True IFC Geometry Parsed via Three.js + web-ifc (${escapeHtml(ifc.schema)})</strong><br/>
            Extracted <strong>${ifc.project.elements.length}</strong> architectural elements, <strong>${ifc.totalTriangles.toLocaleString()}</strong> triangles, and ${ifc.project.levels.length} storeys for 1:1 3D, 2D plan cut, and VR walkthrough.
          </div>
          <div class="meta-grid" style="margin-bottom:0;">
            <div class="meta-k">File Name</div><div class="meta-v"><strong>${escapeHtml(result.fileName)}</strong></div>
            <div class="meta-k">Engine</div><div class="meta-v">Three.js WebGL + web-ifc WASM (1:1 Mesh)</div>
            <div class="meta-k">IFC Schema</div><div class="meta-v">${escapeHtml(ifc.schema)}</div>
            <div class="meta-k">True Dimensions</div><div class="meta-v">W ${bx.toFixed(1)}m × D ${bz.toFixed(1)}m × H ${by.toFixed(1)}m</div>
            <div class="meta-k">File Size</div><div class="meta-v">${escapeHtml(result.sizeLabel)}</div>
            <div class="meta-k">Element Breakdown</div><div class="meta-v">${escapeHtml(typeSummary)}</div>
          </div>
        `;
        btnConfirmImport.hidden = false;
      } else if (result.kind === "ifc") {
        const ifc = result.ifc;
        const typeSummary = Object.entries(ifc.countsByType)
          .map(([k, v]) => `${k}: ${v}`)
          .join("、") || "僅含基礎樓層";
        const fallbackNote = ifc.fallbackReason
          ? `<div class="verify-banner verify-warn" style="margin-top:8px;margin-bottom:0;">⚠️ 未偵測到可渲染的 3D IFC 幾何實體（原因：${escapeHtml(ifc.fallbackReason)}），因此以輕量文字清單模式載入。請確認於 Revit 匯出 IFC 時有勾選輸出 3D 幾何實體。</div>`
          : "";
        importResultBox.innerHTML = `
          <div class="verify-banner verify-info">
            ℹ️ <strong>已識別 IFC 文字結構（${escapeHtml(ifc.schema)}，輕量模式）</strong><br/>
            解析出 ${ifc.project.levels.length} 個樓層、共 ${ifc.totalDetected} 個構件名稱。
          </div>
          <div class="meta-grid" style="margin-bottom:0;">
            <div class="meta-k">檔案名稱</div><div class="meta-v"><strong>${escapeHtml(result.fileName)}</strong></div>
            <div class="meta-k">IFC 架構</div><div class="meta-v">${escapeHtml(ifc.schema)}</div>
            <div class="meta-k">專案名稱</div><div class="meta-v">${escapeHtml(ifc.projectTitle)}</div>
            <div class="meta-k">檔案大小</div><div class="meta-v">${escapeHtml(result.sizeLabel)}</div>
            <div class="meta-k">偵測構件分布</div><div class="meta-v">${escapeHtml(typeSummary)}</div>
          </div>
          ${fallbackNote}
        `;
        btnConfirmImport.hidden = false;
      } else if (result.kind === "json") {
        const diff = computeJsonDiffSummary(state.project.elements, result.project.elements);
        result.diffSummary = diff;
        importResultBox.innerHTML = `
          <div class="verify-banner verify-ok">
            ✅ <strong>已識別為 Revit 外掛模型 JSON</strong><br/>
            內含 ${result.project.elements.length} 個建築構件、${(result.project.levels || []).length} 個樓層，將完整更新 3D / 2D / VR 三視圖。
          </div>
          <div class="meta-grid" style="margin-bottom:0;">
            <div class="meta-k">檔案名稱</div><div class="meta-v"><strong>${escapeHtml(result.fileName)}</strong></div>
            <div class="meta-k">專案名稱</div><div class="meta-v">${escapeHtml(result.project.projectName || result.fileName)}</div>
            <div class="meta-k">與現有模型比對</div><div class="meta-v">新增 ${diff.added}、修改 ${diff.modified}、移除 ${diff.removed} 個構件</div>
          </div>
        `;
        btnConfirmImport.hidden = false;
      }
    } catch (err) {
      pendingImport = null;
      importResultBox.innerHTML = `<div class="verify-banner verify-warn">❌ 檔案識別失敗：${escapeHtml(err.message)}</div>`;
    }
  }

  btnConfirmImport.addEventListener("click", () => {
    if (!pendingImport) return;
    const prevName = state.project.projectName;
    const prevVer = state.project.revitVersion;
    const importedAt = new Date().toLocaleString("zh-Hant", { hour12: false });

    if (pendingImport.kind === "revit-binary") {
      if (window.IfcWebEngine) window.IfcWebEngine.clearModel();
      const m = pendingImport.meta;
      const rebuildTri = document.getElementById("chkRebuildTriView")?.checked !== false;
      if (rebuildTri && pendingImport.project) {
        state.project = structuredClone(pendingImport.project);
      } else {
        state.project.projectName = pendingImport.fileName;
        state.project.revitVersion = m.revitVersion;
      }
      state.project.loadedFileMeta = {
        fileName: pendingImport.fileName,
        fileTypeLabel: m.fileTypeLabel,
        revitVersion: m.revitVersion,
        verified: m.verified,
        sizeLabel: pendingImport.sizeLabel,
        sha256: pendingImport.sha256,
        username: m.username,
        centralPath: m.centralPath,
        previewDataUrl: m.previewDataUrl || null,
        importedAt
      };
      state.activeLevel = "ALL";
      state.selectedId = null;
      updateProjectHeader();
      renderLevels();
      renderWaypoints();
      renderIssues();
      selectElement(null);
      autoFitAllViewports();
      recordChange({
        category: "import",
        action: "import",
        title: `匯入並識別 Revit 檔案：${pendingImport.fileName}`,
        targetId: pendingImport.sha256,
        level: "ALL",
        diffs: [
          { field: "載入專案檔", before: prevName, after: pendingImport.fileName },
          { field: "Revit 版本", before: prevVer || "-", after: m.revitVersion },
          { field: "三視圖更新", before: "", after: rebuildTri ? `已重建 ${state.project.levels.length} 層 / ${state.project.elements.length} 構件並同步三視圖` : "僅更新專案中繼資訊" }
        ],
        note: `檔案大小 ${pendingImport.sizeLabel}・最後存檔者：${m.username}`
      });
      showToast(`✅ 三視圖已更新：${pendingImport.fileName}（${state.project.levels.length} 層・${state.project.elements.length} 構件）`);
      logSync(`已識別並匯入 Revit 檔案：${pendingImport.fileName} (${m.revitVersion})，三視圖已同步更新`);
    } else if (pendingImport.kind === "ifc-web") {
      const ifc = pendingImport.ifc;
      window.IfcWebEngine.activatePreparedModel(ifc);
      state.project = ifc.project;
      state.project.loadedFileMeta = {
        fileName: pendingImport.fileName,
        fileTypeLabel: `OpenBIM IFC 1:1 幾何 (${ifc.schema})`,
        revitVersion: `OpenBIM ${ifc.schema}`,
        verified: true,
        sizeLabel: pendingImport.sizeLabel,
        sha256: `${ifc.totalTriangles.toLocaleString()} TRIS`,
        importedAt
      };
      state.activeLevel = "ALL";
      state.vr.level = state.project.levels[0]?.code || "1F";
      state.selectedId = null;
      updateProjectHeader();
      renderLevels();
      renderWaypoints();
      renderIssues();
      selectElement(null);
      autoFitAllViewports();
      recordChange({
        category: "import",
        action: "import",
        title: `1:1 匯入真實 IFC 模型：${pendingImport.fileName}`,
        targetId: `${ifc.project.elements.length} 構件`,
        level: "ALL",
        diffs: [
          { field: "載入專案檔", before: prevName, after: pendingImport.fileName },
          { field: "真實 3D 幾何", before: "", after: `${ifc.project.levels.length} 樓層 / ${ifc.project.elements.length} 構件 / ${ifc.totalTriangles.toLocaleString()} 三角面` }
        ],
        note: `使用 Three.js + web-ifc 1:1 還原（${ifc.schema}）`
      });
      showToast(`✅ 1:1 真實 IFC 已載入：${pendingImport.fileName}（${ifc.project.elements.length} 構件・${ifc.totalTriangles.toLocaleString()} 三角面）`);
      logSync(`透過 Three.js + web-ifc 成功載入真實 IFC 模型：${pendingImport.fileName}`);
    } else if (pendingImport.kind === "ifc") {
      if (window.IfcWebEngine) window.IfcWebEngine.clearModel();
      const ifc = pendingImport.ifc;
      state.project = ifc.project;
      state.project.loadedFileMeta = {
        fileName: pendingImport.fileName,
        fileTypeLabel: `OpenBIM IFC 檔案 (${ifc.schema})`,
        revitVersion: `OpenBIM ${ifc.schema}`,
        verified: true,
        sizeLabel: pendingImport.sizeLabel,
        sha256: "IFC-STEP",
        importedAt
      };
      state.activeLevel = "ALL";
      state.vr.level = state.project.levels[0]?.code || "1F";
      state.selectedId = null;
      updateProjectHeader();
      renderLevels();
      renderWaypoints();
      renderIssues();
      selectElement(null);
      autoFitAllViewports();
      recordChange({
        category: "import",
        action: "import",
        title: `匯入 IFC 建築模型：${pendingImport.fileName}`,
        targetId: ifc.schema,
        level: "ALL",
        diffs: [
          { field: "載入專案檔", before: prevName, after: pendingImport.fileName },
          { field: "解析結果", before: "", after: `${ifc.project.levels.length} 樓層 / ${ifc.project.elements.length} 構件` }
        ],
        note: `由 OpenBIM ${ifc.schema} 匯入`
      });
      showToast(`✅ 三視圖已更新：${pendingImport.fileName}（${ifc.project.levels.length} 層・${ifc.project.elements.length} 構件）`);
      logSync(`成功解析並匯入 IFC 模型：${pendingImport.fileName} (${ifc.project.elements.length} 個構件)`);
    } else if (pendingImport.kind === "json") {
      if (window.IfcWebEngine) window.IfcWebEngine.clearModel();
      const diff = pendingImport.diffSummary || computeJsonDiffSummary(state.project.elements, pendingImport.project.elements);
      state.project = pendingImport.project;
      if (!Array.isArray(state.project.levels) || !state.project.levels.length) {
        state.project.levels = structuredClone(window.DEFAULT_BIM_PROJECT.levels);
      }
      if (!Array.isArray(state.project.issues)) state.project.issues = [];
      if (!Array.isArray(state.project.waypoints)) state.project.waypoints = [];
      if (!Array.isArray(state.project.rooms)) state.project.rooms = [];
      if (!Array.isArray(state.project.doors)) state.project.doors = [];
      state.project.loadedFileMeta = {
        fileName: pendingImport.fileName,
        fileTypeLabel: "Revit 外掛幾何 JSON (.json)",
        revitVersion: state.project.revitVersion || "Revit JSON",
        verified: true,
        sizeLabel: pendingImport.sizeLabel,
        sha256: "JSON-MODEL",
        importedAt
      };
      state.activeLevel = "ALL";
      state.vr.level = state.project.levels[0]?.code || "1F";
      state.selectedId = null;
      updateProjectHeader();
      renderLevels();
      renderWaypoints();
      renderIssues();
      selectElement(null);
      autoFitAllViewports();
      recordChange({
        category: "import",
        action: "import",
        title: `匯入 Revit 模型 JSON：${pendingImport.fileName}`,
        targetId: `${state.project.elements.length} 構件`,
        level: "ALL",
        diffs: [
          { field: "載入專案檔", before: prevName, after: state.project.projectName || pendingImport.fileName },
          { field: "模型差異比對", before: "", after: `新增 ${diff.added} / 修改 ${diff.modified} / 移除 ${diff.removed}` }
        ],
        note: `完整幾何匯入，檔案大小 ${pendingImport.sizeLabel}`
      });
      showToast(`✅ 三視圖已更新：${pendingImport.fileName}（${state.project.elements.length} 構件）`);
      logSync(`成功載入專案 JSON (${state.project.elements.length} 個構件)`);
    }

    persistWorkspace();
    closeImportModal();
    if (portal) {
      portal.room = null;
      portal.restore();
      portal.updateHeaderBadges();
      // 匯入完成後立即進入 BIM 模型三視圖檢視，確保三視圖即時呈現在眼前
      if (portal.page !== "model") {
        portal.go("model");
      } else {
        portal.refreshInfo();
      }
    }
    activateRightTab("changes");
    requestRender("all");
  });

  revitFileInput.addEventListener("change", e => {
    const file = e.target.files[0];
    if (file) handleFileInspect(file);
    e.target.value = "";
  });

  // Dropzone inside modal
  importDropzone.addEventListener("dragover", e => {
    e.preventDefault();
    importDropzone.classList.add("dragover");
  });
  importDropzone.addEventListener("dragleave", () => {
    importDropzone.classList.remove("dragover");
  });
  importDropzone.addEventListener("drop", e => {
    e.preventDefault();
    importDropzone.classList.remove("dragover");
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileInspect(file);
  });

  // Global window Drag & Drop for Revit / IFC / JSON files
  let dragDepth = 0;
  window.addEventListener("dragenter", e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      dragDepth++;
      globalDropOverlay.hidden = false;
    }
  });
  window.addEventListener("dragover", e => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types).includes("Files")) {
      e.preventDefault();
    }
  });
  window.addEventListener("dragleave", () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) globalDropOverlay.hidden = true;
  });
  window.addEventListener("drop", e => {
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      e.preventDefault();
      dragDepth = 0;
      globalDropOverlay.hidden = true;
      handleFileInspect(e.dataTransfer.files[0]);
    }
  });

  // ================= REVIT PLUGIN BRIDGE & EXPORT =================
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
          if (msg.project && Array.isArray(msg.project.elements)) {
            pendingImport = {
              kind: "json",
              fileName: msg.project.projectName || "Revit即時推送.json",
              sizeLabel: "WebSocket 串流",
              project: msg.project
            };
            btnConfirmImport.click();
          }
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
      level: state.project.levels[1]?.code || state.project.levels[0]?.code || "2F",
      box: [6.0, 3.8, -4.8, 1.8, 1.5, 1.2],
      color: "#f59e0b",
      material: "鍍鋅防音鋼板",
      area: "11.2 m²",
      volume: "3.24 m³",
      phase: "新建工程"
    };
    state.project.elements.push(el);
    recordChange({
      category: "element",
      action: "add",
      title: `Revit 外掛推送新增構件：${el.name}`,
      targetId: el.id,
      level: el.level,
      diffs: [{ field: "新增構件", before: "", after: `${el.family} (${el.material})` }],
      note: "來自 Revit Add-in 即時同步推送"
    });
    setLevel(el.level);
    selectElement(el);
    logSync(`模擬 Revit Add-in 推送新構件 ${newId}，三視圖已同步更新！`);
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
      revitVersion: state.project.revitVersion,
      loadedFileMeta: state.project.loadedFileMeta,
      totalElements: state.project.elements.length,
      totalClientChanges: state.changeLogs.length,
      vrCameraState: state.vr,
      clientChangeLogs: state.changeLogs,
      issues: state.project.issues
    });
    logSync("已匯出完整 BIM × VR 審查與業主變更報告 JSON");
  });

  if (typeof window.startHub === "function") {
    portal = window.startHub({
      state,
      setLevel,
      selectElement,
      requestRender,
      activateRightTab,
      renderIssues,
      openIssueModal,
      openImportModal,
      recordChange,
      revertChange,
      locateChangeById,
      focusLevelView,
      startWorkspace4D
    });
  }

  logSync("RevitSync Hub V2 整合版初始化完成（V2 介面 + 1:1 Three.js/web-ifc + 業主變更追蹤）");
})();
