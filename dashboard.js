function setupDashboard(h){
  const {$,esc,project,state:s}=h;
  const preview=new ResizeObserver(()=>{
    const c=$('preview');
    if(!c||!c.offsetWidth)return;
    new Bim3DEngine(c,document.createElement('canvas')).render3D({...s,activeLevel:'ALL',selectedId:null,sectionCutY:Infinity,renderMode:'shaded',visibleCategories:Object.fromEntries(Object.keys(s.visibleCategories).map(k=>[k,true])),cam3d:{target:[0,5,0],yaw:.68,pitch:.46,dist:36}});
  });
  h.dashboard=page=>{
    preview.disconnect();
    const p=project(),sheet=$('sheet'),list=p.issues,open=list.filter(x=>x.status!=='已結案');
    const heading=(label,title)=>'<h1>'+esc(title.replaceAll('_',' ・ '))+'</h1>';
    const controls='<div class="hrow"><button class="primary" data-go="tour">開始參觀 →</button><button data-go="model">查看模型</button><button data-go="reviews">審查紀錄</button></div>';
    const model='<div class="hpanel modelPanel"><div class="hrow"><h2 class="hfill">建築模型</h2><span class="hsmall">全棟 · '+p.elements.length+' 個構件</span></div><div class="hpreview"><canvas id="preview" aria-label="全棟建築模型預覽"></canvas></div>'+controls+'</div>';
    if(page==='reviews')return h.reviews();
    if(page==='settings'){
      sheet.innerHTML=heading('SETTINGS','專案設定')+'<div class="hlist"><div class="hpanel"><h2>'+esc(p.projectName)+'</h2><p>目前身分　'+h.role+'（展示）</p><p>建築師與 BIM 工程師可使用匯入及 Revit 連線。所有角色可瀏覽、標註、回覆及匯出審查紀錄。</p><button id="switchRole">切換展示身分</button></div><div class="hpanel"><h2>資料保存</h2><p>此版本沒有帳號驗證或雲端同步。審查紀錄依專案保存在本機，清除瀏覽器資料會移除紀錄。請先匯出備份。匯入模型在重新整理後須重新載入。</p><button data-go="export">匯出審查 JSON</button></div></div>';
      $('switchRole').onclick=()=>$('identity').click();return;
    }
    if(page==='projects')sheet.innerHTML=heading('PROJECTS','我的專案')+'<div class="hgrid">'+model+'<div class="hpanel"><h2>'+esc(p.projectName)+'</h2><p>'+p.levels.length+' 層 · '+p.rooms.length+' 個空間</p><br><button data-go="home">開啟專案總覽 →</button></div></div>';
    else{
      const demo=p===s.sample;
      const area=p.rooms.reduce((a,r)=>a+parseFloat(r.area),0);
      const metrics=[['樓層',p.levels.length,'層'],['空間',p.rooms.length,'間'],['空間面積合計',Number.isFinite(area)&&p.rooms.length?area.toFixed(1):'—','m²'],['已結案',list.length-open.length,'件']];
      const tile=x=>'<button class="issueLink" data-jump="'+list.indexOf(x)+'">'+h.meta(x)+'<b>'+esc(x.title)+' ↗</b></button>';
      sheet.innerHTML=heading('PROJECT OVERVIEW',p.projectName.replace(/\.rvt$/i,''))+
      '<div class="hgrid">'+model+
      '<section class="hpanel"><div class="hrow"><h2 class="hfill">待處理事項　'+open.length+'</h2><button data-go="reviews">查看全部</button></div>'+(open.slice(0,3).map(tile).join('')||'<p>目前沒有待處理事項。</p>')+'</section></div><div class="metrics">'+metrics.map(([k,v,u])=>'<div class="metric"><span class="hsmall">'+k+'</span><strong>'+v+'<small>'+u+'</small></strong></div>').join('')+'</div><div class="hgrid lower"><section class="hpanel"><h2>設計里程碑</h2>'+(demo?'<p>細部設計 · 65%（示範資料）</p><progress value="65" max="100"></progress><div class="milestones"><span>基本設計</span><b>細部設計</b><span>施工圖</span></div>':'尚未提供')+'</section><section class="hpanel"><h2>最近審查動態</h2>'+([...list].filter(x=>x.updated).sort((a,b)=>b.updated-a.updated).slice(0,3).map(x=>'<p>'+esc(x.title)+' · '+esc(x.status)+' · '+new Date(x.updated).toLocaleString('zh-TW')+'</p>').join('')||'尚無本機更新')+'<p class="hsmall">工程預算與版本履歷尚未提供</p></section></div>';
    }
    preview.observe($('preview').parentElement);
  };
}
