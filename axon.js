// Orthographic assembly illustration. The source model stays untouched.
function assembly(p){
  const project=(x,y,z)=>[+(x*.83-z*.68).toFixed(3),+(.33*x+.41*z-y*.91).toFixed(3)];
  let paths='',bounds=[];
  const face=(points,color,alpha=1)=>{
    const pts=points.map(q=>project(...q)); bounds.push(...pts);
    paths+='<polygon points="'+pts.join(' ')+'" fill="'+color+'" fill-opacity="'+alpha+'"/>';
  };
  const line=(a,b)=>{paths+='<polyline points="'+project(...a)+' '+project(...b)+'" stroke-width=".022"/>'};
  const colors={Wall:['#faf8f0','#dcd9ce','#b6b4a9'],Floor:['#f8f6ef','#cac6b9','#a9a69b'],Column:['#f4f2eb','#ddd9ce','#acaa9e'],Curtain:['#b7c6c2','#c8d5d2','#98b0ad'],Furniture:['#d89070','#b95334','#8f422c'],MEP:['#b0b2ab','#9fa099','#696e69']};
  p.levels.forEach((l,i)=>{
    const parts=p.elements.filter(e=>e.level===l.code&&e.box?.length===6&&e.box.every(Number.isFinite));
    const order=({box:[x,y,z,w,h,d],category})=>category==='Floor'?y-l.elevation>2?999:-999:(x+w/2)*.68+(z+d/2)*.83;
    for(const e of parts.sort((a,b)=>order(a)-order(b))){
      const [x,b,z,w,h,d]=e.box,y=b+i*4.6,X=x+w,Y=y+h,Z=z+d;
      const [top,front,right]=colors[e.category]||colors.Wall;
      const glass=e.category==='Curtain';
      face([[x,y,Z],[X,y,Z],[X,Y,Z],[x,Y,Z]],front,glass?.32:1);
      face([[X,y,z],[X,y,Z],[X,Y,Z],[X,Y,z]],right,glass?.35:1);
      face([[x,Y,z],[X,Y,z],[X,Y,Z],[x,Y,Z]],top);
      if(glass){
        const n=Math.min(30,Math.ceil(Math.max(w,d)/1.25));
        for(let k=1;k<n;k++){
          const a=w>d?x+w*k/n:X,c=w>d?Z:z+d*k/n;
          line([a,y,c],[a,Y,c]);
        }
        line([w>d?x:X,y+h*.74,Z],[X,y+h*.74,w>d?Z:z]);
      }
    }
  });
  if(!bounds.length)return '';
  const range=j=>bounds.reduce(([a,b],pt)=>[Math.min(a,pt[j]),Math.max(b,pt[j])],[Infinity,-Infinity]);
  const [a,b]=range(0),[c,d]=range(1);
  return '<svg class="axo" role="img" aria-label="建築分層軸測圖" viewBox="'+[a-2,c-1,b-a+4,d-c+2].join(' ')+'" stroke="#44433d" stroke-width=".032" stroke-linejoin="round">'+paths+'</svg>';
}
