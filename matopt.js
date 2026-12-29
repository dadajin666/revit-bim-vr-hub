// RevitSync Hub — 材質選配（MatOpt）獨立串接模組與首頁存取驗證彈窗
// 嚴格遵循安全規格：
// 1. 絕不使用也不儲存建築師端主機密碼，絕不呼叫建築師端 API
// 2. 絕不寫死主機網址與業主短碼，僅由連結參數或使用者輸入取得並存於本機 localStorage
// 3. 讀取網址參數 matopt_host / code 後立即使用 history.replaceState 移除，防止外流
// 4. 請求僅攜帶 CORS 允許的 X-MatOpt-Client 標頭（POST 附加 Content-Type: application/json）

(function () {
  "use strict";

  const STORAGE_HOST = "revitsync_matopt_host_v1";
  const STORAGE_CODE = "revitsync_matopt_code_v1";
  const STORAGE_ROLE = "revitsync_gate_role_v1";
  const STORAGE_USER = "revitsync_gate_user_v1";
  const CLIENT_CODE_REGEX = /^[A-Za-z0-9]{5}-[A-Za-z0-9]{5}$/;

  const ROLES = [
    {
      idx: 0,
      id: "owner",
      name: "業主",
      en: "Owner",
      hint: "以 5 碼-5 碼業主短碼登入材質選配與 VR 審閱",
      needsClientCode: true
    },
    {
      idx: 1,
      id: "architect",
      name: "建築師",
      en: "Architect",
      hint: "設計檢視、1:1 IFC 剖面審查與標註追蹤",
      needsClientCode: false
    },
    {
      idx: 2,
      id: "contractor",
      name: "營造廠",
      en: "Contractor",
      hint: "4D 施工排程檢核與工地交辦匯出",
      needsClientCode: false
    },
    {
      idx: 3,
      id: "bim",
      name: "BIM 工程師",
      en: "BIM Engineer",
      hint: "三視圖整合工作站與 Revit / IFC 模型匯入",
      needsClientCode: false
    }
  ];

  const STATUS_MAP = {
    unsubmitted: { label: "尚未送出", tone: "neutral", step: 0, desc: "尚未提交任何材質選配結果，請挑選各家具方案後送出。" },
    submitted: { label: "業主選定", tone: "info", step: 1, desc: "業主已完成選配並送出結果，等待建築師確認。" },
    client_selected: { label: "業主選定", tone: "info", step: 1, desc: "業主已完成選配並送出結果，等待建築師確認。" },
    selected: { label: "業主選定", tone: "info", step: 1, desc: "業主已完成選配並送出結果，等待建築師確認。" },
    confirmed: { label: "建築師確認", tone: "warn", step: 2, desc: "建築師已完成方案核對與確認，準備套用至模型。" },
    architect_confirmed: { label: "建築師確認", tone: "warn", step: 2, desc: "建築師已完成方案核對與確認，準備套用至模型。" },
    approved: { label: "建築師確認", tone: "warn", step: 2, desc: "建築師已完成方案核對與確認，準備套用至模型。" },
    applied: { label: "已套用", tone: "success", step: 3, desc: "選配材質已正式套用至專案 BIM 模型。" },
    synced: { label: "已套用", tone: "success", step: 3, desc: "選配材質已正式套用至專案 BIM 模型。" },
    completed: { label: "已套用", tone: "success", step: 3, desc: "選配材質已正式套用至專案 BIM 模型。" }
  };

  const state = {
    gateUnlocked: false,
    gateOpen: false,
    studioOpen: false,
    userDismissedDock: false,
    replayingAction: false,
    pendingTarget: null,
    selectedRoleIdx: 0,
    host: "",
    code: "",
    userName: "",
    teamPin: "",
    pack: null,
    result: null,
    draftSelections: {}, // { [furniture_id]: { option_id, choice_type } }
    roomFilter: "ALL",
    loading: false,
    submitting: false,
    errorMsg: "",
    noticeMsg: "",
    blobUrls: []
  };

  function esc(val) {
    return String(val ?? "").replace(/[&<>"']/g, c => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    }[c]));
  }

  function safeStorageGet(key) {
    try { return localStorage.getItem(key) || ""; } catch { return ""; }
  }

  function safeStorageSet(key, value) {
    try {
      if (value) localStorage.setItem(key, value);
      else localStorage.removeItem(key);
    } catch {}
  }

  function normalizeHost(raw) {
    const trimmed = String(raw || "").trim();
    if (!trimmed) return "";
    let candidate = trimmed;
    if (!/^https?:\/\//i.test(candidate)) {
      candidate = "https://" + candidate;
    }
    try {
      const u = new URL(candidate);
      if (u.protocol !== "http:" && u.protocol !== "https:") return "";
      const path = u.pathname.replace(/\/+$/, "");
      return `${u.origin}${path}`;
    } catch {
      return "";
    }
  }

  function normalizeCode(raw) {
    const clean = String(raw || "").trim().toUpperCase().replace(/[^A-Z0-9-]/g, "");
    if (clean.length === 10 && !clean.includes("-")) {
      return `${clean.slice(0, 5)}-${clean.slice(5)}`;
    }
    return clean;
  }

  function isValidCode(code) {
    return CLIENT_CODE_REGEX.test(code);
  }

  function computeUeUrl(host) {
    const normalized = normalizeHost(host);
    if (!normalized) return "";
    try {
      const u = new URL(normalized);
      return `https://${u.hostname}:8443/?HoveringMouse=true`;
    } catch {
      return "";
    }
  }

  function formatPrice(evaluation) {
    const priceObj = evaluation && evaluation.price;
    if (priceObj === undefined || priceObj === null) return null;
    const rawVal = typeof priceObj === "object" ? priceObj.value : priceObj;
    const num = Number(rawVal);
    if (!Number.isFinite(num)) return typeof rawVal === "string" && rawVal ? rawVal : null;
    const currency = (typeof priceObj === "object" && (priceObj.currency || priceObj.unit)) || "NT$";
    return `${currency} ${num.toLocaleString("zh-TW")}`;
  }

  function extractNumericPrice(evaluation) {
    const priceObj = evaluation && evaluation.price;
    if (priceObj === undefined || priceObj === null) return 0;
    const rawVal = typeof priceObj === "object" ? priceObj.value : priceObj;
    const num = Number(rawVal);
    return Number.isFinite(num) ? num : 0;
  }

  function extractOptionPreviewPath(opt) {
    if (!opt || typeof opt !== "object") return "";
    const keys = ["preview", "preview_path", "preview_image", "thumbnail", "thumbnail_path", "image", "image_path", "swatch"];
    for (const k of keys) {
      if (typeof opt[k] === "string" && opt[k].trim()) return opt[k].trim();
    }
    return "";
  }

  function resolveStatusInfo(result) {
    if (!result) return STATUS_MAP.unsubmitted;
    const raw = String(result.status || "").trim().toLowerCase();
    if (STATUS_MAP[raw]) return STATUS_MAP[raw];
    if (raw.includes("套用") || raw.includes("apply")) return STATUS_MAP.applied;
    if (raw.includes("確認") || raw.includes("confirm")) return STATUS_MAP.confirmed;
    if (raw.includes("選定") || raw.includes("submit") || raw.includes("select")) return STATUS_MAP.submitted;
    return {
      label: result.status ? String(result.status) : "業主選定",
      tone: "info",
      step: 1,
      desc: "已接收主機回傳之選配結果狀態。"
    };
  }

  function translateHttpError(status, context) {
    if (status === 401) {
      return "業主短碼錯誤或已停用，請向建築師確認最新的 5 碼-5 碼短碼（例如 ABCDE-12345）。";
    }
    if (status === 404) {
      if (context === "pack") return "目前尚未發佈可用的材質選配方案，請稍後再試或聯繫建築師確認。";
      return "主機查無對應資料（404）。";
    }
    if (status === 409) {
      return "此方案的選配結果已經送出過；每個方案僅能送出一次，無法重複提交。";
    }
    if (status === 429) {
      return "嘗試次數過多（同來源 10 分鐘內錯誤達 20 次），已被暫時封鎖，請稍候 10 分鐘後再試。";
    }
    if (status >= 500) {
      return `材質選配主機發生內部錯誤（HTTP ${status}），請聯繫系統管理員。`;
    }
    return `連線主機失敗（HTTP ${status}），請確認設定後再試。`;
  }

  function translateNetworkError() {
    const loc = window.location;
    const isLocal = loc.hostname === "localhost" || loc.hostname === "127.0.0.1" || loc.protocol === "file:";
    if (isLocal) {
      return "無法連線至材質選配主機：主機 CORS 安全設定僅允許正式網站 https://dadajin666.github.io 來源，本機預覽被瀏覽器阻擋屬正常現象；請於 GitHub Pages 正式網址測試，或確認主機服務狀態。";
    }
    return "無法連線至材質選配主機，請確認主機網址是否正確（須含 https://）、網路是否正常，以及主機服務是否運作中。";
  }

  function revokeBlobs() {
    state.blobUrls.forEach(url => {
      try { URL.revokeObjectURL(url); } catch {}
    });
    state.blobUrls = [];
  }

  // 從網址參數安全讀取 matopt_host 與 code，讀取後立即以 history.replaceState 移除
  function ingestUrlParams() {
    let params;
    try {
      params = new URLSearchParams(window.location.search);
    } catch {
      return false;
    }

    const urlHost = params.get("matopt_host");
    const urlCode = params.get("code");
    let hasSensitiveParam = false;

    if (urlHost !== null) {
      hasSensitiveParam = true;
      const cleanHost = normalizeHost(urlHost);
      if (cleanHost) {
        state.host = cleanHost;
        safeStorageSet(STORAGE_HOST, cleanHost);
      }
    }
    if (urlCode !== null) {
      hasSensitiveParam = true;
      const cleanCode = normalizeCode(urlCode);
      if (cleanCode) {
        state.code = cleanCode;
        safeStorageSet(STORAGE_CODE, cleanCode);
      }
    }

    if (hasSensitiveParam) {
      params.delete("matopt_host");
      params.delete("code");
      const remaining = params.toString();
      const cleanedUrl = window.location.pathname + (remaining ? `?${remaining}` : "") + window.location.hash;
      try {
        window.history.replaceState(window.history.state, "", cleanedUrl);
      } catch {}
    }

    return Boolean(urlHost || urlCode);
  }

  function loadStoredCredentials() {
    if (!state.host) state.host = normalizeHost(safeStorageGet(STORAGE_HOST));
    if (!state.code) state.code = normalizeCode(safeStorageGet(STORAGE_CODE));
    state.userName = safeStorageGet(STORAGE_USER);
    const savedRole = Number(safeStorageGet(STORAGE_ROLE));
    if (Number.isInteger(savedRole) && savedRole >= 0 && savedRole < ROLES.length) {
      state.selectedRoleIdx = savedRole;
    }
  }

  // 注入符合 RevitSync Hub 曜石黑 × 純白建築設計系統的獨立樣式
  function injectStyles() {
    if (document.getElementById("matoptStyles")) return;
    const style = document.createElement("style");
    style.id = "matoptStyles";
    style.textContent = `
      /* ================= RIGHT-SIDE NON-BLOCKING LOGIN DOCK (NEVER COVERS CAROUSEL) ================= */
      .mo-dock{
        position:fixed;
        top:74px;right:18px;bottom:18px;
        width:min(388px,92vw);
        z-index:220;
        background:#ffffff;color:#0f1115;
        border-radius:18px;overflow:hidden;
        border:1px solid rgba(255,255,255,.22);
        box-shadow:0 28px 72px rgba(0,0,0,.52);
        display:flex;flex-direction:column;
        font-family:Figtree,"PingFang TC","Microsoft JhengHei",sans-serif;
        animation:moDockIn .28s cubic-bezier(.16,1,.3,1);
      }
      @keyframes moDockIn{from{opacity:0;transform:translateX(24px)}to{opacity:1;transform:none}}
      .mo-dock .mo-head{padding:14px 18px}
      .mo-dock .mo-head h2{font-size:16.5px}
      .mo-dock .mo-body{padding:14px 18px;gap:12px}
      .mo-dock .mo-role-grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:7px}
      .mo-dock .mo-role-btn{padding:8px 11px;border-radius:9px}
      .mo-dock .mo-role-btn strong{font-size:13px;white-space:nowrap}
      .mo-dock .mo-role-btn .mo-role-en,.mo-dock .mo-role-btn span.mo-role-hint{display:none}
      .mo-dock .mo-field-grid{grid-template-columns:1fr;gap:9px}
      .mo-dock .mo-field input{padding:8px 11px;font-size:13px}
      .mo-dock .mo-card{padding:12px 14px;gap:10px}
      .mo-dock .mo-foot{padding:12px 18px;flex-direction:column;align-items:stretch;gap:6px}
      .mo-dock .mo-foot .mo-btn-row{width:100%;justify-content:space-between}
      .mo-dock .mo-foot .mo-btn-primary{flex:1}
      .mo-dock-active-desc{font-size:12.5px;color:#4a4f5a;background:#f5f6f8;border:1px solid #e3e6ec;border-radius:10px;padding:10px 12px;line-height:1.5;margin:0}
      body.mo-dock-open #matoptFabBtn{opacity:0;pointer-events:none}
      @media(max-width:1024px){
        body.mo-dock-open .p-roles-head-band,
        body.mo-dock-open .p-roles-grid-band{padding-right:clamp(16px,4vw,64px)!important}
        body.mo-dock-open .p-car-card{width:min(490px,80vw)!important}
        .mo-dock{top:auto;bottom:14px;right:14px;left:14px;width:auto;max-height:72dvh}
      }

      /* ================= MATOPT STUDIO MODAL (OBSIDIAN × GALLERY WHITE) ================= */
      .mo-backdrop[hidden]{display:none!important}
      .mo-backdrop{
        position:fixed;inset:0;z-index:260;
        background:rgba(8,10,14,.74);
        backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);
        display:flex;align-items:center;justify-content:center;
        padding:20px;overflow-y:auto;
        font-family:Figtree,"PingFang TC","Microsoft JhengHei",sans-serif;
      }
      .mo-modal{
        width:min(680px,95vw);max-height:92dvh;
        background:#ffffff;color:#0f1115;
        border-radius:16px;overflow:hidden;
        border:1px solid rgba(255,255,255,.16);
        box-shadow:0 32px 84px rgba(0,0,0,.52);
        display:flex;flex-direction:column;
        animation:moModalIn .24s cubic-bezier(.16,1,.3,1);
      }
      .mo-modal.mo-modal-wide{width:min(1100px,96vw)}
      @keyframes moModalIn{from{opacity:0;transform:translateY(-12px) scale(.985)}to{opacity:1;transform:none}}

      .mo-head{
        background:#0a0b0e;color:#ffffff;
        padding:20px 26px;
        display:flex;align-items:center;justify-content:space-between;gap:16px;
        border-bottom:1px solid rgba(255,255,255,.12);
        flex:none;
      }
      .mo-head-brand{display:flex;flex-direction:column;gap:4px;min-width:0}
      .mo-wordmark{font-size:11.5px;font-weight:700;letter-spacing:.26em;text-transform:uppercase;color:rgba(255,255,255,.68)}
      .mo-head h2{margin:0;font-size:20px;font-weight:500;letter-spacing:-.02em;color:#ffffff}
      .mo-head-actions{display:flex;align-items:center;gap:8px;flex:none}
      .mo-close-btn{
        width:36px;height:36px;padding:0;border-radius:50%;
        border:1px solid rgba(255,255,255,.28);background:rgba(255,255,255,.06);
        color:#ffffff;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;
        transition:background .16s ease,color .16s ease;
      }
      .mo-close-btn:hover{background:#ffffff;color:#0a0b0e;border-color:#ffffff}
      .mo-close-btn svg{width:16px;height:16px}

      .mo-body{padding:24px 26px;overflow-y:auto;display:flex;flex-direction:column;gap:20px;background:#ffffff}
      .mo-section-label{font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#5b606b;margin:0 0 10px}

      .mo-role-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
      .mo-role-btn{
        border:1px solid #dfe3ea;background:#f8f9fb;color:#0f1115;
        border-radius:12px;padding:13px 15px;text-align:left;cursor:pointer;
        display:flex;flex-direction:column;gap:4px;
        transition:border-color .16s ease,background .16s ease,transform .15s ease;
      }
      .mo-role-btn:hover{border-color:#0f1115;background:#ffffff}
      .mo-role-btn.active{background:#0f1115;border-color:#0f1115;color:#ffffff}
      .mo-role-top{display:flex;align-items:center;justify-content:space-between;gap:8px}
      .mo-role-btn strong{font-size:15px;font-weight:600}
      .mo-role-en{font-size:11px;letter-spacing:.12em;text-transform:uppercase;opacity:.72}
      .mo-role-btn span.mo-role-hint{font-size:12px;color:#5b606b;line-height:1.45}
      .mo-role-btn.active span.mo-role-hint{color:rgba(255,255,255,.78)}

      .mo-card{
        background:#f5f6f8;border:1px solid #e3e6ec;border-radius:12px;
        padding:18px 20px;display:flex;flex-direction:column;gap:14px;
      }
      .mo-field-grid{display:grid;grid-template-columns:1.25fr 1fr;gap:12px}
      .mo-field{display:flex;flex-direction:column;gap:6px}
      .mo-field label{font-size:12.5px;font-weight:600;color:#1f242e}
      .mo-field input{
        width:100%;padding:10px 12px;border-radius:8px;
        border:1px solid #cfd5df;background:#ffffff;color:#0f1115;
        font-size:13.5px;font-family:inherit;outline:none;
        transition:border-color .15s ease,box-shadow .15s ease;
      }
      .mo-field input:focus{border-color:#0f1115;box-shadow:0 0 0 3px rgba(15,17,21,.1)}
      .mo-field input.mo-code-input{font-family:var(--font-mono,Consolas,monospace);letter-spacing:.08em;text-transform:uppercase;font-weight:600}
      .mo-helper{font-size:12px;color:#5b606b;line-height:1.5;margin:0}

      .mo-alert{
        border-radius:10px;padding:12px 14px;font-size:13px;line-height:1.55;
        border:1px solid transparent;
      }
      .mo-alert-error{background:#fef2f2;border-color:#fecaca;color:#991b1b}
      .mo-alert-info{background:#f0f4ff;border-color:#c7d7fe;color:#1e3a8a}
      .mo-alert-success{background:#ecfdf5;border-color:#a7f3d0;color:#065f46}

      .mo-foot{
        padding:16px 26px;background:#f5f6f8;border-top:1px solid #e3e6ec;
        display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
        flex:none;
      }
      .mo-btn-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
      .mo-btn{
        border-radius:8px;padding:10px 18px;font-size:13.5px;font-weight:600;
        cursor:pointer;font-family:inherit;border:1px solid #cfd5df;
        background:#ffffff;color:#0f1115;
        display:inline-flex;align-items:center;justify-content:center;gap:8px;
        transition:background .15s ease,border-color .15s ease,color .15s ease,opacity .15s ease;
      }
      .mo-btn:hover:not(:disabled){background:#eef0f4;border-color:#0f1115}
      .mo-btn:disabled{opacity:.5;cursor:not-allowed}
      .mo-btn-primary{background:#0f1115;border-color:#0f1115;color:#ffffff}
      .mo-btn-primary:hover:not(:disabled){background:#272b35;border-color:#272b35;color:#ffffff}
      .mo-btn-ghost{background:transparent;border-color:transparent;color:#525763;padding-inline:10px}
      .mo-btn-ghost:hover:not(:disabled){background:#e7eaf0;color:#0f1115;border-color:transparent}
      .mo-btn-dark-glass{
        background:rgba(255,255,255,.1);border:1px solid rgba(255,255,255,.32);color:#ffffff;
        padding:8px 14px;border-radius:999px;font-size:12.5px;font-weight:600;cursor:pointer;
        display:inline-flex;align-items:center;gap:7px;transition:background .16s ease,color .16s ease;
      }
      .mo-btn-dark-glass:hover{background:#ffffff;color:#0a0b0e;border-color:#ffffff}
      .mo-btn-dark-glass svg{width:15px;height:15px}

      /* 材質選配中心專用版面 */
      .mo-status-bar{
        display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap;
        background:#0a0b0e;color:#ffffff;border-radius:14px;padding:18px 22px;
      }
      .mo-status-left{display:flex;flex-direction:column;gap:6px}
      .mo-status-pill{
        display:inline-flex;align-items:center;gap:7px;align-self:flex-start;
        padding:4px 12px;border-radius:999px;font-size:12px;font-weight:700;letter-spacing:.04em;
      }
      .mo-tone-neutral{background:rgba(255,255,255,.14);color:#ffffff}
      .mo-tone-info{background:#1d4ed8;color:#ffffff}
      .mo-tone-warn{background:#b45309;color:#ffffff}
      .mo-tone-success{background:#047857;color:#ffffff}
      .mo-status-meta{font-size:12px;color:rgba(255,255,255,.72)}

      .mo-steps{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .mo-step{
        font-size:12px;padding:5px 11px;border-radius:999px;
        border:1px solid rgba(255,255,255,.16);color:rgba(255,255,255,.5);
      }
      .mo-step.done{background:rgba(255,255,255,.14);color:#ffffff;border-color:rgba(255,255,255,.32)}
      .mo-step.current{background:#ffffff;color:#0a0b0e;border-color:#ffffff;font-weight:700}

      .mo-toolbar{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
      .mo-room-tabs{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .mo-room-tab{
        border:1px solid #d5dae3;background:#ffffff;color:#4a4f5a;
        padding:6px 13px;border-radius:999px;font-size:12.5px;font-weight:500;cursor:pointer;
      }
      .mo-room-tab.active{background:#0f1115;color:#ffffff;border-color:#0f1115;font-weight:600}

      .mo-furniture-list{display:flex;flex-direction:column;gap:18px}
      .mo-furn-card{
        border:1px solid #e3e6ec;border-radius:14px;background:#ffffff;overflow:hidden;
      }
      .mo-furn-head{
        padding:14px 18px;background:#f5f6f8;border-bottom:1px solid #e3e6ec;
        display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;
      }
      .mo-furn-head h3{margin:0;font-size:16px;font-weight:600;color:#0f1115}
      .mo-furn-sub{font-size:12px;color:#5b606b}
      .mo-opt-grid{
        padding:16px 18px;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;
      }
      .mo-opt-card{
        border:1.5px solid #e3e6ec;border-radius:12px;background:#ffffff;color:#0f1115;
        padding:14px;text-align:left;cursor:pointer;
        display:flex;flex-direction:column;gap:8px;
        transition:border-color .16s ease,box-shadow .16s ease,transform .15s ease;
      }
      .mo-opt-card:hover:not(:disabled){border-color:#0f1115;transform:translateY(-1px)}
      .mo-opt-card.selected{
        border-color:#0f1115;background:#f8f9fb;
        box-shadow:0 0 0 2px rgba(15,17,21,.12);
      }
      .mo-opt-card:disabled{cursor:default;opacity:.78}
      .mo-opt-card.selected:disabled{opacity:1}
      .mo-opt-thumb{
        width:100%;aspect-ratio:16/10;border-radius:8px;object-fit:cover;
        background:#eceff4;border:1px solid #e3e6ec;display:block;
      }
      .mo-opt-top{display:flex;align-items:flex-start;justify-content:space-between;gap:8px}
      .mo-opt-label{font-size:14.5px;font-weight:600;color:#0f1115}
      .mo-opt-check{
        width:18px;height:18px;border-radius:50%;border:1.5px solid #9aa1ae;
        flex:none;display:inline-flex;align-items:center;justify-content:center;font-size:11px;
      }
      .mo-opt-card.selected .mo-opt-check{background:#0f1115;border-color:#0f1115;color:#ffffff}
      .mo-opt-price{font-size:15px;font-weight:700;color:#0f1115;font-variant-numeric:tabular-nums}
      .mo-opt-price small{font-size:11px;font-weight:500;color:#6c727f;margin-left:5px}
      .mo-opt-assign{font-size:11.5px;color:#525763;line-height:1.45;background:#f1f3f6;border-radius:6px;padding:7px 9px;word-break:break-word}
      .mo-opt-id{font-size:11px;color:#7a8190;font-family:var(--font-mono,Consolas,monospace)}

      /* 懸浮快捷入口按鈕（左下角曜石黑精品膠囊，絕不遮擋右下 VR 控制或左下 Hero 文字） */
      .mo-fab{
        position:fixed;right:20px;bottom:20px;z-index:140;
        border:1px solid rgba(255,255,255,.28);
        background:rgba(10,11,14,.86);color:#ffffff;
        backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);
        padding:10px 16px;border-radius:999px;
        font-family:Figtree,"PingFang TC","Microsoft JhengHei",sans-serif;
        font-size:13px;font-weight:600;letter-spacing:.03em;
        display:inline-flex;align-items:center;gap:8px;cursor:pointer;
        box-shadow:0 12px 32px rgba(0,0,0,.32);
        transition:background .18s ease,color .18s ease,transform .18s ease;
      }
      .mo-fab:hover{background:#ffffff;color:#0a0b0e;border-color:#0a0b0e;transform:translateY(-2px)}
      .mo-fab svg{width:16px;height:16px;flex:none}
      .mo-fab-dot{width:8px;height:8px;border-radius:50%;background:#10b981;flex:none}
      #entry:not([hidden]) ~ #matoptFabBtn{bottom:98px;right:24px}

      @media(max-width:720px){
        .mo-role-grid,.mo-field-grid{grid-template-columns:1fr}
        .mo-head,.mo-body,.mo-foot{padding-inline:16px}
        .mo-fab{right:12px;bottom:12px;padding:8px 13px;font-size:12px}
      }
    `;
    document.head.appendChild(style);
  }

  // 建立獨立掛載容器（完全不更動既有 DOM 結構）
  function ensureContainers() {
    let root = document.getElementById("matoptRoot");
    if (!root) {
      root = document.createElement("div");
      root.id = "matoptRoot";
      document.body.appendChild(root);
    }
    return root;
  }

  function renderFab() {
    let fab = document.getElementById("matoptFabBtn");
    if (!fab) {
      fab = document.createElement("button");
      fab.type = "button";
      fab.id = "matoptFabBtn";
      fab.className = "mo-fab";
      fab.setAttribute("aria-label", "開啟材質選配與業主短碼驗證");
      fab.addEventListener("click", () => {
        if (state.host && isValidCode(state.code) && state.pack) {
          openMatOptStudio();
        } else {
          openGateModal(null, 0);
        }
      });
      document.body.appendChild(fab);
    }
    const connected = Boolean(state.host && isValidCode(state.code));
    fab.innerHTML = `
      ${connected ? '<span class="mo-fab-dot" aria-hidden="true"></span>' : ""}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
        <path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="M3 13l9 5 9-5"/><path d="M3 18l9 5 9-5"/>
      </svg>
      <span>${connected ? "材質選配方案" : "業主短碼 / 選材"}</span>
    `;
  }

  // 安全 API 請求：僅攜帶 X-MatOpt-Client（絕不使用建築師主機密碼）
  async function apiRequest(path, options = {}) {
    const host = normalizeHost(state.host);
    const code = normalizeCode(state.code);
    if (!host) throw new Error("請輸入正確的材質選配主機網址（例如 https://your-host.example.com）。");
    if (!isValidCode(code)) throw new Error("業主短碼格式錯誤，須為 5 碼-5 碼（例如 ABCDE-12345）。");

    const headers = { "X-MatOpt-Client": code };
    if (options.jsonBody !== undefined) {
      headers["Content-Type"] = "application/json";
    }

    let res;
    try {
      res = await fetch(`${host}${path}`, {
        method: options.method || "GET",
        mode: "cors",
        headers,
        body: options.jsonBody !== undefined ? JSON.stringify(options.jsonBody) : undefined
      });
    } catch {
      throw new Error(translateNetworkError());
    }

    return res;
  }

  async function fetchPackAndResult() {
    state.loading = true;
    state.errorMsg = "";
    state.noticeMsg = "";
    revokeBlobs();

    try {
      const packRes = await apiRequest("/client/pack");
      if (!packRes.ok) {
        throw new Error(translateHttpError(packRes.status, "pack"));
      }
      const packData = await packRes.json();
      state.pack = packData;

      const resultRes = await apiRequest("/client/result");
      if (resultRes.status === 404) {
        state.result = null;
      } else if (!resultRes.ok) {
        throw new Error(translateHttpError(resultRes.status, "result"));
      } else {
        state.result = await resultRes.json();
      }

      // 初始化選配草稿（若已有送出結果則同步既有結果）
      state.draftSelections = {};
      if (state.result && Array.isArray(state.result.selections)) {
        state.result.selections.forEach(sel => {
          if (sel && sel.furniture_id && sel.option_id) {
            state.draftSelections[sel.furniture_id] = {
              option_id: sel.option_id,
              choice_type: sel.choice_type || "selected"
            };
          }
        });
      }

      state.gateUnlocked = true;
      state.roomFilter = "ALL";
      safeStorageSet(STORAGE_HOST, normalizeHost(state.host));
      safeStorageSet(STORAGE_CODE, normalizeCode(state.code));
      safeStorageSet(STORAGE_ROLE, "0");
      renderFab();
      return true;
    } catch (err) {
      state.errorMsg = err && err.message ? err.message : "讀取材質選配方案時發生未知錯誤。";
      return false;
    } finally {
      state.loading = false;
    }
  }

  async function submitSelections() {
    if (!state.pack || state.result) return;
    const furnitureList = Array.isArray(state.pack.furniture) ? state.pack.furniture : [];
    const missing = furnitureList.filter(f => !state.draftSelections[f.furniture_id]);
    if (missing.length > 0) {
      state.errorMsg = `尚有 ${missing.length} 件家具未選擇方案（例如：${missing[0].name || missing[0].furniture_id}），請全數選取後再送出。`;
      renderStudioModal();
      return;
    }

    const confirmed = window.confirm(
      `確定要送出這份材質選配結果嗎？\n\n共 ${furnitureList.length} 件家具方案。提醒：每個方案僅能送出一次，送出後將鎖定並轉交建築師確認。`
    );
    if (!confirmed) return;

    state.submitting = true;
    state.errorMsg = "";
    state.noticeMsg = "";
    renderStudioModal();

    const payload = {
      pack_id: state.pack.pack_id || "",
      status: "submitted",
      submitted_at: new Date().toISOString(),
      selections: furnitureList.map(f => ({
        furniture_id: f.furniture_id,
        option_id: state.draftSelections[f.furniture_id].option_id,
        choice_type: state.draftSelections[f.furniture_id].choice_type || "selected"
      }))
    };

    try {
      const res = await apiRequest("/client/result", {
        method: "POST",
        jsonBody: payload
      });

      if (res.status === 409) {
        state.errorMsg = translateHttpError(409, "submit");
        await fetchPackAndResult();
        renderStudioModal();
        return;
      }
      if (!res.ok) {
        throw new Error(translateHttpError(res.status, "submit"));
      }

      let savedResult = payload;
      try {
        const parsed = await res.json();
        if (parsed && typeof parsed === "object") savedResult = parsed;
      } catch {}

      state.result = savedResult;
      state.noticeMsg = "已成功送出業主選配結果！狀態已更新為「業主選定」，後續將由建築師確認。";
    } catch (err) {
      state.errorMsg = err && err.message ? err.message : "送出結果失敗，請稍後再試。";
    } finally {
      state.submitting = false;
      renderStudioModal();
    }
  }

  // 安全載入方案資料夾內的預覽貼圖（GET /client/pack/file?path=...，帶 X-MatOpt-Client 標頭）
  async function loadOptionThumbnails(container) {
    const imgs = container.querySelectorAll("img[data-mo-file]");
    for (const img of imgs) {
      const relPath = img.getAttribute("data-mo-file");
      if (!relPath) continue;
      try {
        const res = await apiRequest(`/client/pack/file?path=${encodeURIComponent(relPath)}`);
        if (!res.ok) {
          img.hidden = true;
          continue;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        state.blobUrls.push(url);
        img.src = url;
        img.hidden = false;
      } catch {
        img.hidden = true;
      }
    }
  }

  function closeAllModals(userDismissed = false) {
    const root = ensureContainers();
    root.innerHTML = "";
    state.gateOpen = false;
    state.studioOpen = false;
    state.pendingTarget = null;
    if (userDismissed) state.userDismissedDock = true;
    document.body.classList.remove("mo-dock-open");
  }

  function replayPendingAction(overrideRoleIdx) {
    const target = state.pendingTarget;
    state.pendingTarget = null;
    closeAllModals(false);
    state.gateUnlocked = true;

    if (target && document.body.contains(target)) {
      state.replayingAction = true;
      try {
        const clickedRoleCard = target.closest("[data-enter-role],[data-dd-role]");
        if (!clickedRoleCard && typeof overrideRoleIdx === "number" && (target.id === "pScrollToRoles" || target.id === "pJumpRolesTop")) {
          const card = document.querySelector(`[data-enter-role="${overrideRoleIdx}"]`);
          if (card) {
            card.click();
            return;
          }
        }
        target.click();
      } finally {
        setTimeout(() => { state.replayingAction = false; }, 0);
      }
    } else if (typeof overrideRoleIdx === "number") {
      state.replayingAction = true;
      try {
        const card = document.querySelector(`[data-enter-role="${overrideRoleIdx}"]`);
        if (card) card.click();
      } finally {
        setTimeout(() => { state.replayingAction = false; }, 0);
      }
    }
  }

  // ================= 面板 1：右側不遮擋停靠登入與業主短碼驗證面板 =================
  function openGateModal(pendingTarget, preselectedRoleIdx, opts = {}) {
    state.pendingTarget = pendingTarget || null;
    state.gateOpen = true;
    state.studioOpen = false;
    if (!opts.preserveErrors) {
      state.errorMsg = "";
      state.noticeMsg = "";
    }
    if (typeof preselectedRoleIdx === "number" && preselectedRoleIdx >= 0 && preselectedRoleIdx < ROLES.length) {
      state.selectedRoleIdx = preselectedRoleIdx;
    }
    if (!opts.fromCarousel) {
      window.dispatchEvent(new CustomEvent("revitsync:set-carousel-role", { detail: { roleIdx: state.selectedRoleIdx } }));
    }
    document.body.classList.add("mo-dock-open");
    renderGateModal();
  }

  function renderGateModal() {
    const root = ensureContainers();
    const activeRole = ROLES[state.selectedRoleIdx] || ROLES[0];
    const isOwner = activeRole.needsClientCode;

    root.innerHTML = `
      <aside class="mo-dock" id="moGateBackdrop" role="dialog" aria-modal="false" aria-label="使用者身分與登入驗證">
        <div class="mo-head">
          <div class="mo-head-brand">
            <span class="mo-wordmark">REVITSYNC HUB · SIGN IN</span>
            <h2>使用者登入與驗證</h2>
          </div>
          <div class="mo-head-actions">
            <button type="button" class="mo-close-btn" id="moGateClose" aria-label="收合右側登入面板">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
            </button>
          </div>
        </div>

        <form id="moGateForm" class="mo-body" novalidate>
          <div>
            <p class="mo-section-label">1. 目前選取角色（與左側輪轉連動）</p>
            <div class="mo-role-grid">
              ${ROLES.map(r => `
                <button type="button" class="mo-role-btn${r.idx === state.selectedRoleIdx ? " active" : ""}" data-mo-role="${r.idx}">
                  <div class="mo-role-top">
                    <strong>${esc(r.name)}</strong>
                    <span class="mo-role-en">${esc(r.en)}</span>
                  </div>
                </button>
              `).join("")}
            </div>
          </div>

          <div class="mo-card">
            <p class="mo-section-label" style="margin-bottom:0">${isOwner ? "2. 業主材質選配連線（業主短碼）" : "2. 帳號與密碼登入"}</p>

            ${isOwner ? `
              <div class="mo-field-grid">
                <div class="mo-field">
                  <label for="moHostInput">材質選配主機網址</label>
                  <input type="url" id="moHostInput" autocomplete="url" placeholder="https://your-matopt-host.example.com" value="${esc(state.host)}" required />
                </div>
                <div class="mo-field">
                  <label for="moCodeInput">業主短碼（存取密碼）</label>
                  <input type="text" id="moCodeInput" class="mo-code-input" maxlength="11" autocomplete="off" spellcheck="false" placeholder="ABCDE-12345" value="${esc(state.code)}" required />
                </div>
              </div>
              <p class="mo-helper">
                請輸入組員提供之 <strong>5 碼-5 碼</strong>業主短碼（不分大小寫）。網址與短碼僅保存於本機瀏覽器 <code>localStorage</code>。
              </p>
            ` : `
              <div class="mo-field-grid">
                <div class="mo-field">
                  <label for="moUserInput">使用者帳號 / 名稱</label>
                  <input type="text" id="moUserInput" placeholder="例如：${esc(activeRole.name)}代表" value="${esc(state.userName)}" />
                </div>
                <div class="mo-field">
                  <label for="moTeamPinInput">登入密碼（選填）</label>
                  <input type="password" id="moTeamPinInput" autocomplete="off" placeholder="本機檢視可留空直接進入" value="${esc(state.teamPin)}" />
                </div>
              </div>
              <p class="mo-helper">
                安全原則：材質選配主機管理密碼僅供建築師 Revit 插件使用，本網頁不會要求也不會儲存主機密碼。
              </p>
            `}
          </div>

          ${state.errorMsg ? `<div class="mo-alert mo-alert-error" role="alert">${esc(state.errorMsg)}</div>` : ""}
          ${state.noticeMsg ? `<div class="mo-alert mo-alert-info" role="status">${esc(state.noticeMsg)}</div>` : ""}
        </form>

        <div class="mo-foot">
          <div class="mo-btn-row">
            <button type="button" class="mo-btn" id="moGateCancel">← 上一步</button>
            <button type="submit" form="moGateForm" class="mo-btn mo-btn-primary" id="moGateSubmit" ${state.loading ? "disabled" : ""}>
              ${state.loading ? "連線驗證中..." : (isOwner ? "驗證短碼並選材" : `以${esc(activeRole.name)}登入`)}
            </button>
          </div>
          <div class="mo-btn-row">
            ${isOwner ? `<button type="button" class="mo-btn mo-btn-ghost" id="moSkipGate" style="width:100%">略過短碼，直接進入展示空間</button>` : ""}
            ${isOwner && (state.host || state.code) ? `<button type="button" class="mo-btn mo-btn-ghost" id="moClearCreds" style="width:100%">清除已儲存短碼</button>` : ""}
          </div>
        </div>
      </aside>
    `;

    const closeBtn = document.getElementById("moGateClose");
    const cancelBtn = document.getElementById("moGateCancel");
    const form = document.getElementById("moGateForm");

    closeBtn.addEventListener("click", () => closeAllModals(true));
    cancelBtn.addEventListener("click", () => closeAllModals(true));

    function stashDraftInputs() {
      const hostEl = document.getElementById("moHostInput");
      const codeEl = document.getElementById("moCodeInput");
      const userEl = document.getElementById("moUserInput");
      const pinEl = document.getElementById("moTeamPinInput");
      if (hostEl) state.host = hostEl.value.trim();
      if (codeEl) state.code = normalizeCode(codeEl.value);
      if (userEl) state.userName = userEl.value.trim();
      if (pinEl) state.teamPin = pinEl.value;
    }

    root.querySelectorAll("[data-mo-role]").forEach(btn => {
      btn.addEventListener("click", () => {
        stashDraftInputs();
        state.selectedRoleIdx = Number(btn.dataset.moRole);
        state.errorMsg = "";
        window.dispatchEvent(new CustomEvent("revitsync:set-carousel-role", { detail: { roleIdx: state.selectedRoleIdx } }));
        renderGateModal();
      });
    });

    const codeInput = document.getElementById("moCodeInput");
    if (codeInput) {
      codeInput.addEventListener("input", () => {
        const raw = codeInput.value.toUpperCase().replace(/[^A-Z0-9-]/g, "");
        if (raw.length === 10 && !raw.includes("-")) {
          codeInput.value = `${raw.slice(0, 5)}-${raw.slice(5)}`;
        } else {
          codeInput.value = raw;
        }
      });
    }

    const clearBtn = document.getElementById("moClearCreds");
    if (clearBtn) {
      clearBtn.addEventListener("click", () => {
        state.host = "";
        state.code = "";
        state.pack = null;
        state.result = null;
        safeStorageSet(STORAGE_HOST, "");
        safeStorageSet(STORAGE_CODE, "");
        renderFab();
        state.noticeMsg = "已清除此瀏覽器儲存的主機網址與業主短碼。";
        renderGateModal();
      });
    }

    const skipBtn = document.getElementById("moSkipGate");
    if (skipBtn) {
      skipBtn.addEventListener("click", () => {
        safeStorageSet(STORAGE_ROLE, String(state.selectedRoleIdx));
        replayPendingAction(state.selectedRoleIdx);
      });
    }

    form.addEventListener("submit", async e => {
      e.preventDefault();
      state.errorMsg = "";
      state.noticeMsg = "";

      if (isOwner) {
        const rawHost = document.getElementById("moHostInput")?.value || "";
        const rawCode = document.getElementById("moCodeInput")?.value || "";
        const cleanHost = normalizeHost(rawHost);
        const cleanCode = normalizeCode(rawCode);

        state.host = cleanHost || rawHost.trim();
        state.code = cleanCode;

        if (!cleanHost) {
          state.errorMsg = "請輸入正確的材質選配主機網址（例如 https://your-host.example.com）。";
          renderGateModal();
          return;
        }
        if (!isValidCode(cleanCode)) {
          state.errorMsg = "業主短碼格式錯誤，請輸入 5 碼-5 碼格式（例如 ABCDE-12345）。";
          renderGateModal();
          return;
        }

        state.host = cleanHost;
        state.code = cleanCode;
        safeStorageSet(STORAGE_HOST, cleanHost);
        safeStorageSet(STORAGE_CODE, cleanCode);
        renderGateModal();

        const ok = await fetchPackAndResult();
        if (ok) {
          openMatOptStudio();
        } else {
          renderGateModal();
        }
      } else {
        const userVal = (document.getElementById("moUserInput")?.value || "").trim();
        state.userName = userVal;
        safeStorageSet(STORAGE_USER, userVal);
        safeStorageSet(STORAGE_ROLE, String(state.selectedRoleIdx));
        const actorInput = document.getElementById("actorNameInput");
        if (actorInput && userVal) {
          actorInput.value = userVal;
          actorInput.dispatchEvent(new Event("input", { bubbles: true }));
        }
        replayPendingAction(state.selectedRoleIdx);
      }
    });
  }

  // ================= 彈窗 2：業主材質選配中心（方案檢視、送出狀態、即時 3D 選材） =================
  function openMatOptStudio() {
    state.gateOpen = false;
    state.studioOpen = true;
    document.body.classList.remove("mo-dock-open");
    renderStudioModal();
  }

  function renderAssignments(assignments) {
    if (!assignments) return "";
    if (typeof assignments === "string") return esc(assignments);
    if (Array.isArray(assignments)) {
      if (!assignments.length) return "";
      return assignments.map(item => {
        if (typeof item === "string") return esc(item);
        if (item && typeof item === "object") {
          const part = item.slot || item.part || item.target || item.surface || item.key || "";
          const mat = item.material || item.material_name || item.value || item.name || "";
          if (part || mat) return `${esc(part)}${part && mat ? "：" : ""}${esc(mat)}`;
        }
        return esc(JSON.stringify(item));
      }).join(" · ");
    }
    if (typeof assignments === "object") {
      const entries = Object.entries(assignments);
      if (!entries.length) return "";
      return entries.map(([k, v]) => `${esc(k)}：${esc(typeof v === "object" ? JSON.stringify(v) : v)}`).join(" · ");
    }
    return "";
  }

  function renderStudioModal() {
    const root = ensureContainers();
    const pack = state.pack || {};
    const furnitureAll = Array.isArray(pack.furniture) ? pack.furniture : [];
    const rooms = ["ALL", ...Array.from(new Set(furnitureAll.map(f => f.room || "未分類空間")))];
    const filteredFurniture = state.roomFilter === "ALL"
      ? furnitureAll
      : furnitureAll.filter(f => (f.room || "未分類空間") === state.roomFilter);

    const statusInfo = resolveStatusInfo(state.result);
    const isLocked = Boolean(state.result);
    const ueUrl = computeUeUrl(state.host);

    let selectedCount = 0;
    let totalPrice = 0;
    let detectedCurrency = "NT$";
    furnitureAll.forEach(f => {
      const picked = state.draftSelections[f.furniture_id];
      if (picked && picked.option_id) {
        selectedCount++;
        const opt = (f.options || []).find(o => o.option_id === picked.option_id);
        if (opt && opt.evaluation) {
          totalPrice += extractNumericPrice(opt.evaluation);
          if (opt.evaluation.price && typeof opt.evaluation.price === "object" && opt.evaluation.price.currency) {
            detectedCurrency = opt.evaluation.price.currency;
          }
        }
      }
    });

    const stepLabels = ["尚未送出", "業主選定", "建築師確認", "已套用"];

    root.innerHTML = `
      <div class="mo-backdrop" id="moStudioBackdrop">
        <div class="mo-modal mo-modal-wide" role="dialog" aria-modal="true" aria-label="業主材質選配中心">
          <div class="mo-head">
            <div class="mo-head-brand">
              <span class="mo-wordmark">REVITSYNC HUB · MATERIAL OPTIONS</span>
              <h2>業主材質選配方案${pack.pack_id ? ` · ${esc(pack.pack_id)}` : ""}</h2>
            </div>
            <div class="mo-head-actions">
              ${ueUrl ? `
                <button type="button" class="mo-btn-dark-glass" id="moOpenUeBtn" title="開啟同主機 8443 埠 UE 即時 3D 選材畫面">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7">
                    <path d="M12 2 2 7v10l10 5 10-5V7z"/><path d="M2 7l10 5 10-5M12 12v10"/>
                  </svg>
                  <span>開啟即時 3D 選材</span>
                </button>
              ` : ""}
              <button type="button" class="mo-btn-dark-glass" id="moSwitchCodeBtn">更換短碼</button>
              <button type="button" class="mo-close-btn" id="moStudioClose" aria-label="關閉材質選配中心">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6 6 18"/></svg>
              </button>
            </div>
          </div>

          <div class="mo-body">
            <!-- 送出狀態與 4 階段進度條 -->
            <div class="mo-status-bar">
              <div class="mo-status-left">
                <span class="mo-status-pill mo-tone-${esc(statusInfo.tone)}">狀態：${esc(statusInfo.label)}</span>
                <div class="mo-status-meta">${esc(statusInfo.desc)}</div>
                <div class="mo-status-meta">
                  連線主機：<code>${esc(state.host)}</code> · 業主短碼：<code>${esc(state.code)}</code>
                  ${state.result && state.result.submitted_at ? ` · 送出時間：${esc(state.result.submitted_at)}` : ""}
                  ${state.result && state.result.result_id ? ` · 結果編號：${esc(state.result.result_id)}` : ""}
                </div>
              </div>
              <div class="mo-steps" aria-label="選配流程狀態">
                ${stepLabels.map((lbl, idx) => `
                  <span class="mo-step${idx === statusInfo.step ? " current" : idx < statusInfo.step ? " done" : ""}">${esc(lbl)}</span>
                `).join("")}
              </div>
            </div>

            ${state.errorMsg ? `<div class="mo-alert mo-alert-error" role="alert">${esc(state.errorMsg)}</div>` : ""}
            ${state.noticeMsg ? `<div class="mo-alert mo-alert-success" role="status">${esc(state.noticeMsg)}</div>` : ""}

            <div class="mo-toolbar">
              <div class="mo-room-tabs" role="tablist" aria-label="空間篩選">
                ${rooms.map(rm => `
                  <button type="button" class="mo-room-tab${state.roomFilter === rm ? " active" : ""}" data-mo-room="${esc(rm)}">
                    ${rm === "ALL" ? `全部空間 (${furnitureAll.length})` : esc(rm)}
                  </button>
                `).join("")}
              </div>
              <div class="mo-btn-row">
                <button type="button" class="mo-btn" id="moRefreshPackBtn" ${state.loading ? "disabled" : ""}>
                  ${state.loading ? "重新載入中..." : "重新同步主機方案"}
                </button>
              </div>
            </div>

            ${filteredFurniture.length ? `
              <div class="mo-furniture-list">
                ${filteredFurniture.map(furn => {
                  const picked = state.draftSelections[furn.furniture_id];
                  const opts = Array.isArray(furn.options) ? furn.options : [];
                  return `
                    <section class="mo-furn-card">
                      <div class="mo-furn-head">
                        <div>
                          <h3>${esc(furn.name || furn.furniture_id)}</h3>
                          <div class="mo-furn-sub">空間：${esc(furn.room || "未指定")} · 編號：<code>${esc(furn.furniture_id)}</code></div>
                        </div>
                        <span class="mo-furn-sub">${picked ? "已選定方案" : "尚未選擇"}</span>
                      </div>
                      <div class="mo-opt-grid">
                        ${opts.map(opt => {
                          const isSel = Boolean(picked && picked.option_id === opt.option_id);
                          const priceLabel = formatPrice(opt.evaluation);
                          const assignHtml = renderAssignments(opt.assignments);
                          const thumbPath = extractOptionPreviewPath(opt);
                          return `
                            <button type="button" class="mo-opt-card${isSel ? " selected" : ""}" data-mo-furn="${esc(furn.furniture_id)}" data-mo-opt="${esc(opt.option_id)}" ${isLocked ? "disabled" : ""}>
                              ${thumbPath ? `<img class="mo-opt-thumb" data-mo-file="${esc(thumbPath)}" alt="${esc(opt.label || opt.option_id)}" hidden />` : ""}
                              <div class="mo-opt-top">
                                <span class="mo-opt-label">${esc(opt.label || opt.option_id)}</span>
                                <span class="mo-opt-check" aria-hidden="true">${isSel ? "✓" : ""}</span>
                              </div>
                              <div class="mo-opt-price">
                                ${priceLabel ? `${esc(priceLabel)}<small>參考價</small>` : `<small style="margin-left:0">價格依現場報價</small>`}
                              </div>
                              ${assignHtml ? `<div class="mo-opt-assign">${assignHtml}</div>` : ""}
                              <div class="mo-opt-id">${esc(opt.option_id)}</div>
                            </button>
                          `;
                        }).join("")}
                      </div>
                    </section>
                  `;
                }).join("")}
              </div>
            ` : `
              <div class="mo-card">
                <p class="mo-helper">此方案目前沒有可顯示的家具項目，請點擊「重新同步主機方案」或聯繫建築師確認。</p>
              </div>
            `}
          </div>

          <div class="mo-foot">
            <div>
              <strong>已選進度：${selectedCount} / ${furnitureAll.length} 件家具</strong>
              ${totalPrice > 0 ? `<span class="mo-helper" style="margin-left:12px">預估總參考價：<strong>${esc(detectedCurrency)} ${totalPrice.toLocaleString("zh-TW")}</strong></span>` : ""}
            </div>
            <div class="mo-btn-row">
              <button type="button" class="mo-btn" id="moStudioBackBtn">← 上一步</button>
              <button type="button" class="mo-btn" id="moEnterHubBtn">進入 3D / VR 建築工作區</button>
              ${!isLocked ? `
                <button type="button" class="mo-btn mo-btn-primary" id="moSubmitResultBtn" ${state.submitting || furnitureAll.length === 0 ? "disabled" : ""}>
                  ${state.submitting ? "送出中..." : "確認送出業主選配結果"}
                </button>
              ` : `
                <button type="button" class="mo-btn mo-btn-primary" disabled>已送出（${esc(statusInfo.label)}）</button>
              `}
            </div>
          </div>
        </div>
      </div>
    `;

    const backdrop = document.getElementById("moStudioBackdrop");
    backdrop.addEventListener("click", e => { if (e.target === backdrop) closeAllModals(); });
    document.getElementById("moStudioClose").addEventListener("click", closeAllModals);

    const ueBtn = document.getElementById("moOpenUeBtn");
    if (ueBtn && ueUrl) {
      ueBtn.addEventListener("click", () => {
        window.open(ueUrl, "_blank", "noopener,noreferrer");
      });
    }

    document.getElementById("moSwitchCodeBtn").addEventListener("click", () => {
      openGateModal(state.pendingTarget, 0);
    });
    document.getElementById("moStudioBackBtn").addEventListener("click", () => {
      openGateModal(state.pendingTarget, 0);
    });

    document.getElementById("moRefreshPackBtn").addEventListener("click", async () => {
      renderStudioModal();
      await fetchPackAndResult();
      renderStudioModal();
    });

    document.getElementById("moEnterHubBtn").addEventListener("click", () => {
      replayPendingAction(0);
    });

    const submitBtn = document.getElementById("moSubmitResultBtn");
    if (submitBtn) {
      submitBtn.addEventListener("click", submitSelections);
    }

    root.querySelectorAll("[data-mo-room]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.roomFilter = btn.dataset.moRoom;
        renderStudioModal();
      });
    });

    if (!isLocked) {
      root.querySelectorAll("[data-mo-furn][data-mo-opt]").forEach(btn => {
        btn.addEventListener("click", () => {
          const furnId = btn.dataset.moFurn;
          const optId = btn.dataset.moOpt;
          state.draftSelections[furnId] = { option_id: optId, choice_type: "selected" };
          state.errorMsg = "";
          renderStudioModal();
        });
      });
    }

    loadOptionThumbnails(root);
  }

  // 攔截首頁「進行下一步動作」＋ 監聽 3D 輪轉視窗捲動與角色切換雙向同步
  function installEntryGateInterceptor() {
    // 1. 左側 3D 輪轉切換角色時，右側登入面板即時同步（不覆蓋已填寫內容）
    window.addEventListener("revitsync:carousel-change", e => {
      const idx = e && e.detail && typeof e.detail.roleIdx === "number" ? e.detail.roleIdx : null;
      if (idx === null || idx === state.selectedRoleIdx) return;
      const hostEl = document.getElementById("moHostInput");
      const codeEl = document.getElementById("moCodeInput");
      const userEl = document.getElementById("moUserInput");
      const pinEl = document.getElementById("moTeamPinInput");
      if (hostEl) state.host = hostEl.value.trim();
      if (codeEl) state.code = normalizeCode(codeEl.value);
      if (userEl) state.userName = userEl.value.trim();
      if (pinEl) state.teamPin = pinEl.value;
      state.selectedRoleIdx = idx;
      if (state.gateOpen) {
        state.errorMsg = "";
        renderGateModal();
      }
    });

    // 2. 偵測使用者從首頁 VR 畫面往下滑到 3D 輪轉視窗時，自動於右側滑入不遮擋的帳號密碼登入面板
    function attachRoleScrollSync() {
      const entry = document.getElementById("entry");
      if (!entry || entry.dataset.moScrollWired) return;
      entry.dataset.moScrollWired = "1";
      let scrollTimer = null;
      const checkPosition = () => {
        if (entry.hidden || state.studioOpen) return;
        const rolesSec = document.getElementById("pRolesSection");
        if (!rolesSec) return;
        const rect = rolesSec.getBoundingClientRect();
        const inRolesZone = rect.top < window.innerHeight * 0.52 && rect.bottom > window.innerHeight * 0.35;
        if (inRolesZone && !state.gateOpen && !state.userDismissedDock && !state.gateUnlocked) {
          const centerEl = document.querySelector(".p-car-card[data-pos='center']");
          const liveIdx = centerEl ? Number(centerEl.dataset.carIdx) : state.selectedRoleIdx;
          openGateModal(null, Number.isFinite(liveIdx) ? liveIdx : 0, { fromCarousel: true });
        } else if (!inRolesZone && state.gateOpen && !state.pendingTarget && rect.top > window.innerHeight * 0.68) {
          // 滾回頂部 VR 展示畫面時自動收起右側面板，保持首頁滿版純淨
          closeAllModals(false);
        }
      };
      entry.addEventListener("scroll", () => {
        clearTimeout(scrollTimer);
        scrollTimer = setTimeout(checkPosition, 60);
      }, { passive: true });
    }
    attachRoleScrollSync();

    // 3. 攔截首頁會進入下一步操作的點擊事件
    document.addEventListener("click", e => {
      if (state.gateUnlocked || state.replayingAction) return;
      const entry = document.getElementById("entry");
      if (!entry || entry.hidden) return;
      if (e.target.closest("#matoptRoot,#matoptFabBtn")) return;

      const trigger = e.target.closest(
        "[data-enter-role],[data-dd-role],#pQuickModel,#pHeroImport,#pBandImportBtn,#ddOpenImport,#ddOpenModel4d,#pLbEnterVr"
      );
      if (!trigger) return;

      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();

      let preRole = state.selectedRoleIdx;
      if (trigger.hasAttribute("data-enter-role")) preRole = Number(trigger.getAttribute("data-enter-role"));
      else if (trigger.hasAttribute("data-dd-role")) preRole = Number(trigger.getAttribute("data-dd-role"));
      else if (trigger.id === "pQuickModel" || trigger.id === "ddOpenModel4d") preRole = 3;

      state.userDismissedDock = false;
      const rolesSec = document.getElementById("pRolesSection");
      if (rolesSec) {
        const rect = rolesSec.getBoundingClientRect();
        if (rect.top > window.innerHeight * 0.55 || rect.bottom < 120) {
          rolesSec.scrollIntoView({ behavior: "smooth" });
        }
      }
      openGateModal(trigger, preRole);
    }, true);

    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && document.getElementById("matoptRoot")?.innerHTML) {
        closeAllModals(true);
      }
    });
  }

  async function init() {
    injectStyles();
    const cameFromLink = ingestUrlParams();
    loadStoredCredentials();
    renderFab();
    installEntryGateInterceptor();

    // 若使用者透過帶參數連結進入，已立即清除網址列參數，直接自動驗證並開啟材質選配方案
    if (cameFromLink && state.host && isValidCode(state.code)) {
      openGateModal(null, 0);
      const ok = await fetchPackAndResult();
      if (ok) openMatOptStudio();
      else renderGateModal();
    } else if (cameFromLink) {
      openGateModal(null, 0);
    }
  }

  // 對外暴露安全介面（不含任何敏感資訊）
  window.MatOptClient = {
    openGate: () => openGateModal(null, state.selectedRoleIdx),
    openStudio: async () => {
      if (state.host && isValidCode(state.code)) {
        const ok = await fetchPackAndResult();
        if (ok) openMatOptStudio();
        else openGateModal(null, 0);
      } else {
        openGateModal(null, 0);
      }
    },
    computeUeUrl
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
