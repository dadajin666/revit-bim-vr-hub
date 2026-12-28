function setupViewer(h) {
  const { $, state: s, esc, t, project, setLevel, selectElement, requestRender } = h;
  const bar = $("viewerBar"), space = $("space"), tour = $("tour");
  const route = () => [...(project().waypoints || [])].sort((a, b) => Number(b.level === "ALL") - Number(a.level === "ALL"));

  function layout(k) {
    const btn = document.querySelector('[data-layout="' + k + '"]');
    if (btn) btn.click();
    bar.querySelectorAll("[data-view]").forEach(b => b.classList.toggle("chosen", b.dataset.view === k));
    requestRender("all");
  }

  function info() {
    const r = h.room, p = project(), el = p.elements.find(x => x.id === s.selectedId);
    const area = parseFloat(r?.area);
    space.innerHTML =
      "<strong>" + esc(t("vwLevelsSpaces")) + "</strong>" +
      '<select aria-label="Level" id="floorPick"><option value="ALL">' + esc(t("vwAllLevels")) + "</option>" +
      p.levels.map(l => '<option value="' + esc(l.code) + '">' + esc(l.code + " " + l.name) + "</option>").join("") +
      "</select>" +
      '<select id="roomPick" aria-label="Space"><option value="">' + esc(t("vwSelectSpace")) + "</option>" +
      (p.rooms || []).map((x, i) => s.activeLevel === "ALL" || x.level === s.activeLevel ? '<option value="' + i + '">' + esc(x.number + " " + x.name) + "</option>" : "").join("") +
      "</select><hr>" +
      (r
        ? '<div class="hsmall">' + esc(r.level + " / " + r.number) + "</div><h2>" + esc(r.name) + '</h2><p class="area">' + esc(r.area || "Area N/A") + (Number.isFinite(area) ? " · " + (area * 10.7639).toFixed(0) + " sq ft" : "") + '</p><p class="hsmall">' + esc(t("vwFloorLabel")) + esc(r.floorMaterial || "BIM") + "<br>" + esc(t("vwCeilingLabel")) + esc(r.ceilingMaterial || "BIM") + '</p><button id="planRoom">' + esc(t("vwLocatePlan")) + '</button><button id="walkRoom">' + esc(t("vwEnterVr")) + "</button>"
        : "<h2>" + esc(s.activeLevel === "ALL" ? t("vwFullBuilding") : s.activeLevel) + "</h2><p>" + esc(t("vwSpaceEmptyHint")) + "</p>") +
      (el
        ? '<hr><div class="hsmall">' + esc(t("vwSelectedPrefix")) + esc(el.level) + "</div><strong>" + esc(el.name) + "</strong><p>" + esc(el.material || "Material N/A") + '</p><button class="primary" id="ownerEditEl">' + esc(t("vwEditTrack")) + '</button><button id="clearEl">' + esc(t("vwClearSel")) + "</button>"
        : "") +
      '<hr><button class="primary" id="pin">' + esc(t("vwPinNote")) + '</button><button data-go="changes">' + esc(t("nav_changes")) + " (" + (s.changeLogs || []).length + ')</button><button data-go="reviews">' + esc(t("nav_reviews")) + "</button>";

    $("floorPick").value = s.activeLevel;
    $("roomPick").value = r ? String((p.rooms || []).indexOf(r)) : "";
    $("floorPick").onchange = e => {
      setLevel(e.target.value);
      h.room = null;
      selectElement(null);
      if (typeof h.focusLevelView === "function") h.focusLevelView(e.target.value);
      layout(s.layout === "vr" ? "vr" : "3d");
      info();
    };
    $("roomPick").onchange = e => {
      if (e.target.value === "") { h.room = null; info(); }
      else focus((p.rooms || [])[+e.target.value], "3d");
    };
    if (r) {
      $("planRoom").onclick = () => focus(r, "2d");
      $("walkRoom").onclick = () => focus(r, "vr");
    }
    if (el) {
      $("clearEl").onclick = () => selectElement(null);
      $("ownerEditEl").onclick = () => {
        h.simple = false;
        h.go("model");
        selectElement(el);
        const editBtn = $("btnToggleClientEdit");
        const editForm = $("clientEditForm");
        if (editForm && editForm.hidden && editBtn) editBtn.click();
      };
    }
    $("pin").onclick = h.openIssueModal;
  }

  let animation = 0;
  function glide(destination, visible) {
    const token = ++animation;
    const initial = structuredClone(s.cam3d);
    if (!visible || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      Object.assign(s.cam3d, destination);
      return;
    }
    const start = performance.now();
    function draw(now) {
      if (token !== animation || s.layout !== "3d" || h.page !== "model") return;
      const tNorm = Math.min(1, Math.max(0, (now - start) / 480));
      const mix = (a, b) => a + (b - a) * tNorm * tNorm * (3 - 2 * tNorm);
      s.cam3d.target = destination.target.map((v, i) => mix(initial.target[i], v));
      s.cam3d.dist = mix(initial.dist, destination.dist);
      requestRender("3d");
      if (tNorm < 1) requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }

  $("viewportGrid").addEventListener("pointerdown", () => animation++);
  $("viewportGrid").addEventListener("wheel", () => animation++);

  function focus(r, k) {
    if (!tour.hidden && h.room !== r) { tour.hidden = true; h.stop = -1; }
    h.room = r;
    selectElement(null);
    setLevel(r.level);
    Object.assign(s.vr, { x: r.x, z: r.z, pitch: 0, yaw: 0 });
    Object.assign(s.cam2d, { x: r.x, z: r.z });
    const targetDist = (window.IfcWebEngine && window.IfcWebEngine.active) ? Math.max(22, s.cam3d.dist * 0.65) : 17;
    glide({ target: [r.x, (project().levels.find(l => l.code === r.level)?.elevation || 0) + 1.5, r.z], dist: targetDist }, k === "3d" && h.page === "model");
    layout(k);
    info();
  }

  function step(i) {
    animation++;
    const stops = route(), wp = stops[i];
    if (!wp) return;
    h.stop = i;
    const map = { "wp-lobby": "101", "wp-exhibit": "102", "wp-office": "201", "wp-boardroom": "301" };
    h.room = (project().rooms || []).find(r => r.level === wp.level && r.number === map[wp.id]) || null;
    selectElement(null);
    setLevel(wp.level);
    Object.assign(s.vr, wp.vr);
    Object.assign(s.cam3d, { target: [0, (project().levels.find(l => l.code === wp.level)?.elevation ?? 3) + 1.5, 0] }, wp.cam3d);
    Object.assign(s.cam2d, { x: s.vr.x, z: s.vr.z });
    tour.innerHTML =
      '<button id="prevStop" ' + (i ? "" : "disabled") + ">" + esc(t("vwPrevStop")) + "</button>" +
      '<div class="hfill"><b>' + (i + 1) + " / " + stops.length + " · " + esc(wp.name) + '</b><div class="hsmall">' + esc(wp.desc) + "</div></div>" +
      '<button id="endTour">' + esc(t("vwFreeExplore")) + "</button>" +
      '<button class="primary" id="nextStop">' + esc(i === stops.length - 1 ? t("vwFinishTour") : t("vwNextStop")) + "</button>";
    $("prevStop").onclick = () => step(i - 1);
    $("nextStop").onclick = () => i === stops.length - 1 ? h.go("home") : step(i + 1);
    $("endTour").onclick = () => h.go("model");
    layout(wp.level === "ALL" ? "3d" : "vr");
    info();
  }

  h.refreshInfo = () => { if (h.simple && !space.hidden) info(); };

  h.viewer = next => {
    animation++;
    const touring = next === "tour" && route().length > 0;
    if (next === "tour" && !touring) h.flash("No curated tour viewpoints found in this model.");
    if (touring) {
      h.simple = true;
      $("btnResetLayers").click();
      document.querySelector('[data-mode="shaded"]').click();
      $("sectionCutSlider").value = $("sectionCutSlider").max;
      $("sectionCutSlider").dispatchEvent(new Event("input"));
    }
    $("hub").classList.toggle("simple", h.simple);
    if (!h.simple && window.innerWidth <= 900 && !$("leftSidebar").classList.contains("collapsed")) {
      $("toggleLeftSidebar").click();
    }
    space.hidden = !h.simple;
    tour.hidden = !touring;
    bar.innerHTML =
      '<button data-go="home">' + esc(t("vwBackOverview")) + "</button><strong>" + esc(h.simple ? t("vwClientView") : t("vwStudioMode")) + '</strong><div class="hfill"></div>' +
      (h.simple ? '<button data-view="3d">3D</button><button data-view="tri">' + esc(t("vwTri")) + '</button><button data-view="dual">' + esc(t("vwDual")) + '</button><button data-view="2d">' + esc(t("vwPlan")) + '</button><button data-view="vr">VR</button><button id="toggleInfo">' + esc(t("vwSpaceInfo")) + "</button>" : "") +
      '<button id="barImportBtn">' + esc(t("headerImport")) + "</button>" +
      '<button id="switchMode">' + esc(h.simple ? t("vwStudioMode") : t("vwClientView")) + '</button><button id="full">' + esc(t("vwFullscreen")) + "</button>";
    bar.querySelectorAll("[data-view]").forEach(b => { b.onclick = () => layout(b.dataset.view); });
    $("barImportBtn").onclick = () => h.openImportModal();
    $("switchMode").onclick = () => { h.simple = !h.simple; h.go("model"); };
    $("full").onclick = async () => {
      try {
        if (document.fullscreenElement) await document.exitFullscreen();
        else await document.documentElement.requestFullscreen();
      } catch {
        h.flash("Fullscreen is not available in this browser.");
      }
    };
    if (h.simple) {
      $("toggleInfo").onclick = () => { space.hidden = !space.hidden; if (!space.hidden) info(); requestRender("all"); };
      if (touring) step(0);
      else { info(); layout(h.jumpView || "tri"); }
    } else {
      layout("tri");
    }
    h.jumpView = null;
  };

  h.jump = i => {
    const x = (project().issues || [])[i];
    if (!x) return;
    h.room = (project().rooms || []).find(r => r.level === x.level && r.number === x.roomNumber) || null;
    h.jumpView = "vr";
    h.go("model");
    const item = $("issueList").children[i];
    if (item) item.click();
    selectElement(project().elements.find(el => el.id === x.elementId) || null);
    if (!h.simple) h.activateRightTab("issues");
    h.refreshInfo();
    requestRender("all");
  };
}
