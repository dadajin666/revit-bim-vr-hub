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
      modify: "構件修改",
      delete: "構件移除",
      add: "新增構件",
      import: "檔案匯入",
      issue: "業主需求",
      revert: "已還原"
    };

    const cardsHtml = logs.length
      ? logs.map(chg => {
          const diffs = (chg.diffs || []).map(d =>
            '<div class="diff-line"><span class="diff-field">' + esc(d.field) + "：</span>" +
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
                '<span class="pill ' + (chg.action === "delete" ? "high" : chg.action === "import" || chg.action === "add" ? "done" : "") + '">' + esc(actionLabels[chg.action] || "變更") + (chg.reverted ? "（已還原）" : "") + "</span>" +
                '<strong>' + esc(chg.title) + "</strong>" +
                '<span class="hsmall">' + esc(chg.id + " · " + chg.actorRole + "（" + chg.actorName + "） · " + chg.level + " · " + chg.timeLabel) + "</span>" +
              "</div>" +
              (diffs ? '<div class="desk-change-diffs">' + diffs + "</div>" : "") +
              (chg.note ? '<p class="hsmall">備註：' + esc(chg.note) + "</p>" : "") +
              '<div class="desk-change-actions">' +
                (canLocate ? '<button type="button" data-chg-locate="' + esc(chg.id) + '">模型定位 ↗</button>' : "") +
                (canRevert ? '<button type="button" data-chg-revert="' + esc(chg.id) + '">↩ 還原此變更</button>' : "") +
              "</div>" +
            "</article>"
          );
        }).join("")
      : '<p class="hsmall" style="margin-top:20px;">目前尚未記錄任何業主變更。請進入「BIM 模型」點選構件進行修改，或點擊上方「＋ 記一筆需求」。</p>';

    sheet.innerHTML =
      '<div class="hrow"><h1 class="hfill">業主變更紀錄</h1>' +
        '<button type="button" id="deskAddChange" class="primary">＋ 記一筆需求</button>' +
        '<button type="button" id="deskExportCsv">匯出 CSV (Excel)</button>' +
        '<button type="button" id="deskExportJson">匯出 JSON</button>' +
      "</div>" +
      '<p class="hsmall">自動追蹤所有構件材質、尺寸、位置修改、移除還原、審查回覆與 Revit / IFC 模型版本匯入。</p>' +
      '<div class="metrics">' +
        '<div class="metric"><span class="hsmall">總變更筆數</span><strong>' + total + "<small>筆</small></strong></div>" +
        '<div class="metric"><span class="hsmall">構件修改 / 增刪</span><strong>' + elemCount + "<small>筆</small></strong></div>" +
        '<div class="metric"><span class="hsmall">審查標註 / 需求</span><strong>' + issueCount + "<small>筆</small></strong></div>" +
        '<div class="metric"><span class="hsmall">模型匯入紀錄</span><strong>' + importCount + "<small>次</small></strong></div>" +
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
    const open = list.filter(x => x.status !== "已結案");
    const logs = s.changeLogs || [];
    const heading = (label, title) => "<h1>" + esc(title.replaceAll("_", " ・ ")) + "</h1>";
    const controls =
      '<div class="hrow">' +
        '<button class="primary" data-go="tour">開始參觀 →</button>' +
        '<button data-go="model">查看三視圖模型</button>' +
        '<button data-go="import">匯入 Revit / IFC</button>' +
        '<button data-go="changes">變更紀錄 (' + logs.length + ")</button>" +
      "</div>";
    const engineLabel = (window.IfcWebEngine && window.IfcWebEngine.active) ? "WebGL 1:1 真實 IFC" : "全棟模型";
    const model =
      '<div class="hpanel modelPanel">' +
        '<div class="hrow"><h2 class="hfill">建築模型</h2><span class="hsmall">' + engineLabel + " · " + p.elements.length + " 個構件</span></div>" +
        '<div class="hpreview"><canvas id="preview" aria-label="全棟建築模型預覽"></canvas></div>' +
        controls +
      "</div>";

    if (page === "reviews") return h.reviews();
    if (page === "changes") return renderChangesPage();

    if (page === "settings") {
      const m = p.loadedFileMeta;
      sheet.innerHTML =
        heading("SETTINGS", "專案設定") +
        '<div class="hlist">' +
          '<div class="hpanel"><h2>' + esc(p.projectName) + "</h2>" +
            "<p>目前身分　" + esc(h.role) + "（展示）</p>" +
            "<p>模型版本　" + esc(p.revitVersion || "未提供") + (m ? " · 指紋 " + esc(m.sha256 || "-") : "") + "</p>" +
            "<p>支援拖放或匯入 <code>.ifc</code>（Three.js + web-ifc 1:1 真實幾何）、<code>.rvt/.rfa/.rte</code> 與 <code>.json</code> 模型，所有變更皆會自動記錄前後差異。</p>" +
            '<div class="hrow"><button id="switchRole">切換展示身分</button><button data-go="import">匯入新模型檔案</button></div>' +
          "</div>" +
          '<div class="hpanel"><h2>資料保存與備份</h2>' +
            "<p>審查紀錄與業主變更歷史皆自動保存在本機瀏覽器。建議定期匯出 CSV（Excel）或完整 JSON 報告進行團隊交接。</p>" +
            '<div class="hrow"><button data-go="export">匯出完整審查 JSON</button><button id="settingsExportCsv">匯出業主變更 CSV</button><button id="settingsReset">重置為示範模型</button></div>' +
          "</div>" +
        "</div>";
      $("switchRole").onclick = () => $("identity").click();
      $("settingsExportCsv").onclick = () => $("btnExportChangesCsv").click();
      $("settingsReset").onclick = () => $("btnResetProjectData").click();
      return;
    }

    if (page === "projects") {
      sheet.innerHTML =
        heading("PROJECTS", "我的專案") +
        '<div class="hgrid">' +
          model +
          '<div class="hpanel"><h2>' + esc(p.projectName) + "</h2>" +
            "<p>" + p.levels.length + " 層 · " + (p.rooms || []).length + " 個空間 · " + p.elements.length + " 個構件</p>" +
            '<p class="hsmall">Revit / OpenBIM 資訊：' + esc(p.revitVersion || "-") + "</p>" +
            '<div class="hrow" style="margin-top:16px;"><button class="primary" data-go="home">開啟專案總覽 →</button><button data-go="import">匯入新 Revit / IFC 檔</button></div>' +
          "</div>" +
        "</div>";
    } else {
      const demo = p === s.sample;
      const area = (p.rooms || []).reduce((a, r) => a + parseFloat(r.area), 0);
      const metrics = [
        ["樓層", p.levels.length, "層"],
        ["建築構件", p.elements.length, "件"],
        ["業主變更紀錄", logs.length, "筆"],
        ["空間面積參考", Number.isFinite(area) && (p.rooms || []).length ? area.toFixed(0) : "—", "m²"]
      ];
      const tile = x => '<button class="issueLink" data-jump="' + list.indexOf(x) + '">' + h.meta(x) + "<b>" + esc(x.title) + " ↗</b></button>";
      const recentChangesHtml = logs.slice(0, 3).map(c =>
        "<p><strong>" + esc(c.id) + "</strong> " + esc(c.title) + " · " + esc(c.actorRole) + " · " + esc(c.timeLabel) + "</p>"
      ).join("");

      sheet.innerHTML =
        heading("PROJECT OVERVIEW", p.projectName.replace(/\.(rvt|ifc|json)$/i, "")) +
        '<div class="hgrid">' +
          model +
          '<section class="hpanel"><div class="hrow"><h2 class="hfill">待處理事項　' + open.length + '</h2><button data-go="reviews">查看全部</button></div>' +
          (open.slice(0, 3).map(tile).join("") || "<p>目前沒有待處理事項。</p>") +
          "</section>" +
        "</div>" +
        '<div class="metrics">' + metrics.map(([k, v, u]) => '<div class="metric"><span class="hsmall">' + k + "</span><strong>" + v + "<small>" + u + "</small></strong></div>").join("") + "</div>" +
        '<div class="hgrid lower">' +
          '<section class="hpanel"><h2>設計里程碑與匯入狀態</h2>' +
            (demo
              ? '<p>細部設計 · 65%（示範資料）</p><progress value="65" max="100"></progress><div class="milestones"><span>基本設計</span><b>細部設計</b><span>施工圖</span></div>'
              : "<p>已載入模型：<strong>" + esc(p.projectName) + "</strong></p><p class=\"hsmall\">版本：" + esc(p.revitVersion || "-") + " · 構件數：" + p.elements.length + "</p>") +
          "</section>" +
          '<section class="hpanel"><div class="hrow"><h2 class="hfill">最近業主變更動態</h2><button data-go="changes">完整紀錄</button></div>' +
            (recentChangesHtml || '<p class="hsmall">尚無本機變更紀錄，進入模型修改或匯入新檔後會自動顯示於此。</p>') +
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
