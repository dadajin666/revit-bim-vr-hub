function setupViewer(h){
  const {$,state:s,esc,project,setLevel,selectElement,requestRender}=h;
  const bar=$('viewerBar'),space=$('space'),tour=$('tour');
  const route=()=>[...project().waypoints].sort((a,b)=>Number(b.level==='ALL')-Number(a.level==='ALL'));
  function layout(k){
    document.querySelector('[data-layout="'+k+'"]').click();
    bar.querySelectorAll('[data-view]').forEach(b=>b.classList.toggle('chosen',b.dataset.view===k));
    requestRender();
  }
  function info(){
    const r=h.room,p=project(),el=p.elements.find(x=>x.id===s.selectedId);
    const area=parseFloat(r?.area);
    space.innerHTML='<strong>樓層與空間</strong><select aria-label="樓層" id="floorPick"><option value="ALL">全棟</option>'+p.levels.map(l=>'<option value="'+esc(l.code)+'">'+esc(l.code+' '+l.name)+'</option>').join('')+'</select><select id="roomPick" aria-label="空間"><option value="">選擇空間</option>'+p.rooms.map((x,i)=>s.activeLevel==='ALL'||x.level===s.activeLevel?'<option value="'+i+'">'+esc(x.number+' '+x.name)+'</option>':'').join('')+'</select><hr>'+
      (r?'<div class="hsmall">'+esc(r.level+' / '+r.number)+'</div><h2>'+esc(r.name)+'</h2><p class="area">'+esc(r.area||'面積未提供')+(Number.isFinite(area)?' · '+(area*.3025).toFixed(2)+' 坪':'')+'</p><p class="hsmall">地坪　'+esc(r.floorMaterial||'未提供')+'<br>天花　'+esc(r.ceilingMaterial||'未提供')+'<br>造價　'+esc(r.cost??'未提供')+'</p><button id="planRoom">平面定位</button><button id="walkRoom">進入空間 VR</button>':'<h2>'+esc(s.activeLevel==='ALL'?'全棟模型':s.activeLevel)+'</h2><p>選擇房間查看面積，或點選模型查看構件。</p>')+
      (el?'<hr><div class="hsmall">已選構件 · '+esc(el.level)+'</div><strong>'+esc(el.name)+'</strong><p>'+esc(el.material||'材質未提供')+'</p><button id="clearEl">取消選取</button>':'')+
      '<hr><button class="primary" id="pin">提出意見</button><button data-go="reviews">審查紀錄</button>';
    $('floorPick').value=s.activeLevel;
    $('roomPick').value=r?String(p.rooms.indexOf(r)):'';
    $('floorPick').onchange=e=>{setLevel(e.target.value);h.room=null;selectElement(null);s.cam3d.target=[0,(p.levels.find(l=>l.code===s.activeLevel)?.elevation??3)+1.6,0];s.cam3d.dist=30;layout('3d');info()};
    $('roomPick').onchange=e=>{if(e.target.value===''){h.room=null;info()}else focus(p.rooms[+e.target.value],'3d')};
    if(r){$('planRoom').onclick=()=>focus(r,'2d');$('walkRoom').onclick=()=>focus(r,'vr')}
    if(el)$('clearEl').onclick=()=>selectElement(null);
    $('pin').onclick=h.openIssueModal;
  }
  let animation=0;
  function glide(destination,visible){
    const token=++animation;
    const initial=structuredClone(s.cam3d);
    if(!visible||window.matchMedia('(prefers-reduced-motion: reduce)').matches){
      Object.assign(s.cam3d,destination);return;
    }
    const start=performance.now();
    function draw(now){
      if(token!==animation||s.layout!=='3d'||h.page!=='model')return;
      const t=Math.min(1,Math.max(0,(now-start)/480));
      const mix=(a,b)=>a+(b-a)*t*t*(3-2*t);
      s.cam3d.target=destination.target.map((v,i)=>mix(initial.target[i],v));
      s.cam3d.dist=mix(initial.dist,destination.dist);
      requestRender();
      if(t<1)requestAnimationFrame(draw);
    }
    requestAnimationFrame(draw);
  }
  $('viewportGrid').addEventListener('pointerdown',()=>animation++);
  $('viewportGrid').addEventListener('wheel',()=>animation++);
  function focus(r,k){
    if(!tour.hidden&&h.room!==r){tour.hidden=true;h.stop=-1}
    h.room=r;selectElement(null);setLevel(r.level);
    Object.assign(s.vr,{x:r.x,z:r.z,pitch:0,yaw:0});
    Object.assign(s.cam2d,{x:r.x,z:r.z});
    glide({target:[r.x,(project().levels.find(l=>l.code===r.level)?.elevation||0)+1.5,r.z],dist:17},k==='3d'&&h.page==='model');
    layout(k);info();
  }
  function step(i){
    animation++;
    const stops=route(),wp=stops[i];
    if(!wp)return;
    h.stop=i;
    const map={'wp-lobby':'101','wp-exhibit':'102','wp-office':'201','wp-boardroom':'301'};
    h.room=project().rooms.find(r=>r.level===wp.level&&r.number===map[wp.id])||null;
    selectElement(null);setLevel(wp.level);Object.assign(s.vr,wp.vr);
    Object.assign(s.cam3d,{target:[0,(project().levels.find(l=>l.code===wp.level)?.elevation??3)+1.5,0]},wp.cam3d);
    Object.assign(s.cam2d,{x:s.vr.x,z:s.vr.z});
    tour.innerHTML='<button id="prevStop" '+(i?'':'disabled')+'>← 上一站</button><div class="hfill"><b>'+ (i+1)+' / '+stops.length+'　'+esc(wp.name)+'</b><div class="hsmall">'+esc(wp.desc)+'</div></div><button id="endTour">自由檢視</button><button class="primary" id="nextStop">'+(i===stops.length-1?'完成參觀':'下一站 →')+'</button>';
    $('prevStop').onclick=()=>step(i-1);
    $('nextStop').onclick=()=>i===stops.length-1?h.go('home'):step(i+1);
    $('endTour').onclick=()=>h.go('model');
    layout(wp.level==='ALL'?'3d':'vr');info();
  }
  h.refreshInfo=()=>{if(h.simple&&!space.hidden)info()};
  h.viewer=next=>{
    animation++;
    const touring=next==='tour'&&route().length>0;
    if(next==='tour'&&!touring)h.flash('這份模型尚未提供導覽視角');
    if(touring){
      h.simple=true;
      $('btnResetLayers').click();
      document.querySelector('[data-mode="shaded"]').click();
      $('sectionCutSlider').value=$('sectionCutSlider').max;
      $('sectionCutSlider').dispatchEvent(new Event('input'));
    }
    $('hub').classList.toggle('simple',h.simple);
    if(!h.simple && window.innerWidth<=900 && !$('leftSidebar').classList.contains('collapsed')){
      $('toggleLeftSidebar').click();
    }
    space.hidden=!h.simple;tour.hidden=!touring;
    bar.innerHTML='<button data-go="home">← 總覽</button><strong>'+(h.simple?'業主模式':'專業模式')+'</strong><div class="hfill"></div>'+
      (h.simple?'<button data-view="3d">3D</button><button data-view="dual">雙視圖</button><button data-view="2d">平面圖</button><button data-view="vr">VR</button><button id="toggleInfo">空間資訊</button>':'')+
      '<button id="switchMode">切換'+(h.simple?'專業':'業主')+'模式</button><button id="full">全螢幕</button>';
    bar.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>layout(b.dataset.view));
    $('switchMode').onclick=()=>{h.simple=!h.simple;h.go('model')};
    $('full').onclick=async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}catch{h.flash('此瀏覽器未開放全螢幕')}};
    if(h.simple){
      $('toggleInfo').onclick=()=>{space.hidden=!space.hidden;if(!space.hidden)info();requestRender()};
      if(touring)step(0);else{info();layout(h.jumpView||'3d')}
    }else layout('tri');
    h.jumpView=null;
  };
  h.jump=i=>{
    const x=project().issues[i];
    h.room=project().rooms.find(r=>r.level===x.level&&r.number===x.roomNumber)||null;
    h.jumpView='vr';h.go('model');
    $('issueList').children[i].click();
    selectElement(project().elements.find(el=>el.id===x.elementId)||null);
    if(!h.simple)h.activateRightTab('issues');
    h.refreshInfo();requestRender();
  };
}
