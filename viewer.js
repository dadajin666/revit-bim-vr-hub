function setupViewer(h) {
  const { $, state: s, esc, project, setLevel, selectElement, requestRender } = h;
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
      "<strong>Levels & Spaces</strong>" +
      '<select aria-label="Level" id="floorPick"><option value="ALL">All Levels</option>' +
      p.levels.map(l => '<option value="' + esc(l.code) + '">' + esc(l.code + " " + l.name) + "</option>").join("") +
      "</select>" +
      '<select id="roomPick" aria-label="Space"><option value="">Select Space</option>' +
      (p.rooms || []).map((x, i) => s.activeLevel === "ALL" || x.level === s.activeLevel ? '<option value="' + i + '">' + esc(x.number + " " + x.name) + "</option>" : "").join("") +
      "</select><hr>" +
      (r
        ? '<div class="hsmall">' + esc(r.level + " / " + r.number) + "</div><h2>" + esc(r.name) + '</h2><p class="area">' + esc(r.area || "Area N/A") + (Number.isFinite(area) ? " · " + (area * 10.7639).toFixed(0) + " sq ft" : "") + '</p><p class="hsmall">Floor: ' + esc(r.floorMaterial || "Specified in BIM") + "<br>Ceiling: " + esc(r.ceilingMaterial || "Specified in BIM") + '</p><button id="planRoom">Locate on Plan</button><button id="walkRoom">Enter VR Walk</button>'
        : "<h2>" + esc(s.activeLevel === "ALL" ? "Full Building" : s.activeLevel) + "</h2><p>Select a storey or click any element in 3D / 2D to inspect parameters and record design revisions.</p>") +
      (el
        ? '<hr><div class="hsmall">Selected · ' + esc(el.level) + "</div><strong>" + esc(el.name) + "</strong><p>" + esc(el.material || "Material N/A") + '</p><button class="primary" id="ownerEditEl">Edit Element (Track Revision)</button><button id="clearEl">Clear Selection</button>'
        : "") +
      '<hr><button class="primary" id="pin">Pin Review Note</button><button data-go="changes">Revision Log (' + (s.changeLogs || []).length + ')</button><button data-go="reviews">Design Reviews</button>';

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
      const t = Math.min(1, Math.max(0, (now - start) / 480));
      const mix = (a, b) => a + (b - a) * t * t * (3 - 2 * t);
      s.cam3d.target = destination.target.map((v, i) => mix(initial.target[i], v));
      s.cam3d.dist = mix(initial.dist, destination.dist);
      requestRender("3d");
      if (t < 1) requestAnimationFrame(draw);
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
      '<button id="prevStop" ' + (i ? "" : "disabled") + '>← Previous</button>' +
      '<div class="hfill"><b>' + (i + 1) + " / " + stops.length + " · " + esc(wp.name) + '</b><div class="hsmall">' + esc(wp.desc) + "</div></div>" +
      '<button id="endTour">Free Explore</button>' +
      '<button class="primary" id="nextStop">' + (i === stops.length - 1 ? "Finish Tour" : "Next Stop →") + "</button>";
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
      '<button data-go="home">← Overview</button><strong>' + (h.simple ? "Client View" : "Studio Mode") + '</strong><div class="hfill"></div>' +
      (h.simple ? '<button data-view="3d">3D</button><button data-view="tri">Tri-View</button><button data-view="dual">Dual</button><button data-view="2d">Plan</button><button data-view="vr">VR</button><button id="toggleInfo">Space Info</button>' : "") +
      '<button id="barImportBtn">Import Revit / IFC</button>' +
      '<button id="switchMode">' + (h.simple ? "Studio Mode" : "Client View") + '</button><button id="full">Fullscreen</button>';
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
