window.startHub = function(api) {
  const {state:s,requestRender,activateRightTab} = api;
  const $ = id=>document.getElementById(id);
  const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const roles=['業主','建築師','營造廠','BIM 工程師'];
  const rolesInfo=['參觀空間、提出設計需求','檢視設計、回覆業主意見','確認施工議題與現場需求','操作三視圖、匯入與同步模型'];
  const names={projects:'我的專案',home:'專案總覽',tour:'空間導覽',model:'BIM 模型',reviews:'審查紀錄',versions:'版本比較',options:'方案比較',export:'匯出審查 JSON',settings:'專案設定'};
  const icons=['M3 6h7l2 2h9v12H3Z','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13z M9 9a3 3 0 1 1 6 0a3 3 0 1 1-6 0','M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5M12 12v10','M3 4h18v13H9l-6 4z M7 9h10M7 13h7','M2 4h8v16H2z M14 4h8v16h-8z','M2 12l10-9 10 9-10 9z M12 3v18','M12 2v14m-6-6 6 6 6-6M3 16v5h18v-5','M2 6h20M2 12h20M2 18h20M6 3v6m11 0v6M9 15v6'];
  const logo='<div class="hlogo"><svg viewBox="0 0 32 32"><path fill="#b64d32" d="M1 9 16 1l15 8-15 8z"/><path fill="#dca38d" d="M1 12l13 7v12L1 24z"/><path fill="#772e20" d="M31 12l-13 7v12l13-7z"/></svg><span>RevitSync Hub</span></div>';
  const hub=$('hub'),entry=$('entry'),desk=$('desk'),shell=document.querySelector('.app-shell');
  const project=()=>s.project;
  let role=0,page='',timer;
  function flash(msg){$('flash').textContent=msg;$('flash').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('flash').hidden=true,3500)}
  function login(){
    hub.hidden=true;entry.hidden=false;page='';
    entry.innerHTML='<section class="plate"><header>'+logo+'<span>建築資訊平台</span></header>'+assembly(project())+'<footer><span>'+esc(project().projectName.replace(/\.rvt$/i,'').replaceAll('_',' ・ '))+'</span><span>分層軸測圖</span></footer></section>'+
      '<section class="hlogin"><p>專案入口</p><h1>選擇使用身分</h1>'+
      '<div class="roles">'+roles.map((r,i)=>'<button type="button" data-role="'+i+'" aria-pressed="'+(role===i)+'"><strong>'+r+'</strong><small>'+['Owner','Architect','Contractor','BIM engineer'][i]+'</small><i aria-hidden="true"></i></button>').join('')+'</div>'+
      '<p id="intent" aria-live="polite">'+rolesInfo[role]+'</p><button id="enterHub" class="primary">以'+roles[role]+'身分進入　→</button><p class="hsmall">本機展示 · 免登入，審查紀錄僅存於這台裝置</p></section>';
    const choices=entry.querySelectorAll('[data-role]');
    choices.forEach((b,i)=>{
      b.onmouseenter=b.onfocus=()=>$('intent').textContent=rolesInfo[i];
      b.onmouseleave=b.onblur=()=>$('intent').textContent=rolesInfo[role];
      b.onclick=()=>{
        role=i;
        choices.forEach((item,j)=>item.setAttribute('aria-pressed',String(j===role)));
        $('intent').textContent=rolesInfo[role];
        $('enterHub').textContent='以'+roles[role]+'身分進入　→';
      };
    });
    $('enterHub').onclick=()=>{
      entry.hidden=true;hub.hidden=false;hub.classList.toggle('reader',role===0||role===2);
      $('identity').textContent=roles[role]+' ▾';activateRightTab('properties');
      h.simple=role===0;h.room=null;h.stop=-1;
      go(['home','home','reviews','model'][role]);
    };
  }
  $('rail').innerHTML=logo+Object.keys(names).map((k,i)=>i===5||i===6?'':(i===7?'<hr>':'')+'<button title="'+names[k]+'" aria-label="'+names[k]+'" data-go="'+k+'" '+(i===5||i===6?'disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="'+icons[i]+'"/></svg><span>'+names[k]+(i===5||i===6?' · 待開發':'')+'</span></button>').join('')+'<details class="future"><summary>更多功能</summary><p>版本比較 · 待開發</p><p>方案比較 · 待開發</p></details><button id="fold" aria-label="切換導覽列">« <span>收合選單</span></button>';
  $('fold').onclick=$('menu').onclick=()=>{hub.classList.toggle('slim');requestRender()};
  $('identity').onclick=()=>{if(s.ws){s.ws.close();s.ws=null}login()};
  function go(next){
    if(next==='export')return $('btnExportReport').click();
    const viewer=['model','tour'].includes(next);
    if(viewer||innerWidth<=1150)hub.classList.add('slim');
    else if(page==='model'||page==='tour')hub.classList.remove('slim');
    page=next;
    hub.dataset.page=page;
    $('projectLabel').textContent=project().projectName;
    $('release').textContent=project().revitVersion||'版本未提供';
    $('alerts').textContent='待處理 '+project().issues.filter(x=>x.status!=='已結案').length;
    $('rail').querySelectorAll('[data-go]').forEach(b=>b.classList.toggle('current',b.dataset.go===page));
    $('tour').hidden=true;
    shell.hidden=$('viewerBar').hidden=!viewer;desk.hidden=viewer;
    if(viewer)h.viewer(next);
    else{desk.innerHTML='<div class="hwrap" id="sheet"></div>';desk.scrollTop=0;h.dashboard(next)}
    requestRender();
  }
  hub.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b&&!b.disabled)go(b.dataset.go)});
  const h={...api,$,esc,project,go,roles,flash,get role(){return roles[role]},get page(){return page}};
  setupDashboard(h);setupViewer(h);setupReview(h);
  new ResizeObserver(requestRender).observe($('viewportGrid'));
  login();
  return h;
};
