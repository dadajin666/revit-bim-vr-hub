function setupDashboard(h) {
  const { $, esc, project, state: s } = h;

  function renderPreviewCanvas() {
    const c = $("preview");
    if (!c || !c.offsetWidth) return;
    const p = project();
    const els = p.elements || [];
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const el of els) {
      if (!Array.isArray(el.box) || el.box.length < 6) continue;
      minX = Math.min(minX, el.box[0]);
      maxX = Math.max(maxX, el.box[0] + el.box[3]);
      minY = Math.min(minY, el.box[1]);
      maxY = Math.max(maxY, el.box[1] + el.box[4]);
      minZ = Math.min(minZ, el.box[2]);
      maxZ = Math.max(maxZ, el.box[2] + el.box[5]);
    }
    const cx = Number.isFinite(minX) ? (minX + maxX) * 0.5 : 0;
    const cy = Number.isFinite(minY) ? (minY + maxY) * 0.5 : 5;
    const cz = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 : 0;
    const diag = Number.isFinite(minX) ? Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) : 30;
    const previewState = {
      ...s,
      activeLevel: "ALL",
      selectedId: null,
      sectionCutY: 9999,
      renderMode: "shaded",
      visibleCategories: Object.fromEntries(Object.keys(s.visibleCategories).map(k => [k, true])),
      cam3d: { target: [cx, cy, cz], yaw: 0.68, pitch: 0.44, dist: Math.max(14, diag * 1.15) }
    };

    if (window.IfcWebEngine && window.IfcWebEngine.active) {
      window.IfcWebEngine.render3D(c, previewState);
    } else {
      new Bim3DEngine(c, document.createElement("canvas")).render3D(previewState);
    }
  }

  const preview = new ResizeObserver(renderPreviewCanvas);

  function renderChangesPage() {
    const sheet = $("sheet");
    const logs = s.changeLogs || [];
    const total = logs.length;
    const elemCount = logs.filter(c => c.category === "element").length;
    const issueCount = logs.filter(c => c.category === "issue").length;
    const importCount = logs.filter(c => c.category === "import").length;

    const actionLabels = {
      modify: "Modified",
      delete: "Removed",
      add: "Added",
      import: "Model Import",
      issue: "Client Request",
      revert: "Reverted"
    };

    const cardsHtml = logs.length
      ? logs.map(chg => {
          const diffs = (chg.diffs || []).map(d =>
            '<div class="diff-line"><span class="diff-field">' + esc(d.field) + ":</span>" +
            (d.before ? '<span class="diff-old">' + esc(d.before) + '</span><span class="diff-arrow">→</span>' : "") +
            '<span class="diff-new">' + esc(d.after) + "</span></div>"
          ).join("");
          const canLocate = Boolean(
            project().elements.some(e => e.id === chg.targetId) ||
            (chg.location && typeof chg.location.x === "number")
          );
          const canRevert = Boolean(!chg.reverted && chg.snapshotBefore && (chg.action === "modify" || chg.action === "delete"));
          return (
            '<article class="desk-change-card">' +
              '<div class="desk-change-head">' +
                '<span class="pill ' + (chg.action === "delete" ? "high" : chg.action === "import" || chg.action === "add" ? "done" : "") + '">' + esc(actionLabels[chg.action] || "Revision") + (chg.reverted ? " (Reverted)" : "") + "</span>" +
                '<strong>' + esc(chg.title) + "</strong>" +
                '<span class="hsmall">' + esc(chg.id + " · " + chg.actorRole + " (" + chg.actorName + ") · " + chg.level + " · " + chg.timeLabel) + "</span>" +
              "</div>" +
              (diffs ? '<div class="desk-change-diffs">' + diffs + "</div>" : "") +
              (chg.note ? '<p class="hsmall">Note: ' + esc(chg.note) + "</p>" : "") +
              '<div class="desk-change-actions">' +
                (canLocate ? '<button type="button" data-chg-locate="' + esc(chg.id) + '">Locate in Model ↗</button>' : "") +
                (canRevert ? '<button type="button" data-chg-revert="' + esc(chg.id) + '">Undo Revision</button>' : "") +
              "</div>" +
            "</article>"
          );
        }).join("")
      : '<p class="hsmall" style="margin-top:20px;">No revisions recorded yet. Select any element inside the BIM Workspace to edit finishes/dimensions, or click "+ Log Request".</p>';

    sheet.innerHTML =
      '<div class="hrow"><h1 class="hfill">Client Revision Log</h1>' +
        '<button type="button" id="deskAddChange" class="primary">+ Log Request</button>' +
        '<button type="button" id="deskExportCsv">Export CSV (Excel)</button>' +
        '<button type="button" id="deskExportJson">Export JSON</button>' +
      "</div>" +
      '<p class="hsmall">Complete before-and-after audit trail of element edits, removals, restorations, review updates, and Revit / IFC imports.</p>' +
      '<div class="metrics">' +
        '<div class="metric"><span class="hsmall">Total Revisions</span><strong>' + total + "<small>logs</small></strong></div>" +
        '<div class="metric"><span class="hsmall">Element Edits</span><strong>' + elemCount + "<small>items</small></strong></div>" +
        '<div class="metric"><span class="hsmall">Reviews & Notes</span><strong>' + issueCount + "<small>items</small></strong></div>" +
        '<div class="metric"><span class="hsmall">Model Imports</span><strong>' + importCount + "<small>files</small></strong></div>" +
      "</div>" +
      '<div class="hlist">' + cardsHtml + "</div>";

    $("deskAddChange").onclick = () => $("btnAddManualChange").click();
    $("deskExportCsv").onclick = () => $("btnExportChangesCsv").click();
    $("deskExportJson").onclick = () => $("btnExportChangesJson").click();

    sheet.querySelectorAll("[data-chg-locate]").forEach(btn => {
      btn.onclick = () => {
        h.go("model");
        h.locateChangeById(btn.dataset.chgLocate);
      };
    });
    sheet.querySelectorAll("[data-chg-revert]").forEach(btn => {
      btn.onclick = () => {
        h.revertChange(btn.dataset.chgRevert);
        renderChangesPage();
      };
    });
  }

  h.dashboard = page => {
    preview.disconnect();
    const p = project();
    const sheet = $("sheet");
    const list = p.issues || [];
    const open = list.filter(x => x.status !== "Resolved");
    const logs = s.changeLogs || [];
    const heading = (label, title) => "<h1>" + esc(title.replaceAll("_", " ")) + "</h1>";
    const controls =
      '<div class="hrow">' +
        '<button class="primary" data-go="tour">Start Guided Tour →</button>' +
        '<button data-go="model">Open Tri-View</button>' +
        '<button data-go="import">Import Revit / IFC</button>' +
        '<button data-go="changes">Revision Log (' + logs.length + ")</button>" +
      "</div>";
    const engineLabel = (window.IfcWebEngine && window.IfcWebEngine.active) ? "WebGL 1:1 True IFC" : "Spatial Model";
    const model =
      '<div class="hpanel modelPanel">' +
        '<div class="hrow"><h2 class="hfill">Architectural Model</h2><span class="hsmall">' + engineLabel + " · " + p.elements.length + " elements</span></div>" +
        '<div class="hpreview"><canvas id="preview" aria-label="Full Building 3D Preview"></canvas></div>' +
        controls +
      "</div>";

    if (page === "reviews") return h.reviews();
    if (page === "changes") return renderChangesPage();

    if (page === "settings") {
      const m = p.loadedFileMeta;
      sheet.innerHTML =
        heading("SETTINGS", "Project Settings") +
        '<div class="hlist">' +
          '<div class="hpanel"><h2>' + esc(p.projectName) + "</h2>" +
            "<p>Active Stakeholder: <strong>" + esc(h.role) + "</strong></p>" +
            "<p>Source Version: " + esc(p.revitVersion || "N/A") + (m ? " · Fingerprint " + esc(m.sha256 || "-") : "") + "</p>" +
            "<p>Drag and drop <code>.ifc</code> (Three.js + web-ifc 1:1 geometry), native <code>.rvt/.rfa/.rte</code>, or <code>.json</code> models at any time. All stakeholder modifications are tracked locally.</p>" +
            '<div class="hrow"><button id="switchRole">Switch Stakeholder</button><button data-go="import">Import New Model</button></div>' +
          "</div>" +
          '<div class="hpanel"><h2>Persistence & Handover Export</h2>' +
            "<p>Annotations and revision logs auto-save in your local browser. Export CSV (Excel) or structured JSON reports prior to team handover.</p>" +
            '<div class="hrow"><button data-go="export">Export Full Report JSON</button><button id="settingsExportCsv">Export Revision CSV</button><button id="settingsReset">Reset to Sample Model</button></div>' +
          "</div>" +
        "</div>";
      $("switchRole").onclick = () => $("identity").click();
      $("settingsExportCsv").onclick = () => $("btnExportChangesCsv").click();
      $("settingsReset").onclick = () => $("btnResetProjectData").click();
      return;
    }

    if (page === "projects") {
      sheet.innerHTML =
        heading("PROJECTS", "Project Portfolio") +
        '<div class="hgrid">' +
          model +
          '<div class="hpanel"><h2>' + esc(p.projectName) + "</h2>" +
            "<p>" + p.levels.length + " levels · " + (p.rooms || []).length + " spaces · " + p.elements.length + " elements</p>" +
            '<p class="hsmall">BIM Standard: ' + esc(p.revitVersion || "-") + "</p>" +
            '<div class="hrow" style="margin-top:16px;"><button class="primary" data-go="home">Open Overview →</button><button data-go="import">Import Revit / IFC</button></div>' +
          "</div>" +
        "</div>";
    } else {
      const demo = p === s.sample;
      const area = (p.rooms || []).reduce((a, r) => a + parseFloat(r.area), 0);
      const metrics = [
        ["Levels", p.levels.length, "storeys"],
        ["BIM Elements", p.elements.length, "items"],
        ["Revision Logs", logs.length, "records"],
        ["Gross Floor Area", Number.isFinite(area) && (p.rooms || []).length ? area.toFixed(0) : "—", "m²"]
      ];
      const tile = x => '<button class="issueLink" data-jump="' + list.indexOf(x) + '">' + h.meta(x) + "<b>" + esc(x.title) + " ↗</b></button>";
      const recentChangesHtml = logs.slice(0, 3).map(c =>
        "<p><strong>" + esc(c.id) + "</strong> " + esc(c.title) + " · " + esc(c.actorRole) + " · " + esc(c.timeLabel) + "</p>"
      ).join("");

      sheet.innerHTML =
        heading("PROJECT OVERVIEW", p.projectName.replace(/\.(rvt|ifc|json)$/i, "")) +
        '<div class="hgrid">' +
          model +
          '<section class="hpanel"><div class="hrow"><h2 class="hfill">Open Reviews · ' + open.length + '</h2><button data-go="reviews">View All</button></div>' +
          (open.slice(0, 3).map(tile).join("") || "<p>No pending review annotations.</p>") +
          "</section>" +
        "</div>" +
        '<div class="metrics">' + metrics.map(([k, v, u]) => '<div class="metric"><span class="hsmall">' + k + "</span><strong>" + v + "<small>" + u + "</small></strong></div>").join("") + "</div>" +
        '<div class="hgrid lower">' +
          '<section class="hpanel"><h2>Project Phase & Ingestion</h2>' +
            (demo
              ? '<p>Design Development · 65% (Reference Model)</p><progress value="65" max="100"></progress><div class="milestones"><span>Schematic</span><b>Design Dev.</b><span>Construction Docs</span></div>'
              : "<p>Active File: <strong>" + esc(p.projectName) + "</strong></p><p class=\"hsmall\">Standard: " + esc(p.revitVersion || "-") + " · Elements: " + p.elements.length + "</p>") +
          "</section>" +
          '<section class="hpanel"><div class="hrow"><h2 class="hfill">Recent Client Revisions</h2><button data-go="changes">Full Log</button></div>' +
            (recentChangesHtml || '<p class="hsmall">No revisions logged yet. Edit any element or import a new model to begin tracking.</p>') +
          "</section>" +
        "</div>";
    }

    const prevEl = $("preview");
    if (prevEl && prevEl.parentElement) {
      preview.observe(prevEl.parentElement);
      setTimeout(renderPreviewCanvas, 30);
    }
  };
}
