window.startHub = function (api) {
  const { state: s, requestRender, activateRightTab } = api;
  const $ = id => document.getElementById(id);
  const esc = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[c]));

  const roles = ["業主", "建築師", "營造廠", "BIM 工程師"];
  const roleCards = [
    {
      idx: 0,
      zh: "業主",
      en: "Owner",
      landing: "home",
      entryHint: "進入業主專屬總覽與 VR 導覽",
      tags: ["空間體驗", "材質修改", "變更紀錄"],
      desc: "以第一人稱沉浸漫遊預覽建築空間，直接修改材質、顏色或提出需求並自動留存前後差異。",
      accent: "#ac462e",
      svg: `<svg viewBox="0 0 600 340" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g0" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#222632"/><stop offset="100%" stop-color="#0d0f14"/></linearGradient></defs><rect width="600" height="340" fill="url(#g0)"/><g stroke="rgba(255,255,255,.16)" stroke-width="1.2" fill="none"><path d="M90 260 L300 155 L510 260"/><path d="M130 220 L300 135 L470 220"/><path d="M170 180 L300 115 L430 180"/><rect x="235" y="135" width="130" height="90" stroke="rgba(255,255,255,.28)"/><circle cx="300" cy="180" r="32" stroke="rgba(172,70,46,.85)" stroke-width="1.8"/><path d="M278 180 L300 158 L322 180" stroke="rgba(255,255,255,.55)"/></g></svg>`
    },
    {
      idx: 1,
      zh: "建築師",
      en: "Architect",
      landing: "home",
      entryHint: "進入設計審查與 1:1 剖面檢核",
      tags: ["1:1 IFC 幾何", "立面剖面", "審查回覆"],
      desc: "檢視 1:1 Revit 匯出幾何、樓層水平剖切與門窗開洞，即時回覆業主意見並追蹤修改版本。",
      accent: "#38bdf8",
      svg: `<svg viewBox="0 0 600 340" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g1" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1b2230"/><stop offset="100%" stop-color="#0c0e13"/></linearGradient></defs><rect width="600" height="340" fill="url(#g1)"/><g stroke="rgba(255,255,255,.16)" stroke-width="1.2" fill="none"><path d="M140 255 V95 L310 55 L460 115 V255"/><path d="M140 155 L310 115 L460 165"/><path d="M140 205 L310 165 L460 215"/><path d="M310 55 V255" stroke="rgba(255,255,255,.32)"/><line x1="110" y1="185" x2="490" y2="185" stroke="rgba(56,189,248,.7)" stroke-dasharray="6 5"/></g></svg>`
    },
    {
      idx: 2,
      zh: "營造廠",
      en: "Contractor",
      landing: "reviews",
      entryHint: "進入 4D 施工檢核與現場議題清單",
      tags: ["4D 施工模擬", "工序檢核", "現場紀錄"],
      desc: "搭配 4D 逐層施工模擬檢核結構柱樑、管線淨高與施工議題，一鍵匯出 Excel CSV 交接表。",
      accent: "#f59e0b",
      svg: `<svg viewBox="0 0 600 340" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g2" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#24211c"/><stop offset="100%" stop-color="#0d0d10"/></linearGradient></defs><rect width="600" height="340" fill="url(#g2)"/><g stroke="rgba(255,255,255,.16)" stroke-width="1.2" fill="none"><path d="M160 255 V110 H420 V255"/><path d="M225 110 V255 M290 110 V255 M355 110 V255"/><path d="M160 160 H420 M160 208 H420"/><path d="M455 255 V62 M455 72 L305 72 M455 62 L495 72 M340 72 V145" stroke="rgba(245,158,11,.78)" stroke-width="1.6"/></g></svg>`
    },
    {
      idx: 3,
      zh: "BIM 工程師",
      en: "BIM Engineer",
      landing: "model",
      entryHint: "直接進入專業三視圖整合工作區",
      tags: ["WebGL 1:1", "Revit 串接", "CSV / JSON"],
      desc: "拖放匯入真實 IFC／RVT 檔案、操作 3D／2D／VR 三視圖同步與 WebSocket 外掛即時串接。",
      accent: "#10b981",
      svg: `<svg viewBox="0 0 600 340" preserveAspectRatio="xMidYMid slice"><defs><linearGradient id="g3" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#172424"/><stop offset="100%" stop-color="#0b0d10"/></linearGradient></defs><rect width="600" height="340" fill="url(#g3)"/><g stroke="rgba(255,255,255,.16)" stroke-width="1.2" fill="none"><rect x="115" y="75" width="185" height="175" rx="6" stroke="rgba(255,255,255,.28)"/><rect x="315" y="75" width="170" height="82" rx="6"/><rect x="315" y="168" width="170" height="82" rx="6"/><polygon points="208,112 262,140 262,198 208,224 154,198 154,140" stroke="rgba(16,185,129,.82)" stroke-width="1.6"/><path d="M154 140 L208 168 L262 140 M208 168 V224" stroke="rgba(16,185,129,.82)"/></g></svg>`
    }
  ];

  const names = {
    projects: "我的專案",
    home: "專案總覽",
    tour: "空間導覽",
    model: "BIM 模型",
    changes: "變更紀錄",
    reviews: "審查紀錄",
    export: "匯出審查 JSON",
    settings: "專案設定"
  };
  const icons = [
    "M3 6h7l2 2h9v12H3Z",
    "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
    "M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13z M9 9a3 3 0 1 1 6 0a3 3 0 1 1-6 0",
    "M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5M12 12v10",
    "M12 8v4l3 2 M3 12a9 9 0 1 0 3-6.7L3 8 M3 3v5h5",
    "M3 4h18v13H9l-6 4z M7 9h10M7 13h7",
    "M12 2v14m-6-6 6 6 6-6M3 16v5h18v-5",
    "M2 6h20M2 12h20M2 18h20M6 3v6m11 0v6M9 15v6"
  ];
  const logo = '<div class="hlogo"><svg viewBox="0 0 32 32"><path fill="#b64d32" d="M1 9 16 1l15 8-15 8z"/><path fill="#dca38d" d="M1 12l13 7v12L1 24z"/><path fill="#772e20" d="M31 12l-13 7v12l13-7z"/></svg><span>RevitSync Hub</span></div>';
  const hub = $("hub"), entry = $("entry"), desk = $("desk"), shell = document.querySelector(".app-shell");
  const project = () => s.project;
  let role = 0, page = "", timer;
  let heroStage = null;

  function flash(msg) {
    $("flash").textContent = msg;
    $("flash").hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { $("flash").hidden = true; }, 3500);
  }

  function syncRoleToActor() {
    const cur = roles[role] || "業主";
    s.actor.role = cur;
    const sel = $("actorRoleSelect");
    if (sel) sel.value = cur;
    const inp = $("actorNameInput");
    if (inp && (!inp.value || roles.some(r => inp.value === `${r}代表`))) {
      inp.value = `${cur}代表`;
      s.actor.name = inp.value;
    }
  }

  function stopHeroStage() {
    if (heroStage) {
      heroStage.destroy();
      heroStage = null;
    }
  }

  function enterAsRole(roleIndex, targetPageOverride) {
    stopHeroStage();
    role = roleIndex;
    const rc = roleCards[role] || roleCards[0];
    entry.scrollTop = 0;
    window.scrollTo(0, 0);
    entry.hidden = true;
    hub.hidden = false;
    hub.classList.toggle("reader", role === 0 || role === 2);
    $("identity").textContent = roles[role] + " ▾";
    syncRoleToActor();
    activateRightTab("properties");
    h.simple = role === 0;
    h.room = null;
    h.stop = -1;
    go(targetPageOverride || rc.landing);
  }

  function login() {
    stopHeroStage();
    hub.hidden = true;
    entry.hidden = false;
    page = "";

    const p = project();
    const displayTitle = p.projectName.replace(/\.(rvt|ifc|json)$/i, "").replaceAll("_", " ");
    const stageList = window.CONSTRUCTION_STAGES || [];

    entry.innerHTML = `
      <section class="p-hero" aria-label="建築施工動畫主舞台">
        <canvas id="heroStageCanvas" aria-label="3D 建築施工即時動畫"></canvas>

        <header class="p-nav">
          <div class="p-nav-left">
            <button type="button" class="p-nav-btn" id="pOpenDrawer" aria-label="開啟主選單">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                <line x1="3" y1="7" x2="21" y2="7"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="17" x2="21" y2="17"/>
              </svg>
              <span>選單</span>
            </button>
          </div>
          <div class="p-wordmark">REVITSYNC HUB</div>
          <div class="p-nav-right">
            <button type="button" class="p-nav-btn" id="pHeroImport" title="直接匯入 Revit / IFC 模型">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                <path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 20h16"/>
              </svg>
              <span>匯入模型</span>
            </button>
            <button type="button" class="p-nav-btn" id="pJumpRolesTop" title="選擇使用者身分">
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
              <p class="p-hero-sub" id="pHeroStageDesc">基礎放樣 · 地坪整地、基礎結構板與結構軸線放樣</p>
              <div class="p-hero-actions">
                <button type="button" class="p-btn-solid" id="pScrollToRoles">選擇身分進入</button>
                <button type="button" class="p-btn-glass" id="pQuickModel">直接檢視三視圖模型</button>
              </div>
            </div>
          </div>

          <div class="p-stage-controls">
            <div class="p-anim-tabs" role="group" aria-label="建築動畫模式選擇">
              <button type="button" class="p-anim-pill" data-anim="build" aria-pressed="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M3 21h18M6 21V9l6-4 6 4v12M10 21v-5h4v5"/></svg>
                <span>4D 縮時施工</span>
              </button>
              <button type="button" class="p-anim-pill" data-anim="explode" aria-pressed="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 18l9 5 9-5"/></svg>
                <span>結構分層展開</span>
              </button>
              <button type="button" class="p-anim-pill" data-anim="orbit" aria-pressed="false">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="12" cy="12" r="4"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3m-3.6-6.4-2.1 2.1m-8.6 8.6-2.1 2.1m0-12.8 2.1 2.1m8.6 8.6 2.1 2.1"/></svg>
                <span>日照立面環繞</span>
              </button>
            </div>

            <div class="p-stage-phases" id="pPhaseStrip" aria-label="施工階段切換">
              ${stageList.map((st, idx) => `<button type="button" class="p-phase-step${idx === 0 ? " active" : ""}" data-phase="${idx}">${esc(st.label)}</button>`).join("")}
            </div>

            <div class="p-playback-wrap">
              <span class="p-pct-label" id="pBuildPct">0%</span>
              <button type="button" class="p-circle-btn" id="pPlayPauseBtn" aria-label="暫停或播放建築施工動畫" title="暫停 / 播放動畫">
                <svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>
              </button>
            </div>
          </div>
        </div>

        <button type="button" class="p-scroll-cue" id="pScrollCue" aria-label="向下捲動選擇使用者身分">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 5v14m-6-6 6 6 6-6"/></svg>
        </button>
      </section>

      <section class="p-roles-band" id="pRolesSection" aria-label="選擇使用者身分">
        <div class="p-roles-head-band">
          <div class="p-roles-inner p-roles-head">
            <h2>您的建築協作旅程從現在開始</h2>
            <p>依據您的角色切分專屬視角、模型操作深度與審查權限，立即進入對應工作空間。</p>
          </div>
        </div>
        <div class="p-roles-grid-band">
          <div class="p-roles-inner">
            <div class="p-role-grid">
              ${roleCards.map(rc => `
                <button type="button" class="p-role-card" data-enter-role="${rc.idx}">
                  <div class="p-role-visual">${rc.svg}</div>
                  <div class="p-role-scrim"></div>
                  <div class="p-role-top">
                    <span class="p-role-en">${esc(rc.en)}</span>
                    <span class="p-role-entry-tag">${esc(rc.entryHint)}</span>
                  </div>
                  <div class="p-role-bottom">
                    <div class="p-role-info">
                      <div class="p-role-tags">
                        ${rc.tags.map(t => `<span class="p-role-tag">${esc(t)}</span>`).join("")}
                      </div>
                      <h3>${esc(rc.zh)}</h3>
                      <p>${esc(rc.desc)}</p>
                    </div>
                    <span class="p-role-arrow" aria-hidden="true">
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M5 12h14m-6-6 6 6-6 6"/></svg>
                    </span>
                  </div>
                </button>
              `).join("")}
            </div>
          </div>
        </div>
      </section>

      <section class="p-import-band" aria-label="Revit 與 IFC 檔案支援說明">
        <div class="p-import-inner">
          <div>
            <h2>直接匯入您的 Revit 與 1:1 IFC 專案</h2>
            <p>支援瀏覽器端直接驗證原生 <code>.rvt</code> 檔與 <code>Three.js + web-ifc</code> 1:1 還原 Revit 匯出的真實 <code>.ifc</code> 幾何、門窗開洞與樓層剖切，並完整追蹤業主的每一次修改。</p>
            <button type="button" class="p-btn-black" id="pBandImportBtn">立即匯入 Revit / IFC 檔案</button>
          </div>
          <div class="p-spec-box">
            <div class="p-spec-item"><strong>${p.levels.length} 層</strong><span>目前模型樓層數</span></div>
            <div class="p-spec-item"><strong>${p.elements.length}</strong><span>可互動 BIM 構件</span></div>
            <div class="p-spec-item"><strong>1:1 WebGL</strong><span>真實 IFC 三角網格引擎</span></div>
            <div class="p-spec-item"><strong>${(s.changeLogs || []).length} 筆</strong><span>已保存業主變更紀錄</span></div>
          </div>
        </div>
      </section>

      <div class="p-drawer-backdrop" id="pDrawerBackdrop" hidden>
        <div class="p-drawer-panel" role="dialog" aria-modal="true" aria-label="主導覽選單">
          <div class="p-drawer-left">
            <button type="button" class="p-drawer-cat active" data-drawer-tab="roles">
              <span>使用者身分入口</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m9 6 6 6-6 6"/></svg>
            </button>
            <button type="button" class="p-drawer-cat" data-drawer-tab="anims">
              <span>建築施工動畫模式</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m9 6 6 6-6 6"/></svg>
            </button>
            <button type="button" class="p-drawer-cat" data-drawer-tab="import">
              <span>匯入 Revit / IFC 模型</span>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="m9 6 6 6-6 6"/></svg>
            </button>
          </div>
          <div class="p-drawer-right" id="pDrawerRight"></div>
        </div>
        <button type="button" class="p-drawer-close" id="pCloseDrawer" aria-label="關閉選單">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
        </button>
      </div>
    `;

    // 初始化滿版建築施工動畫引擎
    const stageCanvas = $("heroStageCanvas");
    const descEl = $("pHeroStageDesc");
    const pctEl = $("pBuildPct");
    const playBtn = $("pPlayPauseBtn");
    const phaseStrip = $("pPhaseStrip");

    const playSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><polygon points="7,5 19,12 7,19"/></svg>';
    const pauseSvg = '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>';

    if (window.ConstructionStage && stageCanvas) {
      heroStage = new window.ConstructionStage(stageCanvas, project, st => {
        if (st.mode === "build") {
          descEl.textContent = `${st.stage.label} · ${st.stage.desc}`;
          pctEl.textContent = `${Math.min(100, st.percent)}%`;
          phaseStrip.hidden = false;
          phaseStrip.querySelectorAll(".p-phase-step").forEach((b, i) => {
            b.classList.toggle("active", i === st.stageIndex);
          });
        } else if (st.mode === "explode") {
          descEl.textContent = "結構分層展開 · 垂直展開各樓層樓板、空調風管與室內動線配置";
          pctEl.textContent = "分層";
          phaseStrip.hidden = true;
        } else {
          descEl.textContent = "日照立面環繞 · 360° 檢視建築立面比例與晨昏日照光影變化";
          pctEl.textContent = "360°";
          phaseStrip.hidden = true;
        }
        playBtn.innerHTML = st.playing ? pauseSvg : playSvg;
        entry.querySelectorAll(".p-anim-pill").forEach(btn => {
          btn.setAttribute("aria-pressed", String(btn.dataset.anim === st.mode));
        });
      });
      heroStage.start();
    }

    // 動畫模式與播放控制
    entry.querySelectorAll(".p-anim-pill").forEach(btn => {
      btn.onclick = () => { if (heroStage) heroStage.setMode(btn.dataset.anim); };
    });
    phaseStrip.querySelectorAll(".p-phase-step").forEach(btn => {
      btn.onclick = () => { if (heroStage) heroStage.jumpToStage(Number(btn.dataset.phase)); };
    });
    playBtn.onclick = () => { if (heroStage) heroStage.togglePlay(); };

    // 捲動至角色區 / 直接進模型 / 匯入
    const scrollToRoles = () => $("pRolesSection").scrollIntoView({ behavior: "smooth" });
    $("pScrollToRoles").onclick = scrollToRoles;
    $("pJumpRolesTop").onclick = scrollToRoles;
    $("pScrollCue").onclick = scrollToRoles;
    $("pQuickModel").onclick = () => enterAsRole(3, "model");
    $("pHeroImport").onclick = () => api.openImportModal();
    $("pBandImportBtn").onclick = () => api.openImportModal();

    entry.querySelectorAll("[data-enter-role]").forEach(card => {
      card.onclick = () => enterAsRole(Number(card.dataset.enterRole));
    });

    // 保時捷式雙欄抽屜選單互動
    const drawerBackdrop = $("pDrawerBackdrop");
    const drawerRight = $("pDrawerRight");

    function renderDrawerContent(tab) {
      entry.querySelectorAll(".p-drawer-cat").forEach(b => b.classList.toggle("active", b.dataset.drawerTab === tab));
      if (tab === "roles") {
        drawerRight.innerHTML =
          "<h3>選擇使用者身分</h3><div class=\"p-drawer-list\">" +
          roleCards.map(rc =>
            `<button type="button" class="p-drawer-action" data-dr-role="${rc.idx}"><div><strong>${esc(rc.zh)} (${esc(rc.en)})</strong><span>${esc(rc.entryHint)}</span></div><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>`
          ).join("") +
          "</div>";
        drawerRight.querySelectorAll("[data-dr-role]").forEach(b => {
          b.onclick = () => { drawerBackdrop.hidden = true; enterAsRole(Number(b.dataset.drRole)); };
        });
      } else if (tab === "anims") {
        const animOpts = [
          { id: "build", name: "4D 縮時施工動畫", desc: "從基礎放樣、結構柱樑、外牆帷幕、機電管線到室內精裝逐層建置" },
          { id: "explode", name: "結構分層展開動畫", desc: "垂直拉開樓層間距，清楚檢視樓板結構、天花 MEP 與各層空間" },
          { id: "orbit", name: "日照立面環繞動畫", desc: "360° 環繞建築外觀並模擬晨光至暮色的立面光影變化" }
        ];
        drawerRight.innerHTML =
          "<h3>選擇首頁展示動畫</h3><div class=\"p-drawer-list\">" +
          animOpts.map(a =>
            `<button type="button" class="p-drawer-action" data-dr-anim="${a.id}"><div><strong>${esc(a.name)}</strong><span>${esc(a.desc)}</span></div><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><polygon points="7,5 19,12 7,19"/></svg></button>`
          ).join("") +
          "</div>";
        drawerRight.querySelectorAll("[data-dr-anim]").forEach(b => {
          b.onclick = () => {
            if (heroStage) { heroStage.setMode(b.dataset.drAnim); heroStage.setPlaying(true); }
            drawerBackdrop.hidden = true;
            entry.scrollTo({ top: 0, behavior: "smooth" });
          };
        });
      } else {
        drawerRight.innerHTML =
          "<h3>匯入 Revit / IFC 模型</h3><div class=\"p-drawer-list\">" +
          `<button type="button" class="p-drawer-action" id="drOpenImport"><div><strong>開啟檔案識別與匯入中心</strong><span>支援 .ifc（1:1 幾何）、.rvt / .rfa / .rte 與 .json</span></div><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M12 16V4m-5 5 5-5 5 5"/><path d="M4 20h16"/></svg></button>` +
          `<button type="button" class="p-drawer-action" id="drOpenModel4d"><div><strong>進入 3D 工作區並啟動 4D 施工模擬</strong><span>可直接以真實匯入之 IFC 建築執行逐層施工動畫</span></div><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M5 12h14m-6-6 6 6-6 6"/></svg></button>` +
          "</div>";
        $("drOpenImport").onclick = () => { drawerBackdrop.hidden = true; api.openImportModal(); };
        $("drOpenModel4d").onclick = () => {
          drawerBackdrop.hidden = true;
          enterAsRole(3, "model");
          setTimeout(() => { if (typeof api.startWorkspace4D === "function") api.startWorkspace4D(); }, 80);
        };
      }
    }

    $("pOpenDrawer").onclick = () => {
      renderDrawerContent("roles");
      drawerBackdrop.hidden = false;
    };
    $("pCloseDrawer").onclick = () => { drawerBackdrop.hidden = true; };
    drawerBackdrop.onclick = e => { if (e.target === drawerBackdrop) drawerBackdrop.hidden = true; };
    entry.querySelectorAll(".p-drawer-cat").forEach(b => {
      b.onclick = () => renderDrawerContent(b.dataset.drawerTab);
    });
  }

  $("rail").innerHTML =
    logo +
    Object.keys(names).map((k, i) =>
      (i === 6 ? "<hr>" : "") +
      '<button title="' + names[k] + '" aria-label="' + names[k] + '" data-go="' + k + '">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="' + icons[i] + '"/></svg>' +
      "<span>" + names[k] + "</span></button>"
    ).join("") +
    '<details class="future"><summary>更多功能</summary><p>版本比較 · 規劃中</p><p>方案比較 · 規劃中</p></details>' +
    '<button id="fold" aria-label="切換導覽列">« <span>收合選單</span></button>';

  $("fold").onclick = $("menu").onclick = () => {
    hub.classList.toggle("slim");
    requestRender("all");
  };
  $("identity").onclick = () => {
    if (s.ws) { s.ws.close(); s.ws = null; }
    login();
  };

  function updateHeaderBadges() {
    $("projectLabel").textContent = project().projectName;
    $("release").textContent = project().revitVersion || "版本未提供";
    $("alerts").textContent = "待處理 " + (project().issues || []).filter(x => x.status !== "已結案").length;
  }

  function go(next) {
    if (next === "export") return $("btnExportReport").click();
    if (next === "import") return api.openImportModal();
    if (hub.hidden) {
      stopHeroStage();
      entry.hidden = true;
      hub.hidden = false;
      $("identity").textContent = roles[role] + " ▾";
      syncRoleToActor();
    }
    const viewer = ["model", "tour"].includes(next);
    if (viewer || innerWidth <= 1150) hub.classList.add("slim");
    else if (page === "model" || page === "tour") hub.classList.remove("slim");
    page = next;
    hub.dataset.page = page;
    updateHeaderBadges();
    $("rail").querySelectorAll("[data-go]").forEach(b => b.classList.toggle("current", b.dataset.go === page));
    $("tour").hidden = true;
    shell.hidden = $("viewerBar").hidden = !viewer;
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
    project,
    go,
    roles,
    flash,
    updateHeaderBadges,
    refreshActivePage() {
      updateHeaderBadges();
      if (page === "home" || page === "projects" || page === "changes" || page === "reviews" || page === "settings") {
        h.dashboard(page);
      } else if (page === "model" || page === "tour") {
        h.refreshInfo();
      }
    },
    get role() { return roles[role]; },
    get page() { return page; }
  };

  setupDashboard(h);
  setupViewer(h);
  setupReview(h);
  new ResizeObserver(() => requestRender("all")).observe($("viewportGrid"));
  login();
  return h;
};
