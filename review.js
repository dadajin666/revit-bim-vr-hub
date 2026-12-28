function setupReview(h) {
  const { $, project, esc, state: s } = h;
  let key;

  h.restore = () => {
    const p = project();
    key = "revitsync:reviews:v1:" + JSON.stringify([p === s.sample ? "sample" : "import", p.projectId || p.projectName, (p.levels || []).map(l => l.code), (p.elements || []).slice(0, 30).map(e => e.id)]);
    try {
      const records = JSON.parse(localStorage.getItem(key) || "[]");
      const ids = new Set(records.map(x => x.id));
      p.issues = [...records, ...(p.issues || []).filter(x => !ids.has(x.id))];
    } catch {
      h.flash("無法讀取本機紀錄，請使用 JSON 備份");
    }
    h.renderIssues();
  };

  h.save = x => {
    x.updated = Date.now();
    try {
      localStorage.setItem(key, JSON.stringify((project().issues || []).filter(t => t.updated)));
      h.flash("已儲存在此瀏覽器");
    } catch {
      h.flash("本機儲存失敗，請離開前匯出 JSON");
    }
    h.renderIssues();
    $("alerts").textContent = "待處理 " + (project().issues || []).filter(t => t.status !== "已結案").length;
  };

  h.meta = x =>
    '<span class="pill ' + (x.status === "已結案" ? "done" : x.severity === "high" ? "high" : "") + '">' + esc(x.status || "待處理") + "</span>　" +
    '<span class="hsmall">' + esc([x.id, x.level, x.roomName, x.kind, x.author].filter(Boolean).join(" · ")) + "</span>";

  $("desk").addEventListener("click", e => {
    const b = e.target.closest("[data-jump]");
    if (b) h.jump(+b.dataset.jump);
  });

  h.reviews = (expanded = -1) => {
    const list = project().issues || [];
    $("sheet").innerHTML =
      '<div class="hrow"><h1 class="hfill">審查紀錄</h1><button data-go="changes">業主變更紀錄</button><button data-go="export">匯出 JSON</button><button class="primary" data-go="model">進入模型標註</button></div>' +
      '<p class="hsmall">紀錄保存在本機瀏覽器，切換身分可模擬協作；所有回覆與結案也會自動寫入「變更紀錄」。</p>' +
      '<div class="hlist">' +
      (list.map((x, i) =>
        '<details class="record" ' + (expanded === i ? "open" : "") + ">" +
          "<summary><span>" + esc(x.id) + "</span><strong>" + esc(x.title) + "</strong><span>" + esc(x.level) + "</span><b>" + esc(x.status || "待處理") + "</b></summary>" +
          '<div class="discussion">' + h.meta(x) +
            "<p>" + esc({ high: "高優先", medium: "中優先", low: "一般備註" }[x.severity] || "備註") + "</p>" +
            "<p>" + esc(x.desc) + "</p>" +
            (x.elementId ? "<p>構件 " + esc(x.elementId) + "</p>" : "") +
            (x.replies || []).map(r => '<p class="reply">' + esc(r.author) + "　" + esc(r.text) + "</p>").join("") +
            '<form class="hrow" data-index="' + i + '">' +
              '<button type="button" data-jump="' + i + '">模型定位 ↗</button>' +
              '<input aria-label="回覆 ' + esc(x.id) + '" class="hfill" required maxlength="800" placeholder="輸入回覆">' +
              "<button>回覆</button>" +
              '<button type="button" data-close="' + i + '">' + (x.status === "已結案" ? "重新開啟" : "結案") + "</button>" +
            "</form>" +
          "</div>" +
        "</details>"
      ).join("") || "目前沒有審查紀錄") +
      "</div>";

    if (expanded >= 0) $("sheet").querySelector("details[open] summary")?.focus({ preventScroll: true });

    $("sheet").querySelectorAll("form").forEach(f => {
      f.onsubmit = e => {
        e.preventDefault();
        const x = list[+f.dataset.index];
        const text = f.querySelector("input").value.trim();
        if (!text) return;
        (x.replies ??= []).push({ author: h.role, text, at: Date.now() });
        x.status = "已回覆";
        h.save(x);
        if (typeof h.recordChange === "function") {
          h.recordChange({
            category: "issue",
            action: "issue",
            title: `回覆審查標註：${x.title}`,
            targetId: x.id,
            level: x.level || "ALL",
            diffs: [{ field: "審查回覆", before: "", after: text }],
            note: `由 ${h.role} 回覆`
          });
        }
        h.reviews(+f.dataset.index);
      };
    });

    $("sheet").querySelectorAll("[data-close]").forEach(b => {
      b.onclick = () => {
        const x = list[+b.dataset.close];
        const prevStatus = x.status || "待處理";
        x.status = x.status === "已結案" ? "待處理" : "已結案";
        h.save(x);
        if (typeof h.recordChange === "function") {
          h.recordChange({
            category: "issue",
            action: "issue",
            title: `變更審查狀態：${x.title}`,
            targetId: x.id,
            level: x.level || "ALL",
            diffs: [{ field: "處理狀態", before: prevStatus, after: x.status }],
            note: `由 ${h.role} 更新狀態`
          });
        }
        h.reviews(+b.dataset.close);
      };
    });
  };

  h.restore();
}
