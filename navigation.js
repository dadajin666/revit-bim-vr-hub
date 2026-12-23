window.startHub = function(api) {
  const {state:s,requestRender,activateRightTab} = api;
  const $ = id=>document.getElementById(id);
  const esc = value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const roles=['業主','建築師','營造廠','BIM 工程師'];
  const rolesInfo=['參觀空間、提出設計需求','檢視設計、回覆業主意見','確認施工議題與現場需求','操作三視圖、匯入與同步模型'];
  const names={projects:'我的專案',home:'專案總覽',tour:'空間導覽',model:'BIM 模型',reviews:'審查紀錄',versions:'版本比較',options:'方案比較',export:'匯出審查 JSON',settings:'專案設定'};
  const icons=['M3 6h7l2 2h9v12H3Z','M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z','M12 22S4 14 4 9a8 8 0 0 1 16 0q0 5-8 13z M9 9a3 3 0 1 1 6 0a3 3 0 1 1-6 0','M12 2 2 7v10l10 5 10-5V7z M2 7l10 5 10-5M12 12v10','M3 4h18v13H9l-6 4z M7 9h10M7 13h7','M2 4h8v16H2z M14 4h8v16h-8z','M2 12l10-9 10 9-10 9z M12 3v18','M12 2v14m-6-6 6 6 6-6M3 16v5h18v-5','M2 6h20M2 12h20M2 18h20M6 3v6m11 0v6M9 15v6'];
  const logo='<div class="hlogo"><svg viewBox="0 0 32 32"><path fill="#548dff" d="M1 9 16 1l15 8-15 8z"/><path fill="#c3dbff" d="M1 12l13 7v12L1 24z"/><path fill="#3372ed" d="M31 12l-13 7v12l13-7z"/></svg><span>RevitSync Hub</span></div>';
  const drawing='<svg viewBox="0 0 720 840" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><pattern id="bp" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M36 0H0V36" stroke="#9ebee9" stroke-opacity=".12" fill="none"/></pattern><pattern id="glass" width="31" height="73" patternUnits="userSpaceOnUse"><rect width="31" height="73" fill="#234570" stroke="#99c4ff"/><path d="M0 54H31V73H0" fill="#163152" stroke="#76a3db"/></pattern></defs><rect width="720" height="840" fill="url(#bp)"/><g stroke="#b5d5ff" stroke-width="1.2">'+[0,1,2].map((j)=>'<g transform="translate('+(j*15-35)+' '+(405-j*93)+')"><path fill="#385a85" d="M0 0 434-117 744-34 310 83Z"/><rect width="310" height="73" transform="skewY(15)" fill="url(#glass)"/><rect width="434" height="73" transform="translate(310 83) skewY(-15)" fill="url(#glass)"/><path fill="#94bbec" d="M0 0 310 83 744-34v9L310 92 0 9Z"/></g>').join('')+'<path d="M305 100V650M0 643 720 450M0 467 720 660" stroke-dasharray="6 6" opacity=".55"/></g></svg>';
  const hub=$('hub'),entry=$('entry'),desk=$('desk'),shell=document.querySelector('.app-shell');
  const project=()=>s.project;
  let role=0,page='',timer;
  function flash(msg){$('flash').textContent=msg;$('flash').hidden=false;clearTimeout(timer);timer=setTimeout(()=>$('flash').hidden=true,3500)}
  function login(){
    hub.hidden=true;entry.hidden=false;page='';
    entry.innerHTML='<section class="hcover">'+drawing+logo+'<div><div class="hlabel">REVITSYNC &nbsp; / &nbsp; BIM PROJECT</div><h2>'+esc(project().projectName.replace(/\.rvt$/i,''))+'</h2>模型檢視　／　空間漫遊　／　設計審查</div></section><section class="hlogin"><div class="hlabel">PROJECT ACCESS</div><h1>選擇使用身分</h1><p class="hsmall">展示模式 · 免登入，資料僅保存在此瀏覽器。</p><div class="roles">'+roles.map((r,i)=>'<button data-role="'+i+'" aria-pressed="'+(i===role)+'"><span class="hlabel">0'+(i+1)+'</span><div class="hfill"><strong>'+r+'</strong><div class="hsmall">'+rolesInfo[i]+'</div></div><span>'+(i===role?'●':'○')+'</span></button>').join('')+'</div><button class="primary" id="enterHub">以'+roles[role]+'身分進入　→</button></section>';
    entry.querySelectorAll('[data-role]').forEach(b=>b.onclick=()=>{role=+b.dataset.role;login();entry.querySelector('[data-role="'+role+'"]').focus()});
    $('enterHub').onclick=()=>{
      entry.hidden=true;hub.hidden=false;hub.classList.toggle('reader',role===0||role===2);
      $('identity').textContent=roles[role]+' ▾';activateRightTab('properties');
      h.simple=role===0;h.room=null;h.stop=-1;
      go(['home','home','reviews','model'][role]);
    };
  }
  $('rail').innerHTML=logo+Object.keys(names).map((k,i)=> (i===5?'<hr>':'')+'<button title="'+names[k]+'" aria-label="'+names[k]+'" data-go="'+k+'" '+(i===5||i===6?'disabled':'')+'><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="'+icons[i]+'"/></svg><span>'+names[k]+(i===5||i===6?' · 待開發':'')+'</span></button>').join('')+'<button id="fold">« <span>收合選單</span></button>';
  $('fold').onclick=$('menu').onclick=()=>{hub.classList.toggle('slim');requestRender()};
  $('identity').onclick=()=>{if(s.ws){s.ws.close();s.ws=null}login()};
  function go(next){
    if(next==='export')return $('btnExportReport').click();
    const viewer=['model','tour'].includes(next);
    if(viewer||innerWidth<=1150)hub.classList.add('slim');
    else if(page==='model'||page==='tour')hub.classList.remove('slim');
    page=next;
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
