function setupReview(h) {
  const { $, project, esc, t, state: s } = h;
  let key;

  h.restore = () => {
    const p = project();
    key = "revitsync:reviews:v1:" + JSON.stringify([p === s.sample ? "sample" : "import", p.projectId || p.projectName, (p.levels || []).map(l => l.code), (p.elements || []).slice(0, 30).map(e => e.id)]);
    try {
      const records = JSON.parse(localStorage.getItem(key) || "[]");
      const ids = new Set(records.map(x => x.id));
      p.issues = [...records, ...(p.issues || []).filter(x => !ids.has(x.id))];
    } catch {
      h.flash("Unable to restore local annotations; please back up via JSON.");
    }
    h.renderIssues();
  };

  h.save = x => {
    x.updated = Date.now();
    try {
      localStorage.setItem(key, JSON.stringify((project().issues || []).filter(item => item.updated)));
      h.flash("Saved to local browser storage");
    } catch {
      h.flash("Local storage quota reached; export JSON to preserve records.");
    }
    h.renderIssues();
    $("alerts").textContent = t("openIssuesPrefix") + (project().issues || []).filter(item => item.status !== "Resolved").length;
  };

  h.meta = x =>
    '<span class="pill ' + (x.status === "Resolved" ? "done" : x.severity === "high" ? "high" : "") + '">' + esc(x.status || "Open") + "</span> · " +
    '<span class="hsmall">' + esc([x.id, x.level, x.roomName, x.kind, x.author].filter(Boolean).join(" · ")) + "</span>";

  $("desk").addEventListener("click", e => {
    const b = e.target.closest("[data-jump]");
    if (b) h.jump(+b.dataset.jump);
  });

  h.reviews = (expanded = -1) => {
    const list = project().issues || [];
    $("sheet").innerHTML =
      '<div class="hrow"><h1 class="hfill">' + esc(t("revTitle")) + '</h1><button data-go="changes">' + esc(t("nav_changes")) + '</button><button data-go="export">' + esc(t("chgExportJson")) + '</button><button class="primary" data-go="model">' + esc(t("revAnnotate")) + "</button></div>" +
      '<p class="hsmall">' + esc(t("revSub")) + "</p>" +
      '<div class="hlist">' +
      (list.map((x, i) =>
        '<details class="record" ' + (expanded === i ? "open" : "") + ">" +
          "<summary><span>" + esc(x.id) + "</span><strong>" + esc(x.title) + "</strong><span>" + esc(x.level) + "</span><b>" + esc(x.status || "Open") + "</b></summary>" +
          '<div class="discussion">' + h.meta(x) +
            "<p>" + esc({ high: t("sev_high"), medium: t("sev_medium"), low: t("sev_low") }[x.severity] || t("sev_low")) + "</p>" +
            "<p>" + esc(x.desc) + "</p>" +
            (x.elementId ? "<p>Element " + esc(x.elementId) + "</p>" : "") +
            (x.replies || []).map(r => '<p class="reply">' + esc(r.author) + " · " + esc(r.text) + "</p>").join("") +
            '<form class="hrow" data-index="' + i + '">' +
              '<button type="button" data-jump="' + i + '">' + esc(t("chgLocate")) + "</button>" +
              '<input aria-label="Reply to ' + esc(x.id) + '" class="hfill" required maxlength="800" placeholder="' + esc(t("revReplyPlaceholder")) + '">' +
              "<button>" + esc(t("revReplyBtn")) + "</button>" +
              '<button type="button" data-close="' + i + '">' + esc(x.status === "Resolved" ? t("revReopen") : t("revResolve")) + "</button>" +
            "</form>" +
          "</div>" +
        "</details>"
      ).join("") || esc(t("revEmpty"))) +
      "</div>";

    if (expanded >= 0) $("sheet").querySelector("details[open] summary")?.focus({ preventScroll: true });

    $("sheet").querySelectorAll("form").forEach(f => {
      f.onsubmit = e => {
        e.preventDefault();
        const x = list[+f.dataset.index];
        const text = f.querySelector("input").value.trim();
        if (!text) return;
        (x.replies ??= []).push({ author: h.role, text, at: Date.now() });
        x.status = "Replied";
        h.save(x);
        if (typeof h.recordChange === "function") {
          h.recordChange({
            category: "issue",
            action: "issue",
            title: `Review Reply: ${x.title}`,
            targetId: x.id,
            level: x.level || "ALL",
            diffs: [{ field: "Reply", before: "", after: text }],
            note: `Replied by ${h.role}`
          });
        }
        h.reviews(+f.dataset.index);
      };
    });

    $("sheet").querySelectorAll("[data-close]").forEach(b => {
      b.onclick = () => {
        const x = list[+b.dataset.close];
        const prevStatus = x.status || "Open";
        x.status = x.status === "Resolved" ? "Open" : "Resolved";
        h.save(x);
        if (typeof h.recordChange === "function") {
          h.recordChange({
            category: "issue",
            action: "issue",
            title: `Review Status Updated: ${x.title}`,
            targetId: x.id,
            level: x.level || "ALL",
            diffs: [{ field: "Status", before: prevStatus, after: x.status }],
            note: `Updated by ${h.role}`
          });
        }
        h.reviews(+b.dataset.close);
      };
    });
  };

  h.restore();
}
