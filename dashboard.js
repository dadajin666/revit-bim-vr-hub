function setupDashboard(h) {
  const { $, esc, t, project, state: s } = h;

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
      modify: t("act_modify"),
      delete: t("act_delete"),
      add: t("act_add"),
      import: t("act_import"),
      issue: t("act_issue"),
      revert: t("act_revert")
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
                '<span class="pill ' + (chg.action === "delete" ? "high" : chg.action === "import" || chg.action === "add" ? "done" : "") + '">' + esc(actionLabels[chg.action] || t("act_modify")) + (chg.reverted ? esc(t("chgRevertedTag")) : "") + "</span>" +
                '<strong>' + esc(chg.title) + "</strong>" +
                '<span class="hsmall">' + esc(chg.id + " · " + chg.actorRole + " (" + chg.actorName + ") · " + chg.level + " · " + chg.timeLabel) + "</span>" +
              "</div>" +
              (diffs ? '<div class="desk-change-diffs">' + diffs + "</div>" : "") +
              (chg.note ? '<p class="hsmall">' + esc(t("chgNotePrefix")) + esc(chg.note) + "</p>" : "") +
              '<div class="desk-change-actions">' +
                (canLocate ? '<button type="button" data-chg-locate="' + esc(chg.id) + '">' + esc(t("chgLocate")) + "</button>" : "") +
                (canRevert ? '<button type="button" data-chg-revert="' + esc(chg.id) + '">' + esc(t("chgUndo")) + "</button>" : "") +
              "</div>" +
            "</article>"
          );
        }).join("")
      : '<p class="hsmall" style="margin-top:20px;">' + esc(t("chgEmpty")) + "</p>";

    sheet.innerHTML =
      '<div class="hrow"><h1 class="hfill">' + esc(t("chgTitle")) + "</h1>" +
        '<button type="button" id="deskAddChange" class="primary">' + esc(t("chgAddBtn")) + "</button>" +
        '<button type="button" id="deskExportCsv">' + esc(t("chgExportCsv")) + "</button>" +
        '<button type="button" id="deskExportJson">' + esc(t("chgExportJson")) + "</button>" +
      "</div>" +
      '<p class="hsmall">' + esc(t("chgSub")) + "</p>" +
      '<div class="metrics">' +
        '<div class="metric"><span class="hsmall">' + esc(t("chgTotal")) + "</span><strong>" + total + "<small>" + esc(t("chgUnitLogs")) + "</small></strong></div>" +
        '<div class="metric"><span class="hsmall">' + esc(t("chgElem")) + "</span><strong>" + elemCount + "<small>" + esc(t("chgUnitItems")) + "</small></strong></div>" +
        '<div class="metric"><span class="hsmall">' + esc(t("chgNotes")) + "</span><strong>" + issueCount + "<small>" + esc(t("chgUnitItems")) + "</small></strong></div>" +
        '<div class="metric"><span class="hsmall">' + esc(t("chgImports")) + "</span><strong>" + importCount + "<small>" + esc(t("chgUnitFiles")) + "</small></strong></div>" +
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
        '<button class="primary" data-go="tour">' + esc(t("dashStartTour")) + "</button>" +
        '<button data-go="model">' + esc(t("dashOpenTri")) + "</button>" +
        '<button data-go="import">' + esc(t("headerImport")) + "</button>" +
        '<button data-go="changes">' + esc(t("nav_changes")) + " (" + logs.length + ")</button>" +
      "</div>";
    const engineLabel = (window.IfcWebEngine && window.IfcWebEngine.active) ? t("dashEngineIfc") : t("dashEngineSpatial");
    const model =
      '<div class="hpanel modelPanel">' +
        '<div class="hrow"><h2 class="hfill">' + esc(t("dashModelTitle")) + '</h2><span class="hsmall">' + esc(engineLabel) + " · " + p.elements.length + " " + esc(t("dashElementsUnit")) + "</span></div>" +
        '<div class="hpreview"><canvas id="preview" aria-label="Full Building 3D Preview"></canvas></div>' +
        controls +
      "</div>";

    if (page === "reviews") return h.reviews();
    if (page === "changes") return renderChangesPage();

    if (page === "settings") {
      const m = p.loadedFileMeta;
      sheet.innerHTML =
        heading("SETTINGS", t("dashSettingsTitle")) +
        '<div class="hlist">' +
          '<div class="hpanel"><h2>' + esc(p.projectName) + "</h2>" +
            "<p>" + esc(t("dashActiveRole")) + " <strong>" + esc(h.role) + "</strong></p>" +
            "<p>" + esc(t("dashSourceVer")) + " " + esc(p.revitVersion || "N/A") + (m ? " · " + esc(t("dashFingerprint")) + " " + esc(m.sha256 || "-") : "") + "</p>" +
            "<p>" + t("dashDropHint") + "</p>" +
            '<div class="hrow"><button id="switchRole">' + esc(t("dashSwitchRole")) + '</button><button data-go="import">' + esc(t("dashImportNew")) + "</button></div>" +
          "</div>" +
          '<div class="hpanel"><h2>' + esc(t("dashPersistTitle")) + "</h2>" +
            "<p>" + esc(t("dashPersistDesc")) + "</p>" +
            '<div class="hrow"><button data-go="export">' + esc(t("dashExportJsonFull")) + '</button><button id="settingsExportCsv">' + esc(t("dashExportRevCsv")) + '</button><button id="settingsReset">' + esc(t("dashResetSample")) + "</button></div>" +
          "</div>" +
        "</div>";
      $("switchRole").onclick = () => $("identity").click();
      $("settingsExportCsv").onclick = () => $("btnExportChangesCsv").click();
      $("settingsReset").onclick = () => $("btnResetProjectData").click();
      return;
    }

    if (page === "projects") {
      sheet.innerHTML =
        heading("PROJECTS", t("dashPortfolioTitle")) +
        '<div class="hgrid">' +
          model +
          '<div class="hpanel"><h2>' + esc(p.projectName) + "</h2>" +
            "<p>" + p.levels.length + " " + esc(t("dashLevelsWord")) + " · " + (p.rooms || []).length + " " + esc(t("dashSpacesWord")) + " · " + p.elements.length + " " + esc(t("dashElementsUnit")) + "</p>" +
            '<p class="hsmall">' + esc(t("dashStandardLabel")) + " " + esc(p.revitVersion || "-") + "</p>" +
            '<div class="hrow" style="margin-top:16px;"><button class="primary" data-go="home">' + esc(t("dashOpenOverview")) + '</button><button data-go="import">' + esc(t("headerImport")) + "</button></div>" +
          "</div>" +
        "</div>";
    } else {
      const demo = p === s.sample;
      const area = (p.rooms || []).reduce((a, r) => a + parseFloat(r.area), 0);
      const metrics = [
        [t("dashMetricLevels"), p.levels.length, t("dashMetricStoreys")],
        [t("dashMetricElements"), p.elements.length, t("dashMetricItems")],
        [t("dashMetricLogs"), logs.length, t("dashMetricRecords")],
        [t("dashMetricArea"), Number.isFinite(area) && (p.rooms || []).length ? area.toFixed(0) : "—", "m²"]
      ];
      const tile = x => '<button class="issueLink" data-jump="' + list.indexOf(x) + '">' + h.meta(x) + "<b>" + esc(x.title) + " ↗</b></button>";
      const recentChangesHtml = logs.slice(0, 3).map(c =>
        "<p><strong>" + esc(c.id) + "</strong> " + esc(c.title) + " · " + esc(c.actorRole) + " · " + esc(c.timeLabel) + "</p>"
      ).join("");

      sheet.innerHTML =
        heading("PROJECT OVERVIEW", p.projectName.replace(/\.(rvt|ifc|json)$/i, "")) +
        '<div class="hgrid">' +
          model +
          '<section class="hpanel"><div class="hrow"><h2 class="hfill">' + esc(t("dashOpenReviews")) + open.length + '</h2><button data-go="reviews">' + esc(t("dashViewAll")) + "</button></div>" +
          (open.slice(0, 3).map(tile).join("") || "<p>" + esc(t("dashNoIssues")) + "</p>") +
          "</section>" +
        "</div>" +
        '<div class="metrics">' + metrics.map(([k, v, u]) => '<div class="metric"><span class="hsmall">' + esc(k) + "</span><strong>" + v + "<small>" + esc(u) + "</small></strong></div>").join("") + "</div>" +
        '<div class="hgrid lower">' +
          '<section class="hpanel"><h2>' + esc(t("dashPhaseTitle")) + "</h2>" +
            (demo
              ? "<p>" + esc(t("dashDemoPhase")) + '</p><progress value="65" max="100"></progress><div class="milestones"><span>' + esc(t("dashMs1")) + "</span><b>" + esc(t("dashMs2")) + "</b><span>" + esc(t("dashMs3")) + "</span></div>"
              : "<p>" + esc(t("dashActiveFile")) + " <strong>" + esc(p.projectName) + '</strong></p><p class="hsmall">' + esc(t("dashStandard")) + " " + esc(p.revitVersion || "-") + " · " + p.elements.length + " " + esc(t("dashElementsUnit")) + "</p>") +
          "</section>" +
          '<section class="hpanel"><div class="hrow"><h2 class="hfill">' + esc(t("dashRecentChanges")) + '</h2><button data-go="changes">' + esc(t("dashFullLog")) + "</button></div>" +
            (recentChangesHtml || '<p class="hsmall">' + esc(t("dashNoRecentChanges")) + "</p>") +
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
