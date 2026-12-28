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
      h.flash("Unable to restore local annotations; please back up via JSON.");
    }
    h.renderIssues();
  };

  h.save = x => {
    x.updated = Date.now();
    try {
      localStorage.setItem(key, JSON.stringify((project().issues || []).filter(t => t.updated)));
      h.flash("Saved to local browser storage");
    } catch {
      h.flash("Local storage quota reached; export JSON to preserve records.");
    }
    h.renderIssues();
    $("alerts").textContent = "Open Issues · " + (project().issues || []).filter(t => t.status !== "Resolved").length;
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
      '<div class="hrow"><h1 class="hfill">Design Reviews</h1><button data-go="changes">Revision Log</button><button data-go="export">Export JSON</button><button class="primary" data-go="model">Annotate in Model</button></div>' +
      '<p class="hsmall">Reviews persist locally. Replies and status updates are automatically recorded in the Client Revision Log.</p>' +
      '<div class="hlist">' +
      (list.map((x, i) =>
        '<details class="record" ' + (expanded === i ? "open" : "") + ">" +
          "<summary><span>" + esc(x.id) + "</span><strong>" + esc(x.title) + "</strong><span>" + esc(x.level) + "</span><b>" + esc(x.status || "Open") + "</b></summary>" +
          '<div class="discussion">' + h.meta(x) +
            "<p>" + esc({ high: "High Priority", medium: "Medium Priority", low: "General Note" }[x.severity] || "Note") + "</p>" +
            "<p>" + esc(x.desc) + "</p>" +
            (x.elementId ? "<p>Element " + esc(x.elementId) + "</p>" : "") +
            (x.replies || []).map(r => '<p class="reply">' + esc(r.author) + " · " + esc(r.text) + "</p>").join("") +
            '<form class="hrow" data-index="' + i + '">' +
              '<button type="button" data-jump="' + i + '">Locate in Model ↗</button>' +
              '<input aria-label="Reply to ' + esc(x.id) + '" class="hfill" required maxlength="800" placeholder="Add review reply">' +
              "<button>Reply</button>" +
              '<button type="button" data-close="' + i + '">' + (x.status === "Resolved" ? "Reopen" : "Resolve") + "</button>" +
            "</form>" +
          "</div>" +
        "</details>"
      ).join("") || "No review annotations recorded.") +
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
