// 材質選配串接（MatOpt）：業主用建築師給的短碼，查看方案、開啟即時 3D 選材畫面、查詢送出狀態。
// 主機只開放「業主 API」（/client/*）給這個網頁，短碼只能讀自己那個案子的最新方案。
// 網址可以用 ?matopt_host=…&matopt_stream=… 覆寫；短碼可以用 ?code=… 帶進來。
(function () {
  "use strict";
  const params = new URLSearchParams(location.search);
  const HOST = (params.get("matopt_host") || "https://desktop-2kpufeo.tail9dced9.ts.net").replace(/\/$/, "");
  const STREAM = params.get("matopt_stream") || "https://desktop-2kpufeo.tail9dced9.ts.net:8443/?HoveringMouse=true";
  const KEY = "matopt.clientCode";

  const css = `
  #matoptDlg{position:fixed;inset:0;background:rgba(0,0,0,.45);display:flex;align-items:center;justify-content:center;z-index:9999}
  #matoptDlg[hidden]{display:none}
  #matoptDlg .box{background:#fff;color:#222;width:min(560px,92vw);max-height:86vh;overflow:auto;border-radius:10px;padding:20px 22px;box-shadow:0 10px 40px rgba(0,0,0,.3);font-size:14px;line-height:1.55}
  #matoptDlg h3{margin:0 0 10px;font-size:18px}
  #matoptDlg .row{display:flex;gap:8px;margin:10px 0}
  #matoptDlg input{flex:1;padding:8px 10px;font-size:15px;letter-spacing:1px;text-transform:uppercase;border:1px solid #bbb;border-radius:6px}
  #matoptDlg button{padding:8px 12px;border-radius:6px;border:1px solid #888;background:#f4f4f4;cursor:pointer}
  #matoptDlg button.primary{background:#1f5f46;color:#fff;border-color:#1f5f46}
  #matoptDlg .msg{margin:8px 0;color:#555}
  #matoptDlg .err{color:#b00020}
  #matoptDlg ul{padding-left:18px;margin:6px 0}
  #matoptDlg .muted{color:#888;font-size:12px}`;

  function el(tag, attrs, text) {
    const e = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => e.setAttribute(k, v));
    if (text != null) e.textContent = text;
    return e;
  }

  async function call(path, code) {
    let r;
    try { r = await fetch(HOST + path, { headers: { "X-MatOpt-Client": code } }); }
    catch (_) { throw new Error("連不到材質選配主機（主機可能沒開，請聯絡建築師）"); }
    let body = null;
    try { body = await r.json(); } catch (_) { /* 非 JSON */ }
    if (!r.ok) throw new Error((body && body.detail) || ("主機回應 " + r.status));
    return body;
  }

  function build() {
    const style = el("style");
    style.textContent = css;
    document.head.appendChild(style);

    const dlg = el("div", { id: "matoptDlg", hidden: "" });
    const box = el("div", { class: "box", role: "dialog", "aria-label": "即時 3D 材質選配" });
    box.appendChild(el("h3", {}, "即時 3D 材質選配"));
    box.appendChild(el("div", { class: "msg" }, "輸入建築師給你的業主通行碼，查看這個案子的材質方案，再開啟即時 3D 畫面挑選、送出。"));
    const row = el("div", { class: "row" });
    const input = el("input", { placeholder: "例如 K7F3Q-9MZ2T", maxlength: "11", autocomplete: "off" });
    input.value = params.get("code") || sessionStorage.getItem(KEY) || "";
    const load = el("button", { class: "primary" }, "讀取方案");
    row.append(input, load);
    const out = el("div");
    const actions = el("div", { class: "row" });
    const open3d = el("button", { class: "primary" }, "開啟即時 3D 選材");
    const refresh = el("button", {}, "重新查詢送出狀態");
    const close = el("button", {}, "關閉");
    actions.append(open3d, refresh, close);
    box.append(row, out, actions, el("div", { class: "muted" }, "通行碼只能查看你自己這個案子；送出後如需修改，請聯絡建築師。"));
    dlg.appendChild(box);
    document.body.appendChild(dlg);

    function show(nodes, isErr) {
      out.replaceChildren(...nodes);
      if (isErr) out.firstChild && out.firstChild.classList.add("err");
    }

    async function loadPack() {
      const code = input.value.trim().toUpperCase();
      if (!code) { show([el("div", { class: "msg" }, "請先輸入通行碼")], true); return; }
      show([el("div", { class: "msg" }, "讀取中…")]);
      try {
        const p = await call("/client/pack", code);
        sessionStorage.setItem(KEY, code);
        const list = el("ul");
        (p.option_pack.furniture || []).forEach(f => {
          const names = (f.options || []).map(o => o.label || o.option_id).join("、");
          list.appendChild(el("li", {}, `${f.name || f.furniture_id}（${(f.room && f.room.room_type) || ""}）：${names}`));
        });
        const r = await call("/client/result", code);
        const status = r.submitted ? `已送出（${r.status || ""}，${r.submitted_at || ""}）` : "尚未送出";
        show([
          el("div", { class: "msg" }, `專案：${p.project}　方案編號：${p.pack_id}　狀態：${status}`),
          el("div", {}, "可選配的家具與方案："), list
        ]);
      } catch (e) {
        show([el("div", { class: "msg" }, e.message)], true);
      }
    }

    load.addEventListener("click", loadPack);
    refresh.addEventListener("click", loadPack);
    input.addEventListener("keydown", e => { if (e.key === "Enter") loadPack(); });
    open3d.addEventListener("click", () => window.open(STREAM, "_blank", "noopener"));
    close.addEventListener("click", () => dlg.setAttribute("hidden", ""));
    dlg.addEventListener("click", e => { if (e.target === dlg) dlg.setAttribute("hidden", ""); });
    return { open() { dlg.removeAttribute("hidden"); input.focus(); if (input.value) loadPack(); } };
  }

  let ui = null;
  function open() { (ui = ui || build()).open(); }

  document.addEventListener("DOMContentLoaded", () => {
    const head = document.getElementById("hhead");
    if (head) {
      const btn = el("button", { id: "btnMatOpt", title: "用業主通行碼查看材質方案，開啟即時 3D 選材畫面" }, "即時 3D 材質選配");
      const anchor = document.getElementById("alerts");
      head.insertBefore(btn, anchor || null);
      btn.addEventListener("click", open);
    }
    if (params.get("code")) open();
  });
  window.MatOpt = { open };
})();
