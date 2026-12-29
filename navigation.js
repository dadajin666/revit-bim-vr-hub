window.startHub = function (api) {
  const { state: s, requestRender, activateRightTab } = api;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));
  const i18n = window.I18N || { getLang: () => "en", setLang: () => {}, toggleLang: () => {}, t: k => k, applyDom: () => {}, onChange: () => {} };
  const t = k => i18n.t(k);

  const roleKeys = ["Owner", "Architect", "Contractor", "BIM Engineer"];
  const roleRenderMap = [
    { idx: 0, landing: "home", img: "assets/render-lobby.jpg" },
    { idx: 1, landing: "home", img: "assets/render-exterior.jpg" },
    { idx: 2, landing: "reviews", img: "assets/render-construction.jpg" },
    { idx: 3, landing: "model", img: "assets/render-terrace.jpg" }
  ];

  const renderShowcaseMeta = [
    { idx: 0, img: "assets/render-exterior.jpg", targetRole: 1, targetPage: "model" },
    { idx: 1, img: "assets/render-lobby.jpg", targetRole: 0, targetPage: "tour" },
    { idx: 2, img: "assets/render-construction.jpg", targetRole: 2, targetPage: "model", start4d: true },
    { idx: 3, img: "assets/render-terrace.jpg", targetRole: 0, targetPage: "model" }
  ];

  function getRoleCards() {
    return roleRenderMap.map(item => ({
      idx: item.idx,
      key: roleKeys[item.idx],
      title: t(`role_${item.idx}_name`),
      sub: t(`role_${item.idx}_sub`),
      landing: item.landing,
      entryHint: t(`role_${item.idx}_hint`),
      tags: t(`role_${item.idx}_tags`),
      desc: t(`role_${item.idx}_desc`),
      img: item.img
    }));
  }

  function getRenderGallery() {
    return renderShowcaseMeta.map(item => ({
      ...item,
      title: t(`r${item.idx}_title`),
      cat: t(`r${item.idx}_cat`),
      spec: t(`r${item.idx}_spec`),
      desc: t(`r${item.idx}_desc`)
    }));
  }

  function getRoleDisplayName(idx) {
    return t(`role_${idx}_name`);
  }

  const navKeys = ["home", "model", "tour", "changes", "reviews", "projects", "settings"];
  const icons = [
    "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    "M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5M12 12v10",
    "M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13z M9 9a3 3 0 1 1 6 0a3 3 0 1 1-6 0",
    "M12 8v4l3 2 M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
    "M3 4h18v13H9l-6 4z M7 9h10M7 13h7",
    "M3 6h7l2 2h9v12H3Z",
    "M2 6h20M2 12h20M2 18h20M6 3v6m11 0v6M9 15v6"
  ];
  const hub = $("hub"), entry = $("entry"), desk = $("desk"), shell = document.querySelector(".app-shell");
  const project = () => s.project;
  let role = 0, page = "", timer;
  const navHistory = [];
  let heroStage = null;
  let entryObserver = null;
  let savedHeroState = { mode: "vr", playing: true, progress: 0.08 };
  let activeCarouselIdx = 0;
  let entryDropdownOpen = false;
  let hubDropdownOpen = false;
  let activeLightboxIdx = -1;
  let escListener = null;

  function flash(msg) {
    $("flash").textContent = msg;
    $("flash").hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { $("flash").hidden = true; }, 3500);
  }

  function syncRoleToActor() {
    const curKey = roleKeys[role] || "Owner";
    const curLabel = getRoleDisplayName(role);
    s.actor.role = curKey;
    const sel = $("actorRoleSelect");
    if (sel) sel.value = curKey;
    const inp = $("actorNameInput");
    if (inp && (!inp.value || inp.value.endsWith("Lead") || inp.value.endsWith("代表"))) {
      inp.value = i18n.getLang() === "zh" ? `${curLabel}代表` : `${curKey} Lead`;
      s.actor.name = inp.value;
    }
  }

  function stopHeroStage() {
    if (heroStage) {
      savedHeroState = {
        mode: heroStage.mode,
        playing: heroStage.playing,
        progress: heroStage.progress
      };
      heroStage.destroy();
      heroStage = null;
    }
    if (entryObserver) {
      entryObserver.disconnect();
      entryObserver = null;
    }
    if (escListener) {
      document.removeEventListener("keydown", escListener);
      escListener = null;
    }
  }

  // 統一工作區頂部置中下拉選單（與入口頁完全同一套設計系統）
  function setHubDropdownOpen(open) {
    hubDropdownOpen = open;
    const bd = $("hubCenterDropdownBackdrop");
    const btn = $("hubCenterMenuBtn");
    if (bd) bd.hidden = !open;
    if (btn) {
      btn.classList.toggle("is-open", open);
      btn.setAttribute("aria-expanded", String(open));
    }
    if (open) renderHubDropdown();
  }

  function renderHubDropdown() {
    const panel = $("hubCenterDropdown");
    if (!panel) return;
    const lang = i18n.getLang();
    const roleCards = getRoleCards();
    const logsCount = (s.changeLogs || []).length;
    const openIssuesCount = (project().issues || []).filter(x => x.status !== "Resolved").length;

    const navMeta = {
      home: { badge: "" },
      model: { badge: "3D · 2D · VR" },
      tour: { badge: "VR" },
      changes: { badge: String(logsCount) },
      reviews: { badge: String(openIssuesCount) },
      projects: { badge: "" },
      settings: { badge: "" }
    };

    panel.innerHTML = `
      <div class="p-dd-head">
        <div class="p-dd-lang-wrap">
          <div>
            <div class="p-dd-lang-title">${esc(t("langLabel"))}</div>
            <div class="p-dd-lang-sub">${esc(t("langDesc"))}</div>
          </div>
          <div class="p-lang-seg" role="group" aria-label="${esc(t("langLabel"))}">
            <button type="button" class="p-lang-opt${lang === "en" ? " active" : ""}" data-hub-dd-lang="en">English</button>
            <button type="button" class="p-lang-opt${lang === "zh" ? " active" : ""}" data-hub-dd-lang="zh">繁體中文</button>
          </div>
        </div>
        <button type="button" class="p-dd-close" id="pCloseHubDropdown" aria-label="${esc(t("ddClose"))}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>

      <div class="p-dd-grid">
        <div class="p-dd-col">
          <h3>${esc(t("hubDdColNav"))}</h3>
          <div class="p-dd-list">
            ${navKeys.map((k, i) => `
              <button type="button" class="p-dd-item${page === k ? " is-current" : ""}" data-hub-go="${k}">
                <div class="p-dd-nav-row">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="${icons[i]}"/></svg>
                  <strong>${esc(t(`nav_${k}`))}</strong>
                </div>
                ${navMeta[k]?.badge ? `<span class="p-dd-badge">${esc(navMeta[k].badge)}</span>` : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>'}
              </button>
            `).join("")}
          </div>
        </div>

        <div class="p-dd-col">
          <h3>${esc(t("hubDdColRole"))}</h3>
          <div class="p-dd-list">
            ${roleCards.map(rc => `
              <button type="button" class="p-dd-item${role === rc.idx ? " is-current" : ""}" data-hub-role="${rc.idx}">
                <div>
                  <strong>${esc(rc.title)}</strong>
                  <span>${esc(rc.entryHint)}</span>
                </div>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
              </button>
            `).join("")}
          </div>
        </div>

        <div class="p-dd-col">
          <h3>${esc(t("hubDdColQuick"))}</h3>
          <div class="p-dd-list">
            <button type="button" class="p-dd-item" id="hubDdBackEntry">
              <div><strong>${esc(t("hubBackEntry"))}</strong><span>${esc(t("hubBackEntryDesc"))}</span></div>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 12h18M9 6l-6 6 6 6"/></svg>
            </button>
            <button type="button" class="p-dd-item" id="hubDdImport">
              <div><strong>${esc(t("ddImportCenter"))}</strong><span>${esc(t("ddImportCenterDesc"))}</span></div>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 20h16"/></svg>
            </button>
            <button type="button" class="p-dd-item" id="hubDdLaunch4d">
              <div><strong>${esc(t("ddLaunch4d"))}</strong><span>${esc(t("ddLaunch4dDesc"))}</span></div>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 19,12 7,19"/></svg>
            </button>
            <button type="button" class="p-dd-item" id="hubDdExport">
              <div><strong>${esc(t("nav_export"))}</strong><span>JSON / CSV BIM Handover</span></div>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 2v14m-6-6 6 6 6-6M3 16v5h18v-5"/></svg>
            </button>
          </div>
        </div>
      </div>
    `;

    $("pCloseHubDropdown").onclick = () => setHubDropdownOpen(false);
    panel.querySelectorAll("[data-hub-dd-lang]").forEach(btn => {
      btn.onclick = () => i18n.setLang(btn.dataset.hubDdLang);
    });
    panel.querySelectorAll("[data-hub-go]").forEach(btn => {
      btn.onclick = () => {
        setHubDropdownOpen(false);
        go(btn.dataset.hubGo);
      };
    });
    panel.querySelectorAll("[data-hub-role]").forEach(btn => {
      btn.onclick = () => {
        setHubDropdownOpen(false);
        enterAsRole(Number(btn.dataset.hubRole));
      };
    });
    $("hubDdBackEntry").onclick = () => {
      setHubDropdownOpen(false);
      if (s.ws) { s.ws.close(); s.ws = null; }
      login(false);
    };
    $("hubDdImport").onclick = () => {
      setHubDropdownOpen(false);
      api.openImportModal();
    };
    $("hubDdLaunch4d").onclick = () => {
      setHubDropdownOpen(false);
      go("model");
      setTimeout(() => { if (typeof api.startWorkspace4D === "function") api.startWorkspace4D(); }, 90);
    };
    $("hubDdExport").onclick = () => {
      setHubDropdownOpen(false);
      $("btnExportReport").click();
    };
  }

  function renderRail() {
    // 保留相容性 DOM 結構（視覺上已由頂部置中下拉選單統一取代）
    const railEl = $("rail");
    if (!railEl) return;
    railEl.innerHTML = navKeys.map(k => `<button data-go="${k}">${esc(t(`nav_${k}`))}</button>`).join("");
  }

  function enterAsRole(roleIndex, targetPageOverride, start4d = false) {
    entryDropdownOpen = false;
    hubDropdownOpen = false;
    activeLightboxIdx = -1;
    const fromEntry = !entry.hidden;
    stopHeroStage();
    role = roleIndex;
    const rc = getRoleCards()[role] || getRoleCards()[0];
    entry.scrollTop = 0;
    window.scrollTo(0, 0);
    entry.hidden = true;
    hub.hidden = false;
    hub.classList.toggle("reader", role === 0 || role === 2);
    syncRoleToActor();
    activateRightTab("properties");
    h.simple = role === 0;
    h.room = null;
    h.stop = -1;
    if (fromEntry) {
      navHistory.length = 0;
      navHistory.push("entry");
    }
    go(targetPageOverride || rc.landing, { skipPush: fromEntry });
    if (start4d) {
      setTimeout(() => { if (typeof api.startWorkspace4D === "function") api.startWorkspace4D(); }, 100);
    }
  }

  function login(preserveScroll = false) {
    const prevScrollTop = preserveScroll ? entry.scrollTop : 0;
    setHubDropdownOpen(false);
    stopHeroStage();
    hub.hidden = true;
    entry.hidden = false;
    page = "";

    const p = project();
    const displayTitle = p.projectName.replace(/\.(rvt|ifc|json)$/i, "").replaceAll("_", " ");
    const stageList = window.CONSTRUCTION_STAGES || [];
    const roleCards = getRoleCards();
    const renderCards = getRenderGallery();
    const lang = i18n.getLang();

    entry.innerHTML = `
      <nav class="p-scroll-dots" id="pScrollDots" aria-label="Section Navigator">
        <button type="button" class="p-scroll-dot active" data-scroll-target="pHeroSection" title="VR Stage" aria-label="VR Stage"></button>
        <button type="button" class="p-scroll-dot" data-scroll-target="pRolesSection" title="${esc(t("ddColRoles"))}" aria-label="${esc(t("ddColRoles"))}"></button>
        <button type="button" class="p-scroll-dot" data-scroll-target="pRendersSection" title="${esc(t("ddRenderGallery"))}" aria-label="${esc(t("ddRenderGallery"))}"></button>
        <button type="button" class="p-scroll-dot" data-scroll-target="pImportSection" title="${esc(t("ddColVisuals"))}" aria-label="${esc(t("ddColVisuals"))}"></button>
      </nav>

      <section class="p-hero" id="pHeroSection" aria-label="4D Architectural Construction Stage">
        <canvas id="heroStageCanvas" aria-label="Interactive 3D Building Construction Sequence"></canvas>

        <header class="p-nav">
          <div class="p-nav-left">
            <div class="p-wordmark">REVITSYNC HUB</div>
          </div>

          <div class="p-nav-center">
            <button type="button" class="p-menu-trigger${entryDropdownOpen ? " is-open" : ""}" id="pCenterMenuBtn" aria-expanded="${entryDropdownOpen}" aria-controls="pCenterDropdown">
              <svg class="p-menu-bars" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                <line x1="4" y1="8" x2="20" y2="8"/><line x1="4" y1="16" x2="20" y2="16"/>
              </svg>
              <span>${esc(t("menuBtn"))}</span>
              <svg class="p-menu-chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="m6 9 6 6 6-6"/>
              </svg>
            </button>
          </div>

          <div class="p-nav-right">
            <div class="p-nav-lang" role="group" aria-label="Language Selector">
              <button type="button" class="p-lang-chip${lang === "en" ? " active" : ""}" data-set-lang="en">EN</button>
              <button type="button" class="p-lang-chip${lang === "zh" ? " active" : ""}" data-set-lang="zh">繁中</button>
            </div>
            <button type="button" class="p-nav-btn" id="pHeroImport" title="${esc(t("importModel"))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 20h16"/>
              </svg>
              <span class="p-nav-btn-label">${esc(t("importModel"))}</span>
            </button>
            <button type="button" class="p-nav-btn" id="pJumpRolesTop" title="${esc(t("selectRoleTop"))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                <circle cx="12" cy="8" r="4"/><path d="M4 20c1.5-4 5-6 8-6s6.5 2 8 6"/>
              </svg>
            </button>
          </div>
        </header>

        <div class="p-hero-footer">
          <div class="p-hero-main">
            <div class="p-hero-copy">
              <h1>${esc(displayTitle)}</h1>
              <p class="p-hero-sub" id="pHeroStageDesc">${esc(t("heroVrStatus"))}</p>
              <div class="p-hero-actions">
                <button type="button" class="p-btn-solid" id="pScrollToRoles">${esc(t("heroCtaPrimary"))}</button>
                <button type="button" class="p-btn-glass" id="pQuickModel">${esc(t("heroCtaSecondary"))}</button>
              </div>
            </div>
          </div>

          <div class="p-stage-controls">
            <div class="p-anim-tabs" role="group" aria-label="Architectural Animation Modes">
              <button type="button" class="p-anim-pill" data-anim="vr" aria-pressed="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2" y="7" width="20" height="11" rx="3"/><path d="M9 18l2-3h2l2 3"/><circle cx="8" cy="12.5" r="1.5"/><circle cx="16" cy="12.5" r="1.5"/></svg>
                <span>${esc(t("animVr"))}</span>
              </button>
              <button type="button" class="p-anim-pill" data-anim="build" aria-pressed="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 21h18M6 21V9l6-4 6 4v12M10 21v-5h4v5"/></svg>
                <span>${esc(t("animBuild"))}</span>
              </button>
              <button type="button" class="p-anim-pill" data-anim="explode" aria-pressed="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 18l9 5 9-5"/></svg>
                <span>${esc(t("animExplode"))}</span>
              </button>
              <button type="button" class="p-anim-pill" data-anim="orbit" aria-pressed="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3m-3.6-6.4-2.1 2.1m-8.6 8.6-2.1 2.1m0-12.8 2.1 2.1m8.6 8.6 2.1 2.1"/></svg>
                <span>${esc(t("animOrbit"))}</span>
              </button>
            </div>

            <div class="p-stage-phases" id="pPhaseStrip" aria-label="Construction Sequence Phases" hidden>
              ${stageList.map((st, idx) => `<button type="button" class="p-phase-step${idx === 0 ? " active" : ""}" data-phase="${idx}">${esc(t(`stage_${st.key}_label`))}</button>`).join("")}
            </div>

            <div class="p-playback-wrap">
              <span class="p-pct-label" id="pBuildPct">${esc(t("pctVr"))}</span>
              <button type="button" class="p-circle-btn" id="pPlayPauseBtn" aria-label="${esc(t("playPauseTitle"))}" title="${esc(t("playPauseTitle"))}">
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
              </button>
            </div>
          </div>
        </div>

        <button type="button" class="p-scroll-cue" id="pScrollCue" aria-label="${esc(t("scrollCueAria"))}">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>
        </button>
      </section>

      <section class="p-roles-band" id="pRolesSection" aria-label="Stakeholder Access">
        <div class="p-roles-head-band">
          <div class="p-roles-inner p-roles-head p-pop">
            <h2>${esc(t("rolesTitle"))}</h2>
            <p>${esc(t("rolesSub"))}</p>
          </div>
        </div>
        <div class="p-roles-grid-band">
          <div class="p-roles-inner">
            <div class="p-carousel-stage" id="pRoleCarousel" aria-roledescription="carousel" aria-label="Stakeholder 3D Spatial Selector">
              <button type="button" class="p-car-arrow p-car-prev" id="pRolePrev" aria-label="${esc(t("roleRotatePrev"))}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m15 6-6 6 6 6"/></svg>
              </button>

              <div class="p-car-track" id="pRoleTrack">
                ${roleCards.map(rc => `
                  <article class="p-car-card" data-car-idx="${rc.idx}">
                    <div class="p-car-media">
                      <img src="${esc(rc.img)}" alt="${esc(rc.title)}" loading="lazy" draggable="false" />
                    </div>
                    <div class="p-car-top">
                      <span class="p-car-pill">${esc(rc.sub)}</span>
                      <span class="p-car-hint-pill">${esc(rc.entryHint)}</span>
                    </div>
                    <div class="p-car-glass">
                      <div class="p-role-tags">
                        ${(Array.isArray(rc.tags) ? rc.tags : []).map(tag => `<span class="p-role-tag">${esc(tag)}</span>`).join("")}
                      </div>
                      <div class="p-car-title-row">
                        <h3>${esc(rc.title)}</h3>
                        <button type="button" class="p-car-enter-btn" data-enter-role="${rc.idx}">
                          <span>${esc(t("roleEnterCta"))}</span>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
                        </button>
                      </div>
                      <p>${esc(rc.desc)}</p>
                    </div>
                  </article>
                `).join("")}
              </div>

              <button type="button" class="p-car-arrow p-car-next" id="pRoleNext" aria-label="${esc(t("roleRotateNext"))}">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m9 6 6 6-6 6"/></svg>
              </button>
            </div>

            <div class="p-car-dock p-pop" style="--pop-delay:140ms">
              <div class="p-car-pills" role="tablist" aria-label="Select Stakeholder Card">
                ${roleCards.map(rc => `
                  <button type="button" class="p-car-dot-btn${rc.idx === activeCarouselIdx ? " active" : ""}" data-car-pick="${rc.idx}" role="tab" aria-selected="${rc.idx === activeCarouselIdx}">
                    ${esc(rc.title)}
                  </button>
                `).join("")}
              </div>
              <p class="p-car-helper">${esc(t("roleRotateHint"))}</p>
            </div>
          </div>
        </div>
      </section>

      <section class="p-renders-band" id="pRendersSection" aria-label="Architectural Render Gallery">
        <div class="p-renders-inner">
          <div class="p-renders-head p-pop">
            <h2>${esc(t("rendersTitle"))}</h2>
            <p>${esc(t("rendersSub"))}</p>
          </div>
          <div class="p-render-grid">
            ${renderCards.map((rc, idx) => `
              <button type="button" class="p-render-card p-pop" style="--pop-delay:${idx * 90}ms" data-open-render="${rc.idx}">
                <div class="p-render-media">
                  <img src="${esc(rc.img)}" alt="${esc(rc.title)}" loading="lazy" />
                </div>
                <div class="p-render-scrim"></div>
                <div class="p-render-top">
                  <span class="p-render-cat">${esc(rc.cat)}</span>
                </div>
                <div class="p-render-bottom">
                  <div class="p-render-copy">
                    <h3>${esc(rc.title)}</h3>
                    <p>${esc(rc.spec)}</p>
                  </div>
                  <span class="p-render-cta" aria-hidden="true">
                    <span>${esc(t("renderInspect"))}</span>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M7 17 17 7M9 7h8v8"/></svg>
                  </span>
                </div>
              </button>
            `).join("")}
          </div>
        </div>
      </section>

      <section class="p-import-band" id="pImportSection" aria-label="Direct Revit and OpenBIM Ingestion">
        <div class="p-import-inner">
          <div class="p-pop">
            <h2>${esc(t("importTitle"))}</h2>
            <p>${t("importDesc")}</p>
            <button type="button" class="p-btn-black" id="pBandImportBtn">${esc(t("importBtn"))}</button>
          </div>
          <div class="p-spec-box p-pop" style="--pop-delay:120ms">
            <div class="p-spec-item"><strong>${p.levels.length} ${esc(t("specLevelsUnit"))}</strong><span>${esc(t("specLevels"))}</span></div>
            <div class="p-spec-item"><strong>${p.elements.length}</strong><span>${esc(t("specElements"))}</span></div>
            <div class="p-spec-item"><strong>1:1 WebGL</strong><span>${esc(t("specEngine"))}</span></div>
            <div class="p-spec-item"><strong>${(s.changeLogs || []).length} ${esc(t("specLogsUnit"))}</strong><span>${esc(t("specLogs"))}</span></div>
          </div>
        </div>
      </section>

      <!-- Centered Top Dropdown Navigation Panel -->
      <div class="p-dd-backdrop" id="pCenterDropdownBackdrop" ${entryDropdownOpen ? "" : "hidden"}>
        <div class="p-dd-panel" id="pCenterDropdown" role="dialog" aria-modal="true" aria-label="${esc(t("menuBtn"))}">
          <div class="p-dd-head">
            <div class="p-dd-lang-wrap">
              <div>
                <div class="p-dd-lang-title">${esc(t("langLabel"))}</div>
                <div class="p-dd-lang-sub">${esc(t("langDesc"))}</div>
              </div>
              <div class="p-lang-seg" role="group" aria-label="${esc(t("langLabel"))}">
                <button type="button" class="p-lang-opt${lang === "en" ? " active" : ""}" data-set-lang="en">English</button>
                <button type="button" class="p-lang-opt${lang === "zh" ? " active" : ""}" data-set-lang="zh">繁體中文</button>
              </div>
            </div>
            <button type="button" class="p-dd-close" id="pCloseCenterDropdown" aria-label="${esc(t("ddClose"))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </div>

          <div class="p-dd-grid">
            <div class="p-dd-col">
              <h3>${esc(t("ddColRoles"))}</h3>
              <div class="p-dd-list">
                ${roleCards.map(rc => `
                  <button type="button" class="p-dd-item" data-dd-role="${rc.idx}">
                    <div>
                      <strong>${esc(rc.title)}</strong>
                      <span>${esc(rc.entryHint)}</span>
                    </div>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
                  </button>
                `).join("")}
              </div>
            </div>

            <div class="p-dd-col">
              <h3>${esc(t("ddColCinema"))}</h3>
              <div class="p-dd-list">
                <button type="button" class="p-dd-item" data-dd-anim="vr">
                  <div><strong>${esc(t("animVr"))}</strong><span>${esc(t("animVrDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 19,12 7,19"/></svg>
                </button>
                <button type="button" class="p-dd-item" data-dd-anim="build">
                  <div><strong>${esc(t("animBuild"))}</strong><span>${esc(t("animBuildDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 19,12 7,19"/></svg>
                </button>
                <button type="button" class="p-dd-item" data-dd-anim="explode">
                  <div><strong>${esc(t("animExplode"))}</strong><span>${esc(t("animExplodeDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 19,12 7,19"/></svg>
                </button>
                <button type="button" class="p-dd-item" data-dd-anim="orbit">
                  <div><strong>${esc(t("animOrbit"))}</strong><span>${esc(t("animOrbitDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 19,12 7,19"/></svg>
                </button>
              </div>
            </div>

            <div class="p-dd-col">
              <h3>${esc(t("ddColVisuals"))}</h3>
              <div class="p-dd-list">
                <button type="button" class="p-dd-item" id="ddJumpRenders">
                  <div><strong>${esc(t("ddRenderGallery"))}</strong><span>${esc(t("ddRenderGalleryDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="1.5"/><path d="m21 16-5-5-6 6"/></svg>
                </button>
                <button type="button" class="p-dd-item" id="ddOpenImport">
                  <div><strong>${esc(t("ddImportCenter"))}</strong><span>${esc(t("ddImportCenterDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 20h16"/></svg>
                </button>
                <button type="button" class="p-dd-item" id="ddOpenModel4d">
                  <div><strong>${esc(t("ddLaunch4d"))}</strong><span>${esc(t("ddLaunch4dDesc"))}</span></div>
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      <!-- Architectural Render Lightbox -->
      <div class="p-lightbox-backdrop" id="pRenderLightbox" hidden>
        <div class="p-lightbox-card" role="dialog" aria-modal="true" aria-label="${esc(t("rendersTitle"))}">
          <button type="button" class="p-lb-close" id="pLbClose" aria-label="${esc(t("ddClose"))}">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
          </button>
          <div class="p-lb-stage">
            <button type="button" class="p-lb-nav p-lb-prev" id="pLbPrev" aria-label="${esc(t("renderPrev"))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m15 6-6 6 6 6"/></svg>
            </button>
            <img id="pLbImg" src="" alt="" />
            <button type="button" class="p-lb-nav p-lb-next" id="pLbNext" aria-label="${esc(t("renderNext"))}">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="m9 6 6 6-6 6"/></svg>
            </button>
          </div>
          <div class="p-lb-info">
            <div>
              <span class="p-lb-cat" id="pLbCat"></span>
              <h3 id="pLbTitle"></h3>
              <p class="p-lb-spec" id="pLbSpec"></p>
              <p class="p-lb-desc" id="pLbDesc"></p>
            </div>
            <div class="p-lb-actions">
              <button type="button" class="p-btn-solid" id="pLbEnterVr">${esc(t("renderOpenVr"))}</button>
            </div>
          </div>
        </div>
      </div>
    `;

    const stageCanvas = $("heroStageCanvas");
    const descEl = $("pHeroStageDesc");
    const pctEl = $("pBuildPct");
    const playBtn = $("pPlayPauseBtn");
    const phaseStrip = $("pPhaseStrip");

    const playSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7,5 19,12 7,19"/></svg>';
    const pauseSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';

    if (window.ConstructionStage && stageCanvas) {
      heroStage = new window.ConstructionStage(stageCanvas, project, st => {
        if (st.mode === "vr") {
          descEl.textContent = t("heroVrStatus");
          pctEl.textContent = t("pctVr");
          phaseStrip.hidden = true;
        } else if (st.mode === "build") {
          descEl.textContent = `${st.stage.label} · ${st.stage.desc}`;
          pctEl.textContent = `${Math.min(100, st.percent)}%`;
          phaseStrip.hidden = false;
          phaseStrip.querySelectorAll(".p-phase-step").forEach((b, i) => {
            b.classList.toggle("active", i === st.stageIndex);
          });
        } else if (st.mode === "explode") {
          descEl.textContent = t("heroExplodeStatus");
          pctEl.textContent = t("pctExploded");
          phaseStrip.hidden = true;
        } else {
          descEl.textContent = t("heroOrbitStatus");
          pctEl.textContent = "360°";
          phaseStrip.hidden = true;
        }
        playBtn.innerHTML = st.playing ? pauseSvg : playSvg;
        entry.querySelectorAll(".p-anim-pill").forEach(btn => {
          btn.setAttribute("aria-pressed", String(btn.dataset.anim === st.mode));
        });
      });
      if (preserveScroll) {
        heroStage.mode = savedHeroState.mode;
        heroStage.playing = savedHeroState.playing;
        heroStage.progress = savedHeroState.progress;
      }
      heroStage.start();
    }

    entry.querySelectorAll(".p-anim-pill").forEach(btn => {
      btn.onclick = () => { if (heroStage) heroStage.setMode(btn.dataset.anim); };
    });
    phaseStrip.querySelectorAll(".p-phase-step").forEach(btn => {
      btn.onclick = () => { if (heroStage) heroStage.jumpToStage(Number(btn.dataset.phase)); };
    });
    playBtn.onclick = () => { if (heroStage) heroStage.togglePlay(); };

    const scrollToRoles = () => $("pRolesSection").scrollIntoView({ behavior: "smooth" });
    const scrollToRenders = () => $("pRendersSection").scrollIntoView({ behavior: "smooth" });
    $("pScrollToRoles").onclick = scrollToRoles;
    $("pJumpRolesTop").onclick = scrollToRoles;
    $("pScrollCue").onclick = scrollToRoles;
    $("pQuickModel").onclick = () => enterAsRole(3, "model");
    $("pHeroImport").onclick = () => api.openImportModal();
    $("pBandImportBtn").onclick = () => api.openImportModal();

    // 3D Spatial Rotating Role Carousel (visionOS Coverflow)
    const carCards = Array.from(entry.querySelectorAll(".p-car-card"));
    const carDots = Array.from(entry.querySelectorAll("[data-car-pick]"));
    const totalRoles = carCards.length;

    function updateCarousel(nextIdx) {
      activeCarouselIdx = ((nextIdx % totalRoles) + totalRoles) % totalRoles;
      carCards.forEach((card, i) => {
        let rel = i - activeCarouselIdx;
        if (rel > totalRoles / 2) rel -= totalRoles;
        if (rel < -totalRoles / 2) rel += totalRoles;
        const pos = rel === 0 ? "center" : rel === -1 ? "left" : rel === 1 ? "right" : "back";
        card.dataset.pos = pos;
        card.setAttribute("aria-hidden", String(pos === "back"));
      });
      carDots.forEach(dot => {
        const active = Number(dot.dataset.carPick) === activeCarouselIdx;
        dot.classList.toggle("active", active);
        dot.setAttribute("aria-selected", String(active));
      });
      window.dispatchEvent(new CustomEvent("revitsync:carousel-change", { detail: { roleIdx: activeCarouselIdx } }));
    }
    updateCarousel(activeCarouselIdx);

    window.addEventListener("revitsync:set-carousel-role", e => {
      const idx = e && e.detail && typeof e.detail.roleIdx === "number" ? e.detail.roleIdx : null;
      if (idx !== null && !entry.hidden && entry.contains(roleTrack)) {
        updateCarousel(idx);
      }
    });

    $("pRolePrev").onclick = () => updateCarousel(activeCarouselIdx - 1);
    $("pRoleNext").onclick = () => updateCarousel(activeCarouselIdx + 1);
    carDots.forEach(dot => {
      dot.onclick = () => updateCarousel(Number(dot.dataset.carPick));
    });

    carCards.forEach(card => {
      card.onclick = e => {
        const enterBtn = e.target.closest("[data-enter-role]");
        if (enterBtn) return; // 由下方統一綁定處理（並讓 matopt.js 驗證閘門順利攔截）
        const idx = Number(card.dataset.carIdx);
        if (idx !== activeCarouselIdx) {
          updateCarousel(idx);
        } else {
          // 點擊已居中的主卡，等同點擊其進入按鈕
          const btn = card.querySelector("[data-enter-role]");
          if (btn) btn.click();
        }
      };
    });

    // 支援滑鼠與觸控水平拖曳旋轉角色卡片
    const roleTrack = $("pRoleTrack");
    let dragStartX = null;
    roleTrack.addEventListener("pointerdown", e => {
      if (e.target.closest("button")) return;
      dragStartX = e.clientX;
    });
    roleTrack.addEventListener("pointerup", e => {
      if (dragStartX === null) return;
      const dx = e.clientX - dragStartX;
      dragStartX = null;
      if (Math.abs(dx) > 42) {
        updateCarousel(activeCarouselIdx + (dx < 0 ? 1 : -1));
      }
    });
    roleTrack.addEventListener("pointercancel", () => { dragStartX = null; });

    entry.querySelectorAll("[data-enter-role]").forEach(btn => {
      btn.onclick = () => enterAsRole(Number(btn.dataset.enterRole));
    });

    // 滾動彈出浮現動效（Pop-out Scroll Reveal）與左側章節導覽點同步
    const scrollDots = Array.from(entry.querySelectorAll("[data-scroll-target]"));
    scrollDots.forEach(dot => {
      dot.onclick = () => {
        const target = $(dot.dataset.scrollTarget);
        if (target) target.scrollIntoView({ behavior: "smooth" });
      };
    });

    const popTargets = Array.from(entry.querySelectorAll(".p-pop, #pRolesSection"));
    const sectionIds = ["pHeroSection", "pRolesSection", "pRendersSection", "pImportSection"];
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (reduceMotion || typeof IntersectionObserver === "undefined") {
      popTargets.forEach(el => el.classList.add("is-visible"));
    } else {
      entryObserver = new IntersectionObserver(entries => {
        entries.forEach(item => {
          if (item.isIntersecting) {
            item.target.classList.add("is-visible");
          } else if (item.target.id === "pRolesSection" && item.boundingClientRect.top > window.innerHeight * 0.75) {
            // 滾回首頁頂部後再次往下滑，輪轉卡片會再度呈現立體彈出展開效果
            item.target.classList.remove("is-visible");
          }
        });
      }, { root: entry, threshold: 0.14 });
      popTargets.forEach(el => entryObserver.observe(el));
    }

    const syncActiveDot = () => {
      let currentId = sectionIds[0];
      const mid = entry.clientHeight * 0.42;
      for (const id of sectionIds) {
        const sec = $(id);
        if (!sec) continue;
        const rect = sec.getBoundingClientRect();
        if (rect.top <= mid) currentId = id;
      }
      scrollDots.forEach(d => d.classList.toggle("active", d.dataset.scrollTarget === currentId));
    };
    entry.addEventListener("scroll", syncActiveDot, { passive: true });
    syncActiveDot();

    const ddBackdrop = $("pCenterDropdownBackdrop");
    const ddBtn = $("pCenterMenuBtn");

    function setDropdownOpen(open) {
      entryDropdownOpen = open;
      ddBackdrop.hidden = !open;
      ddBtn.classList.toggle("is-open", open);
      ddBtn.setAttribute("aria-expanded", String(open));
    }

    ddBtn.onclick = () => setDropdownOpen(!entryDropdownOpen);
    $("pCloseCenterDropdown").onclick = () => setDropdownOpen(false);
    ddBackdrop.onclick = e => { if (e.target === ddBackdrop) setDropdownOpen(false); };

    entry.querySelectorAll("[data-set-lang]").forEach(btn => {
      btn.onclick = () => i18n.setLang(btn.dataset.setLang);
    });

    entry.querySelectorAll("[data-dd-role]").forEach(btn => {
      btn.onclick = () => enterAsRole(Number(btn.dataset.ddRole));
    });

    entry.querySelectorAll("[data-dd-anim]").forEach(btn => {
      btn.onclick = () => {
        if (heroStage) {
          heroStage.setMode(btn.dataset.ddAnim);
          heroStage.setPlaying(true);
        }
        setDropdownOpen(false);
        entry.scrollTo({ top: 0, behavior: "smooth" });
      };
    });

    $("ddJumpRenders").onclick = () => {
      setDropdownOpen(false);
      scrollToRenders();
    };
    $("ddOpenImport").onclick = () => {
      setDropdownOpen(false);
      api.openImportModal();
    };
    $("ddOpenModel4d").onclick = () => {
      setDropdownOpen(false);
      enterAsRole(3, "model", true);
    };

    const lbBackdrop = $("pRenderLightbox");
    function openLightbox(idx) {
      const items = getRenderGallery();
      activeLightboxIdx = ((idx % items.length) + items.length) % items.length;
      const item = items[activeLightboxIdx];
      $("pLbImg").src = item.img;
      $("pLbImg").alt = item.title;
      $("pLbCat").textContent = item.cat;
      $("pLbTitle").textContent = item.title;
      $("pLbSpec").textContent = item.spec;
      $("pLbDesc").textContent = item.desc;
      $("pLbEnterVr").onclick = () => enterAsRole(item.targetRole, item.targetPage, Boolean(item.start4d));
      lbBackdrop.hidden = false;
    }
    function closeLightbox() {
      activeLightboxIdx = -1;
      lbBackdrop.hidden = true;
    }

    entry.querySelectorAll("[data-open-render]").forEach(card => {
      card.onclick = () => openLightbox(Number(card.dataset.openRender));
    });
    $("pLbClose").onclick = closeLightbox;
    $("pLbPrev").onclick = () => openLightbox(activeLightboxIdx - 1);
    $("pLbNext").onclick = () => openLightbox(activeLightboxIdx + 1);
    lbBackdrop.onclick = e => { if (e.target === lbBackdrop) closeLightbox(); };

    if (activeLightboxIdx >= 0) openLightbox(activeLightboxIdx);

    escListener = e => {
      if (e.key === "Escape") {
        if (!lbBackdrop.hidden) closeLightbox();
        else if (entryDropdownOpen) setDropdownOpen(false);
      } else if (!lbBackdrop.hidden) {
        if (e.key === "ArrowLeft") openLightbox(activeLightboxIdx - 1);
        else if (e.key === "ArrowRight") openLightbox(activeLightboxIdx + 1);
      }
    };
    document.addEventListener("keydown", escListener);

    if (preserveScroll) entry.scrollTop = prevScrollTop;
  }

  renderRail();

  // Wire unified Hub Header & Centered Dropdown
  function goBack() {
    setHubDropdownOpen(false);
    const prev = navHistory.pop();
    if (!prev || prev === "entry") {
      if (s.ws) { s.ws.close(); s.ws = null; }
      login(false);
      return;
    }
    go(prev, { skipPush: true });
  }

  const btnNavBack = $("btnNavBack");
  if (btnNavBack) btnNavBack.onclick = goBack;

  $("hubBrandHome").onclick = () => {
    navHistory.length = 0;
    if (s.ws) { s.ws.close(); s.ws = null; }
    login(false);
  };
  $("hubCenterMenuBtn").onclick = () => setHubDropdownOpen(!hubDropdownOpen);
  $("hubCenterDropdownBackdrop").onclick = e => {
    if (e.target === $("hubCenterDropdownBackdrop")) setHubDropdownOpen(false);
  };
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && hubDropdownOpen) setHubDropdownOpen(false);
    if (e.altKey && e.key === "ArrowLeft" && !hub.hidden) {
      e.preventDefault();
      goBack();
    }
  });

  document.querySelectorAll("[data-hub-lang]").forEach(btn => {
    btn.addEventListener("click", () => i18n.setLang(btn.dataset.hubLang));
  });

  $("identity").onclick = () => setHubDropdownOpen(true);

  const btnLangToggle = $("btnLangToggle");
  if (btnLangToggle) {
    btnLangToggle.addEventListener("click", () => i18n.toggleLang());
  }

  function updateHeaderBadges() {
    const lang = i18n.getLang();
    $("projectLabel").textContent = project().projectName;
    $("release").textContent = project().revitVersion || "Version N/A";
    $("alerts").textContent = t("openIssuesPrefix") + (project().issues || []).filter(x => x.status !== "Resolved").length;
    $("identity").textContent = getRoleDisplayName(role) + " ▾";
    const centerLbl = $("hubCenterMenuLabel");
    if (centerLbl) {
      centerLbl.textContent = page ? t(`nav_${page}`) : t("menuBtn");
    }
    const backBtn = $("btnNavBack");
    if (backBtn) {
      const prevKey = navHistory.length ? navHistory[navHistory.length - 1] : "entry";
      const prevLabel = t(`nav_${prevKey}`);
      backBtn.title = `${t("navBackToPrefix")}${prevLabel} (Alt + ←)`;
      const span = backBtn.querySelector("span");
      if (span) span.textContent = t("navBack");
    }
    document.querySelectorAll("[data-hub-lang]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.hubLang === lang);
    });
  }

  function go(next, opts = {}) {
    if (next === "export") return $("btnExportReport").click();
    if (next === "import") return api.openImportModal();
    setHubDropdownOpen(false);
    if (!opts.skipPush) {
      if (!entry.hidden) {
        navHistory.push("entry");
      } else if (page && page !== next) {
        navHistory.push(page);
      }
      if (navHistory.length > 30) navHistory.shift();
    }
    if (hub.hidden) {
      stopHeroStage();
      entry.hidden = true;
      hub.hidden = false;
      syncRoleToActor();
    }
    const viewer = ["model", "tour"].includes(next);
    page = next;
    hub.dataset.page = page;
    updateHeaderBadges();
    $("tour").hidden = true;
    $("viewerBar").hidden = true;
    shell.hidden = !viewer;
    desk.hidden = viewer;
    if (viewer) {
      h.viewer(next);
    } else {
      desk.innerHTML = '<div class="hwrap" id="sheet"></div>';
      desk.scrollTop = 0;
      h.dashboard(next);
    }
    requestRender("all");
  }

  hub.addEventListener("click", e => {
    const b = e.target.closest("[data-go]");
    if (b && !b.disabled) go(b.dataset.go);
  });

  const btnHeaderImport = $("btnHeaderImport");
  if (btnHeaderImport) {
    btnHeaderImport.addEventListener("click", () => api.openImportModal());
  }

  const h = {
    ...api,
    $,
    esc,
    t,
    i18n,
    project,
    go,
    goBack,
    roles: roleKeys,
    flash,
    updateHeaderBadges,
    refreshActivePage() {
      renderRail();
      updateHeaderBadges();
      if (!entry.hidden) {
        login(true);
      } else {
        if (hubDropdownOpen) renderHubDropdown();
        if (page === "home" || page === "projects" || page === "changes" || page === "reviews" || page === "settings") {
          h.dashboard(page);
        } else if (page === "model" || page === "tour") {
          h.viewer(page);
          h.refreshInfo();
        }
      }
    },
    get role() { return getRoleDisplayName(role); },
    get page() { return page; }
  };

  i18n.onChange(() => {
    syncRoleToActor();
    h.refreshActivePage();
  });

  setupDashboard(h);
  setupViewer(h);
  setupReview(h);
  i18n.applyDom();
  new ResizeObserver(() => requestRender("all")).observe($("viewportGrid"));
  login(false);
  return h;
};
