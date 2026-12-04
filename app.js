(function () {
  'use strict';
  const G = window.SurfaceGeometry;
  const $ = id => document.getElementById(id);
  const svgNS = 'http://www.w3.org/2000/svg';
  const STORE = 'tasapind-configurator-v1';
  const clone = obj => JSON.parse(JSON.stringify(obj));
  const fmt = (n, digits = 0) => Number(n).toLocaleString('et-EE', {minimumFractionDigits: digits, maximumFractionDigits: digits});
  const money = n => fmt(n, 2) + ' €';
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const P = window.MaterialPricing, S = window.SurfaceProject, M = window.MiterMesh;
  const T = window.TextureMapping, MT = window.MaterialTexture, DS = window.DrawingSheet;
  const MAX_PROJECT_BYTES = 100 * 1024 * 1024;
  const palettes = window.StoneMaterials;
  const photoImages = {};
  function freshState() {
    const slabs={};
    for(const p of palettes) slabs[p.id]={width:3200,height:1600,thickness:20,...P.reference(p),quantity:1,margin:20,gap:8,photo:null,texture:MT.defaults(p),placements:{},remnant:{enabled:false,rate:0}};
    return {schema:'tasapind-v2',shapeType:'rectangle',points:G.rectanglePoints(2200,800),armX:600,armY:600,
      strips:[{id:'strip-1',edgeIndex:0,offset:0,length:2200,drop:80,follow:true},{id:'strip-2',edgeIndex:1,offset:0,length:800,drop:80,follow:true}],
      holes:[],fabrication:{manualCutCount:false,cutCount:0,extraGlueM:0},
      material:'ivory',slabs,rates:{edge:10,miter:0,cutout:35,cut:8,cutSetup:3,miterCut:18,glue:12,other:0,profitMargin:20,vat:24},finish:'chamfer',snap:25};
  }
  let project=window.ShowcaseProject.create(freshState), state=S.active(project).state, mode='product', presenting=true, selectedStrip='strip-1', selectedEdge=0, selectedVertex=null, selectedPart='top', selectedHole=null;
  let view='client', workshopTab='overview', editTab='shape', drawingMode='shape';
  let jointView=false, meshCache=null;
  let history=[], redo=[], draft=null, draftHover=null, gesture=null, sceneMap=null, fitScale=1, azimuth=25, elevation=32;
  let persistenceNotice=false, textureLoadVersion=0, renderedFaces=[], slabMap=null, projectEpoch=0;
  const imageCache=new WeakMap();
  let drawingSheetCache=null;
  let renderedSurfaceId=null, renderedDockMaterial=null, carouselUserScroll=false, carouselTimer=null, carouselGesture=null, suppressSurfaceClickUntil=0;
  function activeSurface(){return S.active(project);}
  function isEditing(){return view==='edit';}
  function canManageSurfaces(){return view!=='client';}
  function verticalSurfaces(){return matchMedia('(min-width: 901px)').matches;}
  function resetCamera(){
    const compact=matchMedia('(max-width: 700px)').matches;
    fitScale=1;azimuth=compact?55:25;elevation=jointView?56:compact?48:32;
  }
  function selectEdge(index){
    selectedEdge=index;selectedVertex=null;
    selectedStrip=state.strips.find(p=>p.edgeIndex===index)?.id||null;
    selectedPart=selectedStrip||'top';
  }
  function syncActiveState(){const active=activeSurface();if(active)active.state=state;}
  function projectSnapshot(){syncActiveState();return clone(project);}
  function slab(){return state.slabs[state.material];}
  function palette(){return palettes.find(p=>p.id===state.material);}
  function canonical(points) {return G.signedArea(points)<0?points.slice().reverse():points;}
  function normalizeShape(points){return canonical(G.normalizePoints(points));}
  function stripById(id){return state.strips.find(p=>p.id===id);}
  function holeById(id){return state.holes.find(h=>h.id===id);}
  function holeName(h){return (h.type==='circle'?'Ümar ava':'Ristkülikava')+' '+(state.holes.indexOf(h)+1);}
  function holeCenter(h){return h.type==='circle'?{x:h.x,y:h.y}:{x:h.x+h.width/2,y:h.y+h.height/2};}
  function validHoles(){return state.holes.filter(h=>G.validateHole(state.points,h).valid);}
  function edgeLabel(i){return 'Serv '+(i+1)+' · '+fmt(G.edgeLength(state.points,i))+' mm';}
  function toast(message,action){
    const el=$('toast');el.replaceChildren();const text=document.createElement('span');text.textContent=message;el.append(text);
    if(action){const button=document.createElement('button');button.type='button';button.textContent=action.label;button.addEventListener('click',()=>{el.hidden=true;action.run();});el.append(button);}
    el.hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>el.hidden=true,action?12000:3600);
  }
  function persist(){
    syncActiveState();
    try{localStorage.setItem(STORE,JSON.stringify(project));}
    catch(e){if(!persistenceNotice){toast('Brauseri salvestusruum on täis. Salvesta projekt failina.');persistenceNotice=true;}}
  }
  function pushHistory(before){
    syncActiveState();if(JSON.stringify(before)===JSON.stringify(project))return;
    if($('toast').querySelector('button'))$('toast').hidden=true;
    history.push(before);if(history.length>30)history.shift();redo=[];persist();
  }
  function resetSurfaceUI(){
    if(document.activeElement?.closest('#panelContent'))document.activeElement.blur();
    draft=null;draftHover=null;gesture=null;sceneMap=null;slabMap=null;renderedFaces=[];meshCache=null;renderedDockMaterial=null;
    selectedHole=state.holes[0]?.id||null;selectEdge(0);selectedPart='top';fitScale=1;
    if($('costDialog').open)$('costDialog').close();
    $('panelContent').scrollTop=0;
  }
  function bindActiveSurface(){state=activeSurface()?.state||freshState();resetSurfaceUI();}
  function restoreProject(next){project=next;projectEpoch++;bindActiveSurface();}
  function cancelSurfaceInteraction(){
    if(['stock','hole','vertex'].includes(gesture?.kind)){state=gesture.before;syncActiveState();}
    gesture=null;draft=null;draftHover=null;
  }
  function change(fn, options={}){
    const before=projectSnapshot();
    try {fn();syncActiveState();ensurePlacements();pushHistory(before);if(options.render!==false)render();return true;}
    catch(e){restoreProject(before);toast(e.message||'Kontrolli sisestatud väärtust.');render();return false;}
  }
  function activateSurface(id, options={}){
    if(id===project.activeSurfaceId)return;
    cancelSurfaceInteraction();syncActiveState();S.activate(project,id);bindActiveSurface();ensurePlacements();persist();
    if(presenting&&!cost().valid){setView('workshop');toast('Selle tasapinna mõõdud vajavad parandamist.');}
    else render();
    if(options.center!==false)requestAnimationFrame(()=>centerActiveSurface(true));
  }
  function freshSurfaceState(){
    if(!activeSurface())return freshState();
    const next=freshState();next.material=state.material;next.rates=clone(state.rates);
    for(const p of palettes){
      const stock=state.slabs[p.id];
      for(const field of ['width','height','thickness','price','priceMode','priceOrigin','priceRevision','margin','gap','photo','texture'])next.slabs[p.id][field]=clone(stock[field]??null);
      next.slabs[p.id].remnant=clone(stock.remnant);
    }
    return next;
  }
  function addSurface(){
    if(!canManageSurfaces())return;
    cancelSurfaceInteraction();stopSurfaceScroll();
    change(()=>{S.add(project,freshSurfaceState());bindActiveSurface();});
  }
  function undoProject(){
    if(!canManageSurfaces()||!history.length)return;
    cancelSurfaceInteraction();stopSurfaceScroll();redo.push(projectSnapshot());restoreProject(history.pop());persist();render();$('toast').hidden=true;
  }
  function redoProject(){
    if(!canManageSurfaces()||!redo.length)return;
    cancelSurfaceInteraction();stopSurfaceScroll();history.push(projectSnapshot());restoreProject(redo.pop());persist();render();$('toast').hidden=true;
  }
  function removeSurface(id){
    if(!canManageSurfaces())return;
    const target=project.surfaces.find(surface=>surface.id===id);if(!target)return;
    cancelSurfaceInteraction();stopSurfaceScroll();
    const wasActive=id===project.activeSurfaceId;
    if(change(()=>{S.remove(project,id);projectEpoch++;if(wasActive)bindActiveSurface();})){
      $('surfaceDialog').close();toast(target.name+' eemaldatud.',{label:'Taasta',run:undoProject});
      requestAnimationFrame(()=>($('surfaceTrack').querySelector('[aria-selected="true"]')||$('addSurface')).focus({preventScroll:true}));
    }
  }
  function surfaceThumbnail(surface){
    const st=surface.state,b=G.bounds(st.points),padding=Math.max(b.width,b.height)*.06;
    const material=palettes.find(p=>p.id===st.material),stock=st.slabs[st.material],photo=stock.photo||material.photo,image=imageForMaterial(st);
    const pathFor=points=>points.map((p,i)=>(i?'L':'M')+p.x+' '+p.y).join(' ')+'Z';
    let contour=pathFor(st.points);for(const h of st.holes){try{contour+=pathFor(G.holePoints(h));}catch(e){}}
    const clip='surface-photo-'+surface.id;
    let texture='';
    if(image){
      const m=T.projectedImageTransform(textureFrame(st,image),stock.placements.top||{x:100,y:180,angle:0},{origin:{x:0,y:0},x:{x:1,y:0},y:{x:0,y:1}});
      texture='<image href="'+esc(photo)+'" width="'+image.naturalWidth+'" height="'+image.naturalHeight+'" transform="matrix('+[m.a,m.b,m.c,m.d,m.e,m.f].join(' ')+')"/>';
    }
    return '<svg viewBox="'+[b.minX-padding,b.minY-padding,b.width+padding*2,b.height+padding*2].join(' ')+'" aria-hidden="true" focusable="false"><defs><clipPath id="'+clip+'"><path d="'+contour+'" clip-rule="evenodd"/></clipPath></defs><path d="'+contour+'" fill="'+material.base+'" fill-rule="evenodd"/><g clip-path="url(#'+clip+')">'+texture+'</g><path d="'+contour+'" fill="none" stroke="#718087" stroke-width="'+Math.max(b.width,b.height)*.012+'" stroke-linejoin="round"/></svg>';
  }
  function renderSurfaces(){
    const track=$('surfaceTrack'),left=track.scrollLeft,top=track.scrollTop,next=document.createElement('div');next.id='surfaceTrack';next.className='surface-track';
    next.setAttribute('role','tablist');next.setAttribute('aria-label','Vali tasapind');next.setAttribute('aria-orientation',verticalSurfaces()?'vertical':'horizontal');
    next.innerHTML=project.surfaces.map(surface=>{
      const st=surface.state,b=G.bounds(st.points),material=palettes.find(p=>p.id===st.material),active=surface.id===project.activeSurfaceId;
      return '<div class="surface-item" role="presentation"><button type="button" id="surface-tab-'+surface.id+'" class="surface-card '+(active?'is-active':'')+'" role="tab" aria-selected="'+active+'" aria-controls="'+(view==='workshop'&&workshopTab!=='drawings'?'workshopContent':'stage')+'" aria-label="'+esc(surface.name)+'" title="'+esc(surface.name)+'" tabindex="'+(active?'0':'-1')+'" data-surface-id="'+surface.id+'"><span class="surface-thumbnail">'+surfaceThumbnail(surface)+'</span><span class="surface-card-copy"><strong>'+esc(surface.name)+'</strong><small>'+fmt(b.width)+' × '+fmt(b.height)+' mm · '+esc(material.name)+'</small></span></button>'+
        (canManageSurfaces()?'<button type="button" class="surface-remove" data-remove-surface-id="'+surface.id+'" aria-label="Eemalda '+esc(surface.name)+'" title="Eemalda '+esc(surface.name)+'"><svg viewBox="0 0 20 20" fill="none" aria-hidden="true"><path d="m6 6 8 8m0-8-8 8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button>':'')+'</div>';
    }).join('');
    morph(track,next);if(Math.abs(track.scrollLeft-left)>1)track.scrollLeft=left;if(Math.abs(track.scrollTop-top)>1)track.scrollTop=top;
    $('surfaceCount').textContent=(project.surfaces.findIndex(p=>p.id===project.activeSurfaceId)+1)+' / '+project.surfaces.length;
    $('addSurface').disabled=project.surfaces.length>=S.MAX_SURFACES;
    if(activeSurface())$('stage').setAttribute('aria-labelledby','surface-tab-'+project.activeSurfaceId);else $('stage').removeAttribute('aria-labelledby');
    const changed=renderedSurfaceId!==project.activeSurfaceId;renderedSurfaceId=project.activeSurfaceId;
    if(changed&&!carouselUserScroll)requestAnimationFrame(()=>centerActiveSurface(false));
  }
  function centerActiveSurface(animate=false){
    const track=$('surfaceTrack'),card=track.querySelector('[aria-selected="true"]');if(!card)return;
    carouselUserScroll=false;clearTimeout(carouselTimer);
    const tr=track.getBoundingClientRect(),cr=card.getBoundingClientRect();
    if(verticalSurfaces()){
      const shift=cr.top<tr.top+12?cr.top-tr.top-12:cr.bottom>tr.bottom-12?cr.bottom-tr.bottom+12:0;
      if(shift)track.scrollBy({top:shift,behavior:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
      return;
    }
    const left=track.scrollLeft+(cr.left+cr.width/2)-(tr.left+tr.width/2);
    track.scrollTo({left:Math.max(0,Math.min(track.scrollWidth-track.clientWidth,left)),behavior:animate&&!matchMedia('(prefers-reduced-motion: reduce)').matches?'smooth':'instant'});
  }
  function stopSurfaceScroll(){
    carouselUserScroll=false;carouselGesture=null;clearTimeout(carouselTimer);
    const track=$('surfaceTrack');track.style.scrollSnapType='';track.scrollTo({left:track.scrollLeft,top:track.scrollTop,behavior:'instant'});
  }
  function settleSurfaceScroll(){
    clearTimeout(carouselTimer);
    if(verticalSurfaces())return;
    carouselTimer=setTimeout(()=>{
      if(!carouselUserScroll||carouselGesture)return;
      const track=$('surfaceTrack'),r=track.getBoundingClientRect(),center=r.left+r.width/2;
      const cards=[...track.querySelectorAll('[data-surface-id]')],maxScroll=track.scrollWidth-track.clientWidth;
      if(!cards.length||maxScroll<=1){carouselUserScroll=false;return;}
      const closest=track.scrollLeft<=2?{card:cards[0]}:track.scrollLeft>=maxScroll-2?{card:cards[cards.length-1]}:cards.reduce((best,card)=>{
        const b=card.getBoundingClientRect(),distance=Math.abs(b.left+b.width/2-center);
        return !best||distance<best.distance?{card,distance}:best;
      },null);
      if(closest)activateSurface(closest.card.dataset.surfaceId,{center:false});
      carouselUserScroll=false;centerActiveSurface(true);
    },160);
  }
  function automaticStripPlacement(strip) {
    const base=slab().placements.top || {x:100,y:180,angle:0};
    const a=state.points[strip.edgeIndex], b=state.points[(strip.edgeIndex+1)%state.points.length];
    const len=G.distance(a,b), t={x:(b.x-a.x)/len,y:(b.y-a.y)/len}, n={x:t.y,y:-t.x};
    const local={x:a.x+t.x*strip.offset+n.x*slab().gap,y:a.y+t.y*strip.offset+n.y*slab().gap};
    const q=G.transformPoint(local,base);
    return {x:q.x,y:q.y,angle:base.angle+Math.atan2(n.y,n.x)*180/Math.PI};
  }
  function ensurePlacements(){
    if(!activeSurface())return;
    const s=slab();if(!s.placements)s.placements={};
    if(!s.placements.top)s.placements.top={x:100,y:180,angle:0};
    for(const strip of state.strips)if(!s.placements[strip.id]&&G.validatePanel(state.points,strip).valid)s.placements[strip.id]=automaticStripPlacement(strip);
    if(!parts().some(p=>p.id===selectedPart))selectedPart='top';
    if(selectedEdge==null||selectedEdge>=state.points.length)selectedEdge=0;
    if(selectedVertex!=null&&selectedVertex>=state.points.length)selectedVertex=null;
    if(selectedHole&&!holeById(selectedHole))selectedHole=state.holes[0]?.id||null;
  }
  function updateFollowingStrips(){
    for(const s of state.strips)if(s.follow&&s.edgeIndex<state.points.length)s.length=Math.max(1,G.edgeLength(state.points,s.edgeIndex)-s.offset);
  }
  function parts(){
    const result=[{id:'top',name:'Pealispind',points:state.points,stockPoints:state.points,toWorld:p=>({x:p.x,y:p.y,z:0}),normal:{x:0,y:0,z:1}}];
    const stockBounds=assemblyMesh().stockBounds||{};
    for(const p of state.strips){
      if(!G.validatePanel(state.points,p).valid)continue;
      const a=state.points[p.edgeIndex],b=state.points[(p.edgeIndex+1)%state.points.length],l=G.distance(a,b);
      const bounds=stockBounds[p.id],points=G.rectanglePoints(p.drop,p.length);
      const stockPoints=bounds?G.rectanglePoints(p.drop,bounds.requiredLengthMm).map(q=>({x:q.x,y:q.y-bounds.extensionStartMm})):points;
      result.push({id:p.id,name:'Serv '+(p.edgeIndex+1),points,stockPoints,stockBounds:bounds,
        toWorld:q=>G.panelAssemblyPoint(state.points,p,{x:q.y,y:q.x}),normal:{x:(b.y-a.y)/l,y:-(b.x-a.x)/l,z:0},strip:p});
    }
    return result;
  }
  function assemblyMesh(){
    const key=JSON.stringify([state.points,state.strips,slab().thickness]);
    if(!meshCache||meshCache.key!==key)meshCache={key,value:M.build(state.points,state.strips,slab().thickness)};
    return meshCache.value;
  }
  function checks(){
    const errors=[],warnings=[],poly=G.validatePolygon(state.points);
    if(!poly.valid)errors.push(...poly.errors.map(e=>e.message));
    const hc=G.validateHoles(state.points,state.holes);if(!hc.valid)errors.push(...hc.errors.map(e=>e.message));
    for(const p of state.strips){const c=G.validatePanel(state.points,p);if(!c.valid)errors.push('Serv '+(p.edgeIndex+1)+': '+c.errors[0].message);}
    for(let i=0;i<state.strips.length;i++)for(let j=i+1;j<state.strips.length;j++){
      const a=state.strips[i],b=state.strips[j];
      if(a.edgeIndex===b.edgeIndex&&Math.min(a.offset+a.length,b.offset+b.length)>Math.max(a.offset,b.offset)+.001)errors.push('Kaks serva kattuvad samal serval.');
    }
    if(!errors.length){
      const mesh=assemblyMesh();
      if(!mesh.valid)errors.push(...(mesh.errors?.length?mesh.errors:['Liite mõõdud ei sobi plaadi paksusega.']).map(e=>typeof e==='string'?e:e.message));
      if(mesh.valid&&state.holes.length){
        const underside=mesh.faces.find(f=>f.partId==='top'&&f.kind==='bottom');
        if(underside&&!G.validateHoles(underside.vertices.map(p=>({x:p.x,y:p.y})),state.holes).valid)errors.push('Ava ulatub kaldliite sisse. Nihuta ava servast kaugemale.');
      }
      warnings.push(...(mesh.warnings||[]).filter(e=>e.code!=='STOCK_EXTENSION').map(e=>typeof e==='string'?e:e.code==='NON_RIGHT_ANGLE'?'Külgede otsaliite lõikepinna nurk on '+fmt(90-e.bevelDeg,2)+'°.':e.message));
    }
    const validParts=parts(),placed=[];
    for(const p of validParts){
      const result=G.validatePlacement(p.stockPoints,slab().placements[p.id],slab());
      if(!result.valid)warnings.push(p.name+': '+result.errors[0].message);
      if(result.points)placed.push({part:p,points:result.points});
    }
    for(let i=0;i<placed.length;i++)for(let j=i+1;j<placed.length;j++){
      if(G.polygonsOverlap(placed[i].points,placed[j].points))warnings.push(placed[i].part.name+' ja '+placed[j].part.name+' kattuvad plaadil.');
    }
    return {errors:[...new Set(errors)],warnings:[...new Set(warnings)],poly};
  }
  function cost(){
    const c=checks();if(c.errors.length)return {valid:false,errors:c.errors};
    const q=G.fabricationQuantities(state.points,state.strips,state.holes);
    if(!q.valid)return {valid:false,errors:q.errors};
    const s=slab(),r=state.rates,stockArea=s.width*s.height/1e6*s.quantity;
    const blanks=Object.values(assemblyMesh().stockBounds||{});
    const blankAllowanceAreaM2=blanks.reduce((sum,b)=>sum+(b.extensionStartMm+b.extensionEndMm)*b.requiredDropMm/1e6,0);
    const blankCutAllowanceM=blanks.reduce((sum,b)=>sum+b.extensionStartMm+b.extensionEndMm,0)/1000;
    // Conservative blank envelope: extend the existing top-bevel and bottom
    // passes, without adding a second perimeter, setups or glue seams.
    q.nominalMiterCutM=q.miterCutM;q.nominalStraightCutM=q.straightCutM;
    q.miterCutM+=blankCutAllowanceM;q.straightCutM+=blankCutAllowanceM;
    q.stripCutM+=2*blankCutAllowanceM;q.totalContourM+=2*blankCutAllowanceM;
    q.blankCutAllowanceM=blankCutAllowanceM;
    const grossDetailArea=G.area(state.points)/1e6+q.stripAreaM2;
    // Reserve the entire rectangular blank allowance; its offcuts are not credited.
    const remnantArea=Math.max(0,stockArea-q.netAreaM2-blankAllowanceAreaM2);
    const freeEdge=Math.max(0,q.outerCutM-q.topMiterJointM);
    const cutCount=state.fabrication.manualCutCount?state.fabrication.cutCount:q.autoCutCount;
    const glueLength=q.glueLengthM+state.fabrication.extraGlueM;
    const result=G.calculateCost({slabWidth:s.width,slabHeight:s.height,slabPrice:s.price,priceMode:s.priceMode,quantity:s.quantity,
      netAreaM2:q.netAreaM2,finishedEdgeM:freeEdge,edgeRate:r.edge,miterLengthM:q.miterJointM,miterRate:r.miter,
      straightCutM:q.straightCutM,cutRate:r.cut,cutCount,cutSetupRate:r.cutSetup,miterCutM:q.miterCutM,miterCutRate:r.miterCut,
      glueLengthM:glueLength,glueRate:r.glue,cutoutCount:q.cutoutCount,cutoutUnitCost:r.cutout,otherCost:r.other,profitMargin:r.profitMargin,vatRate:r.vat,
      remnantEnabled:s.remnant.enabled,remnantAreaM2:remnantArea,remnantRate:s.remnant.rate});
    return {...result,quantities:q,topArea:q.topAreaM2,stripArea:q.stripAreaM2,miter:q.miterJointM,freeEdge,cutCount,glueLength,remnantArea,grossDetailArea,blankAllowanceAreaM2,needsMoreArea:q.netAreaM2+blankAllowanceAreaM2>stockArea};
  }
  function projectCosts(){
    const savedState=state,savedMesh=meshCache,rows=[];
    try{
      for(const surface of project.surfaces){
        state=surface.state;meshCache=null;
        let estimate;try{estimate=cost();}catch(e){estimate={valid:false,errors:['Kontrolli selle tasapinna mõõte.']};}
        rows.push({surface,cost:estimate});
      }
    }finally{state=savedState;meshCache=savedMesh;}
    const valid=rows.length>0&&rows.every(row=>row.cost.valid);
    return {rows,valid,total:valid?rows.reduce((sum,row)=>sum+row.cost.total,0):null};
  }
  function costRow(label,value,cls=''){
    return '<div class="cost-row '+cls+'"><span>'+label+'</span><strong>'+value+'</strong></div>';
  }
  function renderWorkshop(){
    if(!activeSurface()||view!=='workshop'||workshopTab==='drawings')return;
    const c=cost(),b=G.bounds(state.points),stock=slab(),q=c.quantities,summary=projectCosts(),ch=checks();
    let out='<header class="workshop-header"><div><p class="eyebrow">TÖÖKOJA VAADE</p><h1>'+esc(activeSurface().name)+'</h1><p>'+esc(palette().name)+' · '+fmt(b.width)+' × '+fmt(b.height)+' × '+fmt(stock.thickness)+' mm</p></div><div class="workshop-summary"><span>Tasapinna hind</span><strong>'+ (c.valid?money(c.total):'—')+'</strong><small>KM '+fmt(state.rates.vat)+'%</small></div></header>';
    if(!c.valid){
      out+=notice((c.errors||['Kontrolli mõõte.']).join(' '),'is-error');
    }else if(workshopTab==='overview'){
      const stat=(label,value)=>'<div class="stat-card"><span>'+label+'</span><strong>'+value+'</strong></div>';
      out+='<div class="stat-grid">'+stat('Detailide pindala',fmt(c.netAreaM2,2)+' m²')+
        stat('Lõikepikkus',fmt(q.straightCutM+q.miterCutM,2)+' m')+
        stat('Liimvuugid',fmt(c.glueLength,2)+' m')+
        stat('Arvutatud jääk',fmt(c.remnantArea,2)+' m²')+'</div>';
      out+='<div class="overview-grid"><section class="overview-card"><h2>Kuju ja detailid</h2>'+
        costRow('Kuju',{rectangle:'Ristkülik',l:'L-kuju',custom:'Vaba kontuur'}[state.shapeType])+
        costRow('Mõõdud',fmt(b.width)+' × '+fmt(b.height)+' mm')+
        costRow('Paksus',fmt(stock.thickness)+' mm')+
        costRow('Servad',state.strips.length+' tk')+costRow('Avad',state.holes.length+' tk')+
        '<button type="button" class="btn btn-outline" data-workshop-open="drawings">Vaata jooniseid</button></section>'+
        '<section class="overview-card"><h2>Valmistamine</h2>'+
        costRow('Tavalõiked 90°',fmt(q.straightCutM,2)+' m')+
        costRow('Kaldlõiked',fmt(q.miterCutM,2)+' m')+
        costRow('Lõigete arv',c.cutCount+' tk'+(state.fabrication.manualCutCount?'':' · hinnang'))+
        costRow('Liimvuugid',fmt(c.glueLength,2)+' m')+
        costRow('Plaat',fmt(stock.width)+' × '+fmt(stock.height)+' mm · '+stock.quantity+' tk')+'</section></div>';
    }else{
      out+='<div class="overview-grid"><section class="overview-card"><h2>Materjal</h2>'+
        costRow('Plaat · '+fmt(stock.width)+' × '+fmt(stock.height)+' mm',stock.quantity+' tk')+
        costRow('Ruutmeetrihind',money(c.costPerM2)+'/m²')+
        costRow('Plaatide ostukulu',money(c.grossMaterialCost))+
        costRow('Detailid',fmt(c.netAreaM2,3)+' m²')+costRow('Arvutatud jääk',fmt(c.remnantArea,3)+' m²')+
        (stock.remnant.enabled?costRow('Jäägi väärtus · '+money(stock.remnant.rate)+'/m²','−'+money(c.remnantCredit),'credit'):costRow('Jäägi tagasiarvestus','Väljas'))+
        costRow('Materjal kokku',money(c.netMaterialCost),'subtotal')+'</section>'+
        '<section class="overview-card"><h2>Valmistamine</h2>'+
        costRow('Tavalõiked · '+fmt(q.straightCutM,2)+' m',money(c.cutCost))+
        costRow('Kaldlõiked · '+fmt(q.miterCutM,2)+' m',money(c.miterCutCost))+
        costRow('Lõike alustamine · '+c.cutCount+' tk',money(c.cutSetupCost))+
        costRow('Liim ja töö · '+fmt(c.glueLength,2)+' m',money(c.glueCost))+
        costRow('Serva viimistlus',money(c.edgeCost))+
        costRow('Avade lisatöötlus',money(c.cutoutCost))+
        (state.rates.miter?costRow('Muu liitetöö',money(c.miterCost)):'')+
        costRow('Muud kulud',money(c.otherCost))+'</section></div>'+
        '<section class="cost-summary">'+costRow('Omahind',money(c.costExVat))+costRow('Kasum · '+fmt(c.profitMargin,1)+'% müügihinnast',money(c.profitAmount))+costRow('Müügihind KM-ta',money(c.totalExVat))+costRow('KM '+fmt(state.rates.vat,1)+'%',money(c.vatAmount))+costRow('Tasapind kokku',money(c.total),'total')+'</section>'+
        '<button type="button" class="btn btn-quiet" data-action="show-cost">Arvestuse üksikasjad</button>';
    }
    if(ch.errors.length&&c.valid)out+=notice(ch.errors.join(' '),'is-error');
    if(ch.warnings.length)out+=notice(ch.warnings.join(' '),'is-warning');
    if(c.needsMoreArea)out+=notice('Detailide pindala ületab sisestatud plaatide pindala. Kontrolli plaadi mõõte ja kogust.','is-warning');
    if(summary.rows.length>1){
      out+='<section class="overview-card project-overview"><div class="section-head"><h2>Projekt</h2><strong>'+(summary.valid?money(summary.total):'Kontrolli mõõte')+'</strong></div>'+
        '<div class="workshop-table-wrap"><table class="workshop-table"><thead><tr><th>Tasapind</th><th>Materjal</th><th>Mõõdud</th><th>Lõpphind</th></tr></thead><tbody>'+
        summary.rows.map(({surface,cost:estimate})=>{
          const st=surface.state,bounds=G.bounds(st.points),material=palettes.find(p=>p.id===st.material);
          return '<tr class="'+(surface.id===project.activeSurfaceId?'is-active':'')+'"><td><button type="button" class="table-surface" data-select-surface="'+surface.id+'" aria-current="'+(surface.id===project.activeSurfaceId?'true':'false')+'">'+esc(surface.name)+'</button></td><td>'+esc(material.name)+'</td><td>'+fmt(bounds.width)+' × '+fmt(bounds.height)+' mm</td><td>'+(estimate.valid?money(estimate.total):'—')+'</td></tr>';
        }).join('')+'</tbody></table></div><p class="section-note">Plaatide kulu arvestatakse iga tasapinna kohta eraldi.</p></section>';
    }
    out+='<p class="workshop-note">Muudetavate ühikuhindadega eelarve. Lõikejärjekord ja tootmise lisatööd tuleb kinnitada.</p>';
    $('workshopContent').innerHTML=out;
  }
  function input(label,key,value,unit='mm',min=0,max=100000,step=1){
    const digits=step===.01?2:3,actualStep=['slab.quantity','fabrication.cutCount'].includes(key)?1:'any';
    return '<label class="field"><span>'+label+'</span><div class="input-wrap"><input type="number" inputmode="decimal" data-key="'+key+'" value="'+Number(value.toFixed?value.toFixed(digits):value)+'" min="'+min+'" max="'+max+'" step="'+actualStep+'" aria-label="'+label+'"><small>'+unit+'</small></div></label>';
  }
  function select(label,key,value,options){
    return '<label class="field"><span>'+label+'</span><select data-key="'+key+'" aria-label="'+label+'">'+options.map(o=>'<option value="'+esc(o[0])+'"'+(String(o[0])===String(value)?' selected':'')+'>'+esc(o[1])+'</option>').join('')+'</select></label>';
  }
  function button(label,action,cls='btn btn-quiet',extra=''){return '<button type="button" class="'+cls+'" data-action="'+action+'" '+extra+'>'+label+'</button>';}
  function notice(message,kind=''){return '<div class="notice '+kind+'">'+esc(message)+'</div>';}
  function shapeCards(){
    const icons={rectangle:'<rect x="3" y="6" width="32" height="18"/>',l:'<path d="M3 3h31v10H15v13H3z"/>',custom:'<path d="M3 5h24q12 4 5 15l-9 5H3z"/>'};
    return '<div class="shape-options">'+[['rectangle','Ristkülik'],['l','L-kuju'],['custom','Joonista ise']].map(([key,title])=>'<button type="button" data-action="shape-'+key+'" class="'+(state.shapeType===key?'is-active':'')+'"><svg viewBox="0 0 38 29" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3">'+icons[key]+'</svg><span>'+title+'</span></button>').join('')+'</div>';
  }
  function stripControls(){
    const edge=selectedEdge??0,segments=state.strips.filter(p=>p.edgeIndex===edge);
    const p=segments.find(p=>p.id===selectedStrip)||segments[0];
    selectedStrip=p?.id||null;
    let out='<section class="panel-section edge-section">'+
      select('Valitud külg','edge.selection',edge,state.points.map((q,i)=>[i,edgeLabel(i)]))+
      '<label class="edge-toggle"><span>Lisa serv</span><input type="checkbox" role="switch" data-key="edge.enabled" aria-label="Lisa serv" '+(p?'checked':'')+(segments.length>1?' disabled':'')+'><span class="toggle-switch" aria-hidden="true"></span></label>';
    if(p){
      if(segments.length>1)out+=select('Serva osa','selectedStrip',p.id,segments.map((part,i)=>[part.id,'Osa '+(i+1)+' · '+fmt(part.length)+' mm']));
      out+='<div class="edge-controls"><div class="field-grid">'+input('Algus','strip.offset',p.offset)+
        input('Pikkus','strip.length',p.length,'mm',1)+input('Sügavus alla','strip.drop',p.drop,'mm',slab().thickness,2000)+
        '<div class="field"><span>Ülaliide</span><div class="fixed-value">45°</div></div></div>'+
        '<div class="button-row">'+button('Kogu külg','full-edge')+(segments.length>1?button('Eemalda osa','remove-strip','btn btn-quiet danger'):'')+'</div></div>';
    }
    return out+'</section>';
  }
  function holeControls(){
    let out='<details class="panel-section" id="holesSection"'+(selectedHole?' open':'')+'><summary>Avad'+(state.holes.length?' · '+state.holes.length:'')+'</summary>';
    out+='<div class="button-row">'+button('Ristkülik','add-rect-hole','btn btn-outline')+button('Ümar ava','add-circle-hole','btn btn-outline')+'</div>';
    out+='<div class="strip-list hole-list">'+state.holes.map(h=>'<button type="button" class="strip-item '+(h.id===selectedHole?'is-active':'')+'" data-action="select-hole" data-id="'+h.id+'"><span>'+holeName(h)+'</span><small>'+(h.type==='circle'?'Ø '+fmt(h.diameter):fmt(h.width)+' × '+fmt(h.height))+' mm</small></button>').join('')+'</div>';
    const h=holeById(selectedHole);
    if(h){
      out+='<div class="field-grid">'+(h.type==='circle'?input('Läbimõõt','hole.diameter',h.diameter,'mm',1,5000):input('Ava laius','hole.width',h.width,'mm',1,5000)+input('Ava sügavus','hole.height',h.height,'mm',1,5000))+
        input(h.type==='circle'?'Keskpunkt X':'Ava X','hole.x',h.x,'mm',0,10000)+input(h.type==='circle'?'Keskpunkt Y':'Ava Y','hole.y',h.y,'mm',0,10000)+'</div>';
      out+=button('Eemalda ava','remove-hole','btn btn-quiet danger');
    }
    return out+'</details>';
  }
  function shapePanel(){
    const b=G.bounds(state.points);
    let out='<div class="panel-heading"><h2>Kuju ja servad</h2></div><section class="panel-section">'+shapeCards()+
      '<div class="field-grid">'+input('Pikkus','shape.width',b.width,'mm',50,10000)+input('Sügavus','shape.depth',b.height,'mm',50,10000)+input('Paksus','slab.thickness',slab().thickness,'mm',3,100)+'</div>';
    if(state.shapeType==='l')out+='<div class="field-grid">'+input('Püstharu laius','shape.armX',state.armX,'mm',50,b.width-1)+input('Rõhtharu sügavus','shape.armY',state.armY,'mm',50,b.height-1)+'</div>';
    out+='</section>';
    if(draft){
      out+='<section class="panel-section"><h3>Uus kontuur</h3><p class="section-note">Märgi nurgad ja sulge kontuur alguspunktis.</p><div class="button-row">'+button('Sulge kontuur','finish-draft','btn btn-dark')+button('Võta punkt tagasi','draft-back')+button('Loobu','cancel-draft')+'</div></section>';
    }else{
      out+=stripControls();
      if(selectedVertex!=null&&state.points[selectedVertex]){
        const p=state.points[selectedVertex];
        out+='<section class="panel-section"><h3>Nurk '+(selectedVertex+1)+'</h3><div class="field-grid">'+input('X-koordinaat','vertex.x',p.x,'mm',0,10000)+input('Y-koordinaat','vertex.y',p.y,'mm',0,10000)+'</div>'+button('Eemalda nurk','delete-vertex','btn btn-quiet danger')+'</section>';
      }
      out+=holeControls()+'<details class="panel-section" id="contourDetails"><summary>Täpsemalt</summary>'+
        select('Haakumine','snap',state.snap,[[0,'Vaba'],[10,'10 mm'],[25,'25 mm'],[50,'50 mm'],[100,'100 mm']])+
        select('Vaba serva viimistlus','finish',state.finish,[['straight','Sirge'],['chamfer','Väike faas'],['round','Ümardatud']])+
        '<div class="button-row">'+button('Lisa vahepunkt','add-vertex')+button('Joonista uus kontuur','start-draft')+'</div></details>';
    }
    return out;
  }
  function materialReference(){
    const material=palette();
    return '<details class="material-reference" id="materialReference"><summary>Alghind ja materjalifoto</summary><p><strong>'+money(material.priceM2)+'/m²</strong> · '+material.referenceThickness+' mm · '+material.priceDate+'</p><p>'+esc(material.priceScope)+'</p><p><a href="'+esc(material.priceUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(material.priceSource)+'</a></p><p><a href="'+esc(material.photoUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(material.photoSource)+'</a></p><p>Konkreetse plaadi muster, mõõdud ja hind tuleb tarnijaga kinnitada.</p></details>';
  }
  function slabPanel(){
    const s=slab(),p=parts().find(p=>p.id===selectedPart)||parts()[0],pl=s.placements[p.id],texture=textureSettings(),image=imageForMaterial();
    const photoHeight=image?texture.widthMm*image.naturalHeight/image.naturalWidth:null;
    let out='<div class="panel-heading"><h2>Plaadipaigutus</h2><p>'+esc(palette().name)+'</p></div>'+
      '<section class="panel-section">'+select('Detail','selectedPart',p.id,parts().map(part=>[part.id,part.name]))+
      '<div class="field-grid">'+input('Asukoht X','placement.x',pl.x,'mm',-10000,10000)+input('Asukoht Y','placement.y',pl.y,'mm',-10000,10000)+input('Pööre','placement.angle',pl.angle,'°',-3600,3600)+'</div>'+
      '<div class="button-row">'+button('Pööra 90°','rotate-part')+button('Joonda servad','align-strips')+'</div></section>';
    out+='<details class="panel-section" id="slabDimensions" open><summary>Plaadi mõõdud</summary><div class="field-grid">'+input('Plaadi pikkus','slab.width',s.width,'mm',100,10000)+input('Plaadi laius','slab.height',s.height,'mm',100,10000)+input('Paksus','slab.thickness',s.thickness,'mm',3,100)+input('Servavaru','slab.margin',s.margin,'mm',0,1000)+input('Detailide vahe','slab.gap',s.gap,'mm',0,100)+'</div></details>';
    out+='<details class="panel-section" id="slabPhoto" open><summary>Foto ja mõõtkava</summary>'+
      '<div class="field-grid">'+input('Fotol kujutatud laius','texture.widthMm',texture.widthMm,'mm',50,100000)+
      '<div class="field"><span>Kõrgus proportsioonis</span><div class="fixed-value">'+(photoHeight?fmt(photoHeight,1)+' mm':'—')+'</div></div></div>'+
      '<p class="section-note">'+(texture.origin==='preview'?'Näidisfoto. Algne mõõtkava on illustratiivne.':'Foto laius määrab mustri mõõtkava.')+' Plaadi mõõdud mustrit ei venita.</p>'+
      '<details class="photo-position" id="photoPosition"><summary>Foto asukoht</summary><div class="field-grid">'+input('Foto X','texture.offsetX',texture.offsetX,'mm',-100000,100000)+input('Foto Y','texture.offsetY',texture.offsetY,'mm',-100000,100000)+input('Foto pööre','texture.rotationDeg',texture.rotationDeg,'°',-3600,3600)+'</div></details>'+
      '<div class="button-row">'+button('Laadi foto','upload-photo','btn btn-outline')+(s.photo?button('Eemalda foto','remove-photo','btn btn-quiet danger'):button('Taasta mõõtkava','reset-texture'))+'</div>'+
      (s.photo?'<p class="section-note">Kasuta otsevaates fotot. Sisesta fotol kujutatud ala tegelik laius.</p>':'')+
      (s.photo&&imageCache.get(s)?.complete&&!imageCache.get(s)?.naturalWidth?notice('Plaadifotot ei saanud avada. Laadi uus foto.','is-error'):'')+
      (!photoCoverage()?notice('Foto ei kata kõiki detaile. Kohanda foto laiust või asukohta.','is-warning'):'')+'</details>';
    if(p.stockBounds?.maxExtensionMm>0)out+='<p class="section-note">Liite toorik '+fmt(p.stockBounds.requiredLengthMm,1)+' × '+fmt(p.stockBounds.requiredDropMm)+' mm. Lisavaru sisaldub paigutuses ja jäägi arvestuses.</p>';
    const ch=checks();if(ch.warnings.length)out+=notice(ch.warnings[0],'is-warning');
    return out;
  }
  function pricingPanel(){
    const s=slab(),material=palette(),c=cost(),q=c.quantities;
    let out='<div class="panel-heading"><h2>Hinnad</h2><p>'+esc(material.name)+'</p></div><section class="panel-section">'+
      select('Hinna alus','slab.priceMode',s.priceMode,[['slab','Terve plaat'],['m2','Ruutmeeter']])+
      '<div class="field-grid">'+input(s.priceMode==='slab'?'Plaadi hind':'Ruutmeetri hind','slab.price',s.price,s.priceMode==='slab'?'€/plaat':'€/m²',0,100000,.01)+input('Plaatide arv','slab.quantity',s.quantity,'tk',1,99,1)+'</div>'+
      '<div class="price-reference"><span>'+(s.priceOrigin==='reference'?'Alghind':'Sinu hind')+' · KM-ta</span>'+button('Taasta alghind','reset-price','btn btn-quiet btn-small')+'</div>'+
      (s.thickness!==material.referenceThickness?'<p class="section-note">Alghind on 20 mm plaadile. Muu paksuse hind sisesta tarnija pakkumisest.</p>':'')+materialReference()+'</section>';
    out+='<details class="panel-section" id="cuttingSection" open><summary>Lõiked ja liim</summary><div class="field-grid">'+
      input('Tavalõige 90°','rates.cut',state.rates.cut,'€/m',0,10000,.01)+input('Lõike alustamine','rates.cutSetup',state.rates.cutSetup,'€/lõige',0,10000,.01)+
      input('Kaldlõige','rates.miterCut',state.rates.miterCut,'€/m',0,10000,.01)+input('Liim koos tööga','rates.glue',state.rates.glue,'€/m',0,10000,.01)+'</div>';
    out+='<label class="check-row"><input type="checkbox" data-key="fabrication.manualCutCount" '+(state.fabrication.manualCutCount?'checked':'')+'> Määran lõigete arvu ise</label>';
    if(state.fabrication.manualCutCount)out+=input('Lõigete arv','fabrication.cutCount',state.fabrication.cutCount,'tk',0,10000,1);
    else if(q)out+='<p class="section-note">Arvestuslikult '+q.autoCutCount+' lõiget · '+fmt(c.glueLength,2)+' m liimvuuke.</p>';
    out+=input('Lisaliimvuugid','fabrication.extraGlueM',state.fabrication.extraGlueM,'m',0,10000,.01)+'</details>';
    out+='<details class="panel-section" id="remnantSection"><summary>Jäägi tagasiarvestus</summary>';
    if(c.valid)out+='<div class="data-line"><span>Arvutatud jääk</span><strong>'+fmt(c.remnantArea,3)+' m²</strong></div>';
    out+='<label class="check-row"><input type="checkbox" data-key="remnant.enabled" '+(s.remnant.enabled?'checked':'')+'> Arvesta jäägi väärtust</label>';
    if(s.remnant.enabled){
      out+=input('Jäägi ühikuhind','remnant.rate',s.remnant.rate,'€/m²',0,100000,.01);
      if(c.valid)out+='<div class="data-line credit"><span>Tagasiarvestus</span><strong>−'+money(c.remnantCredit)+'</strong></div>';
    }
    out+='<p class="section-note">Plaadi pindala miinus detailid ja liidete toorikuvaru. Avade tükid sisalduvad; saetee ja praak ei ole maha arvatud.</p>';
    if(c.valid&&s.remnant.enabled&&c.remnantValueCapped)out+=notice('Tagasiarvestus on piiratud plaatide ostukuluga.','is-warning');
    out+='</details><details class="panel-section" id="finishingSection"><summary>Viimistlus ja lisad</summary><div class="field-grid">'+
      input('Vaba ülaserv','rates.edge',state.rates.edge,'€/m',0,10000,.01)+input('Ava lisatöötlus','rates.cutout',state.rates.cutout,'€/tk',0,10000,.01)+
      input('Muu liitetöö','rates.miter',state.rates.miter,'€/m',0,10000,.01)+input('Muud kulud','rates.other',state.rates.other,'€',0,100000,.01)+'</div></details>'+
      '<section class="panel-section"><h3>Kasum ja käibemaks</h3><div class="field-grid">'+input('Kasumimarginaal','rates.profitMargin',state.rates.profitMargin,'%',0,99.9,.1)+input('Käibemaks','rates.vat',state.rates.vat,'%',0,100,.1)+'</div><p class="section-note">Marginaal on kasumi osakaal müügihinnast enne käibemaksu.</p></section>';
    return out;
  }
  function morph(current,next){
    if(current.nodeType===3){if(current.nodeValue!==next.nodeValue)current.nodeValue=next.nodeValue;return;}
    if(current.nodeType!==1)return;
    const active=current===document.activeElement&&current.getAttribute('data-key')===next.getAttribute('data-key');
    for(const a of [...current.attributes])if(!next.hasAttribute(a.name)&&!(active&&a.name==='value'))current.removeAttribute(a.name);
    for(const a of [...next.attributes])if(!(active&&a.name==='value')&&current.getAttribute(a.name)!==a.value)current.setAttribute(a.name,a.value);
    for(let i=0;i<next.childNodes.length;i++){
      const n=next.childNodes[i],old=current.childNodes[i];
      if(!old)current.appendChild(n.cloneNode(true));
      else if(old.nodeType!==n.nodeType||old.nodeName!==n.nodeName)current.replaceChild(n.cloneNode(true),old);
      else morph(old,n);
    }
    while(current.childNodes.length>next.childNodes.length)current.lastChild.remove();
    if(current.tagName==='INPUT'){if(!active)current.value=next.value;current.checked=next.checked;}
    if(current.tagName==='SELECT'&&!active)current.value=next.value;
  }
  function renderPanel(){
    if(!activeSurface()||!isEditing())return;
    const detailState=[...$('panelContent').querySelectorAll('details')].map(e=>({label:e.id||e.querySelector('summary')?.textContent,open:e.open}));
    const next=document.createElement('div');next.id='panelContent';next.className='panel-content';
    next.innerHTML=editTab==='shape'?shapePanel():editTab==='slab'?slabPanel():pricingPanel();
    const c=checks();if(c.errors.length)next.insertAdjacentHTML('beforeend',notice(c.errors[0],'is-error'));
    morph($('panelContent'),next);
    for(const d of $('panelContent').querySelectorAll('details')){const old=detailState.find(p=>p.label===(d.id||d.querySelector('summary')?.textContent));if(old)d.open=old.open;}
  }
  function renderDock(){
    $('activeMaterialName').textContent=palette().name;
    $('activeMaterialInfo').textContent=fmt(slab().thickness)+' mm · '+(slab().photo?'sinu plaadifoto':palette().illustrativePhoto?'illustratiivne kivimuster':'materjalifoto');
    const oldScroll=$('materialTrack').scrollLeft;
    // Keep saved catalogue materials available while the showcase dock stays at 14.
    const dockPalettes=palettes.filter(p=>(!p.archived&&p.replaces!==state.material)||p.id===state.material);
    $('materialTrack').innerHTML=dockPalettes.map(p=>'<button type="button" class="material-swatch '+(p.id===state.material?'is-active':'')+'" data-material="'+p.id+'" title="'+esc(p.name)+'" aria-label="'+esc(p.name)+'" aria-pressed="'+(p.id===state.material)+'"><img alt="" src="'+esc(state.slabs[p.id].photo||p.photo)+'"><span class="material-name">'+esc(p.name)+'</span></button>').join('');
    $('materialTrack').scrollLeft=oldScroll;
    if(!$('materialTrack').clientWidth){renderedDockMaterial=null;return;}
    if(renderedDockMaterial!==state.material){
      const track=$('materialTrack'),active=track.querySelector('[aria-pressed="true"]');
      const bounds=track.getBoundingClientRect(),selected=active?.getBoundingClientRect();
      if(selected){
        const shift=selected.left<bounds.left+9?selected.left-bounds.left-9:selected.right>bounds.right-9?selected.right-bounds.right+9:0;
        if(shift)track.scrollLeft+=shift;
      }
      renderedDockMaterial=state.material;
    }
  }
  function renderCost(){
    const c=cost(),ch=checks();
    $('footerLabel').textContent=project.surfaces.length>1?'Aktiivse tasapinna hind':'Arvestus kokku';
    $('presentationPrice').setAttribute('aria-label',activeSurface().name+' · lõpphind');
    $('footerValue').textContent=c.valid?money(c.total):'Kontrolli mõõte';
    const summary=projectCosts();
    $('presentationTotal').textContent=summary.valid?money(summary.total):'—';
    $('presentationLabel').textContent=project.surfaces.length>1?'Projekt kokku':'Lõpphind';
    $('presentationPrice').setAttribute('aria-label',(project.surfaces.length>1?'Projekt kokku':activeSurface().name+' · lõpphind'));

    $('footerDetail').textContent=c.valid?fmt(slab().quantity)+' plaat'+(slab().quantity===1?'':'i')+' · '+fmt(c.netAreaM2,2)+' m² detaile · KM '+fmt(state.rates.vat)+'%':'Paranda esile toodud geomeetria.';
    const b=G.bounds(state.points);
    let status=fmt(b.width)+' × '+fmt(b.height)+' mm · '+state.strips.length+' serva'+(state.holes.length?' · '+state.holes.length+' ava':'');
    if(ch.errors.length)status=ch.errors[0];
    else if(mode==='slab')status=ch.warnings.length?ch.warnings[0]:'Detailid mahuvad näidatud plaadi piiridesse. Lõikejärjekord pole kontrollitud.';
    $('stageStatus').textContent=status;$('stageStatus').classList.toggle('has-warning',!!(ch.errors.length||(mode==='slab'&&ch.warnings.length)));
  }
  function showCost(){
    const c=cost();
    if(!c.valid){toast('Paranda enne kuluarvestust mõõdud.');return;}
    const q=c.quantities;
    const row=(label,value,cls='')=>'<div class="cost-row '+cls+'"><span>'+label+'</span><strong>'+value+'</strong></div>';
    let html='<p class="section-note">Muudetavate näidishindadega eelarve. Lõikejärjekord ja tootmise lisatööd tuleb pakkumise jaoks kinnitada.</p>'+
      '<h3>Materjal</h3>'+row('Plaat · '+fmt(slab().width)+' × '+fmt(slab().height)+' mm',fmt(c.slabArea,2)+' m²')+row('Arvutuslik ruutmeetrihind',money(c.costPerM2)+'/m²')+
      row('Pealispind pärast avasid',fmt(c.topArea,3)+' m²')+row('Servade pinnad',fmt(c.stripArea,3)+' m²')+row('Detailid kokku',fmt(c.netAreaM2,3)+' m²')+
      (c.blankAllowanceAreaM2>0?row('Liidete toorikuvaru',fmt(c.blankAllowanceAreaM2,4)+' m²'):'')+
      row('Teoreetiline detailikulu',money(c.allocatedCost))+'<p class="section-note">Neto pindala järgi jaotatud materjalikulu. Ostuarvestus kasutab tervete plaatide hinda; avad ja jäägid seda automaatselt ei vähenda.</p>'+
      row('Plaatide ostukulu · '+slab().quantity+' tk',money(c.grossMaterialCost))+
      row('Jäägi pindala',fmt(c.remnantArea,3)+' m²')+(slab().remnant.enabled?row('Jäägi tagasiarvestus · '+money(slab().remnant.rate)+'/m²','−'+money(c.remnantCredit),'credit'):'')+
      row('Materjal pärast tagasiarvestust',money(c.netMaterialCost))+
      '<h3>Lõikamine ja liimimine</h3>'+row('Tavalõiked 90° · '+fmt(q.straightCutM,3)+' m',money(c.cutCost))+
      row('Kaldlõiked · '+fmt(q.miterCutM,3)+' m',money(c.miterCutCost))+
      row('Lõike alustamine · '+c.cutCount+' tk'+(state.fabrication.manualCutCount?' · käsitsi':' · hinnang'),money(c.cutSetupCost))+
      row('Liim ja liimimine · '+fmt(c.glueLength,3)+' m',money(c.glueCost))+
      row('Pealispind–külg liited',fmt(q.topMiterJointM,3)+' m')+row('Külg–külg liited · '+q.sideJointCount+' tk',fmt(q.sideMiterJointM,3)+' m')+
      '<p class="section-note">Kaldlõiked hõlmavad ühenduse mõlemat detaili. Liimvuuk arvestatakse ühe ühenduse pikkusena. Avade kontuur '+fmt(q.cutoutCutM,3)+' m sisaldub tavalõigetes.</p>'+
      (q.blankCutAllowanceM>0?'<p class="section-note">Pikemate liiteotste ristkülikuline toorikuvaru on jäägist maha arvatud. See lisab kummalegi pikilõikele '+fmt(q.blankCutAllowanceM,3)+' m; lõike alustamiste arv ja liimvuuk ei suurene.</p>':'')+
      '<h3>Viimistlus ja lisad</h3>'+row('Vaba ülaserv · '+fmt(c.freeEdge,3)+' m',money(c.edgeCost))+
      row('Avade lisatöötlus · '+q.cutoutCount+' tk',money(c.cutoutCost))+
      (state.rates.miter?row('Muu liitetöö · '+fmt(c.miter,3)+' m',money(c.miterCost)):'')+row('Muud kulud',money(c.otherCost))+
      '<h3>Müügihind</h3>'+row('Omahind',money(c.costExVat))+row('Kasum · '+fmt(c.profitMargin,1)+'% müügihinnast',money(c.profitAmount))+row('Müügihind KM-ta',money(c.totalExVat))+row('KM '+fmt(state.rates.vat,1)+'%',money(c.vatAmount))+row('Kokku',money(c.totalIncVat),'total')+
      '<div class="button-row">'+button('Muuda hindu','edit-costs','btn btn-outline wide')+'</div>'+
      '<p class="section-note">Geomeetriline jääk sisaldab avade tükke; saetee ja praak ei ole maha arvatud. Jäikust ja liimühenduse tugevust ei arvutata.</p>';
    const ch=checks();if(ch.warnings.length)html+=notice(ch.warnings.join(' '),'is-warning');
    if(slab().remnant.enabled&&c.remnantValueCapped)html+=notice('Jäägi tagasiarvestus on piiratud materjali ostukuluga.','is-warning');
    $('costTitle').textContent=activeSurface().name+' · kuluarvestus';
    $('costDetails').innerHTML=html;$('costDialog').showModal();
  }
  function setMode(next){
    if(!isEditing())return;
    cancelSurfaceInteraction();editTab=next==='product'?'pricing':next;render();$('panelContent').scrollTop=0;
  }
  function setView(next,options={}){
    // Commit a focused field before changing the edit permission of the view.
    if(document.activeElement?.closest('#panelContent'))document.activeElement.blur();
    cancelSurfaceInteraction();
    if(next==='client'&&!activeSurface()){toast('Lisa enne esitamist tasapind.');return false;}
    if(next==='client'&&!projectCosts().valid){toast('Paranda enne esitamist tasapindade mõõdud.');return false;}
    if(next==='client'&&$('toast').querySelector('button'))$('toast').hidden=true;
    if($('costDialog').open)$('costDialog').close();
    if($('surfaceDialog').open)$('surfaceDialog').close();
    view=next;presenting=next==='client';
    if(options.tab){if(next==='edit')editTab=options.tab;if(next==='workshop')workshopTab=options.tab;}
    jointView=false;resetCamera();
    $('panelContent').scrollTop=0;
    render();requestAnimationFrame(()=>centerActiveSurface(false));return true;
  }
  function setWorkshopTab(next){
    if(view!=='workshop')return;
    cancelSurfaceInteraction();workshopTab=next;jointView=false;render();
  }
  function render(){
    syncActiveState();ensurePlacements();
    presenting=view==='client';
    mode=view==='client'?'product':view==='edit'?(editTab==='pricing'?'product':editTab):workshopTab==='drawings'?drawingMode:'product';
    document.body.dataset.view=view;document.body.dataset.workshopTab=workshopTab;document.body.dataset.editTab=editTab;document.body.dataset.drawingMode=mode;
    document.body.classList.toggle('is-presenting',presenting);
    const hasSurface=!!activeSurface(),workshop=view==='workshop',editing=isEditing(),drawing=workshop&&workshopTab==='drawings',sheet=drawing&&mode==='shape';
    $('workshopButton').hidden=!presenting;
    $('workshopTabs').hidden=!workshop;$('editTabs').hidden=!editing;
    $('presentButton').hidden=!workshop;$('editButton').hidden=!workshop;$('doneButton').hidden=!editing;
    $('loadProject').hidden=!workshop;$('saveProject').hidden=!workshop;$('projectFileMenu').hidden=!workshop;
    if(!workshop)$('projectFileMenu').open=false;
    $('workshopContent').hidden=!hasSurface||!workshop||drawing;
    $('stage').hidden=!hasSurface||(workshop&&!drawing);$('sidebar').hidden=!hasSurface||!editing;
    $('emptyProject').hidden=hasSurface;
    $('editButton').disabled=!hasSurface;$('presentButton').disabled=!hasSurface;
    $('surfaceOptions').hidden=!editing||!hasSurface;
    document.querySelector('.surface-actions').hidden=!canManageSurfaces();
    document.querySelector('.history-controls').hidden=!editing;
    document.querySelector('.material-area').hidden=workshop||(editing&&editTab==='shape');
    $('presentationPrice').hidden=!presenting;
    $('drawingTabs').hidden=!drawing;
    $('sceneSubtitle').hidden=!drawing;
    $('stageStatus').hidden=presenting||sheet;
    $('fitView').hidden=presenting||sheet;
    $('saveDrawing').hidden=!sheet;
    $('sceneTitle').textContent=activeSurface()?.name||'';
    $('sceneSubtitle').textContent={shape:'Mõõdujoonis',product:'Ruumiline vaade',slab:'Plaadipaigutus'}[mode];
    document.querySelectorAll('[data-workshop-tab]').forEach(b=>{if(b===document.body)return;const active=b.dataset.workshopTab===workshopTab;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',active);});
    document.querySelectorAll('[data-edit-tab]').forEach(b=>{if(b===document.body)return;const active=b.dataset.editTab===editTab;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',active);});
    document.querySelectorAll('[data-drawing]').forEach(b=>{const active=b.dataset.drawing===drawingMode;b.classList.toggle('is-active',active);b.setAttribute('aria-pressed',active);});
    $('jointView').hidden=presenting||mode!=='product';$('jointView').setAttribute('aria-pressed',String(jointView));
    $('sceneCanvas').setAttribute('aria-label',mode==='slab'?'Detailide paigutus plaadil':'Tasapinna ruumiline eelvaade');
    $('sceneCanvas').toggleAttribute('hidden',mode==='shape');$('editorSvg').toggleAttribute('hidden',mode!=='shape'||sheet);
    $('drawingSheet').hidden=!sheet;
    $('editorSvg').setAttribute('aria-label',editing?'Tasapinna kuju ja servade redaktor':'Tasapinna mõõdujoonis');
    $('undoButton').disabled=!history.length;$('redoButton').disabled=!redo.length;
    if(!hasSurface){renderSurfaces();return;}
    renderSurfaces();renderPanel();renderDock();renderCost();renderWorkshop();requestAnimationFrame(draw);
  }
  function snap(v){return state.snap?Math.round(v/state.snap)*state.snap:v;}
  function buildSvg(tag,attrs={},txt){const el=document.createElementNS(svgNS,tag);for(const [k,v]of Object.entries(attrs))el.setAttribute(k,v);if(txt!=null)el.textContent=txt;return el;}
  function currentDrawingSheet(){
    const key=JSON.stringify({name:activeSurface().name,material:palette().name,thickness:slab().thickness,points:state.points,strips:state.strips,holes:state.holes,finish:state.finish});
    if(drawingSheetCache?.key!==key)drawingSheetCache={key,sheet:DS.render(state,{name:activeSurface().name,materialName:palette().name})};
    return drawingSheetCache;
  }
  function renderDrawingSheet(){
    const drawing=currentDrawingSheet(),container=$('drawingSheet'),compact=matchMedia('(max-width: 700px)').matches,displayKey=drawing.key+':'+compact;
    if(container.dataset.sheetKey!==displayKey){
      if(compact&&!drawing.mobile)drawing.mobile=DS.screen(state,{name:activeSurface().name,materialName:palette().name});
      container.innerHTML=compact?drawing.mobile.html:drawing.sheet.svg;container.dataset.sheetKey=displayKey;
      container.classList.toggle('is-mobile',compact);
      container.scrollTop=0;container.scrollLeft=0;
    }
    $('saveDrawing').disabled=!drawing.sheet.valid;
  }
  function drawShape(){
    if(view==='workshop'){renderDrawingSheet();return;}
    const svg=$('editorSvg');svg.replaceChildren();
    const editing=isEditing();
    const box=svg.getBoundingClientRect();if(!box.width||!box.height)return;
    const b=G.bounds(state.points),bb=gesture?.kind==='vertex'?G.bounds(gesture.before.points):b;
    const extentW=Math.max(2800,bb.maxX+400),extentH=Math.max(1500,bb.maxY+400),scale=Math.min(box.width/extentW,box.height/extentH)*.9;
    const origin={x:(box.width-extentW*scale)/2+150*scale,y:(box.height-extentH*scale)/2+150*scale};
    sceneMap={scale,origin};svg.setAttribute('viewBox','0 0 '+box.width+' '+box.height);
    const sp=p=>({x:origin.x+p.x*scale,y:origin.y+p.y*scale});
    const grid=buildSvg('g',{'stroke':'#dde2e5','stroke-width':.5});
    const spacing=state.snap>=50?state.snap:100;
    for(let x=0;x<=extentW;x+=spacing){const a=sp({x,y:0}),b=sp({x,y:extentH});grid.append(buildSvg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y}));}
    for(let y=0;y<=extentH;y+=spacing){const a=sp({x:0,y}),b=sp({x:extentW,y});grid.append(buildSvg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y}));}
    if(editing)svg.append(grid);
    const ps=state.points.map(sp),contour=ps.map(p=>p.x+','+p.y).join(' ');
    svg.append(buildSvg('polygon',{points:contour,fill:palette().base,'fill-opacity':draft && draft.length ? .25 : .75,stroke:'#606a70','stroke-width':1.5}));
    for(const h of state.holes){
      let hp;try{hp=G.holePoints(h).map(sp);}catch(e){continue;}
      const valid=G.validateHole(state.points,h).valid,active=editing&&h.id===selectedHole;
      svg.append(buildSvg('polygon',{points:hp.map(p=>p.x+','+p.y).join(' '),fill:'#f5f6f7',stroke:valid?(active?'#214d5a':'#69747b'):'#b64e45','stroke-width':active?2.5:1.5,...(editing?{'data-hole':h.id,'class':'hole-handle'}:{})}));
      const center=sp(holeCenter(h));
      svg.append(buildSvg('text',{x:center.x,y:center.y-11,'text-anchor':'middle',fill:'#637078','font-size':12,'pointer-events':'none'},h.type==='circle'?'Ø '+fmt(h.diameter):fmt(h.width)+' × '+fmt(h.height)));
      if(active){svg.append(buildSvg('path',{d:'M'+(center.x-5)+' '+center.y+'h10 M'+center.x+' '+(center.y-5)+'v10',stroke:'#214d5a','stroke-width':1.2,'pointer-events':'none'}));}
    }
    if(!draft){
      state.points.forEach((p,i)=>{
        const a=ps[i],b=ps[(i+1)%ps.length],mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
        const len=G.distance(p,state.points[(i+1)%state.points.length]),dx=(b.x-a.x)/len,dy=(b.y-a.y)/len;
        const ny=-dx/scale,nx=dy/scale;
        if(editing)svg.append(buildSvg('line',{x1:a.x,y1:a.y,x2:b.x,y2:b.y,stroke:i===selectedEdge?'#203c46':'transparent','stroke-width':i===selectedEdge?4:14,'data-edge':i,'class':'edge-hit'}));
        const label=buildSvg('text',{x:mid.x+nx*27,y:mid.y+ny*27,'text-anchor':'middle','dominant-baseline':'middle',fill:editing&&i===selectedEdge?'#1e404b':'#637078','font-size':13,...(editing?{'data-edge':i,'class':'dimension-label'}:{})},'S'+(i+1)+' · '+fmt(len));
        svg.append(label);
        if(editing)svg.append(buildSvg('circle',{cx:a.x,cy:a.y,r:i===selectedVertex?7:5,fill:i===selectedVertex?'#203c46':'#fff',stroke:'#263941','stroke-width':1.8,'data-vertex':i,'class':'vertex-handle'}));
        svg.append(buildSvg('text',{x:a.x+11,y:a.y-10,fill:'#78838a','font-size':11,'pointer-events':'none'},i+1));
      });
      for(const p of state.strips){
        if(!G.validatePanel(state.points,p).valid)continue;
        const a=state.points[p.edgeIndex],b=state.points[(p.edgeIndex+1)%state.points.length],l=G.distance(a,b),t={x:(b.x-a.x)/l,y:(b.y-a.y)/l},n={x:t.y,y:-t.x};
        const q=[{x:a.x+t.x*p.offset,y:a.y+t.y*p.offset},{x:a.x+t.x*(p.offset+p.length),y:a.y+t.y*(p.offset+p.length)}].map(v=>({x:v.x+n.x*16/scale,y:v.y+n.y*16/scale})).map(sp);
        svg.append(buildSvg('line',{x1:q[0].x,y1:q[0].y,x2:q[1].x,y2:q[1].y,stroke:editing&&p.id===selectedStrip?'#1c515e':'#74959d','stroke-width':5,'stroke-linecap':'round',...(editing?{'data-strip':p.id}:{})}));
      }
    }
    if(draft){
      const points=(draftHover?draft.concat([draftHover]):draft).map(sp);
      if(points.length)svg.append(buildSvg('polyline',{points:points.map(p=>p.x+','+p.y).join(' '),fill:'none',stroke:'#214d5a','stroke-width':2,'stroke-dasharray':'6 3'}));
      draft.forEach((p,i)=>{const a=sp(p);svg.append(buildSvg('circle',{cx:a.x,cy:a.y,r:i===0?8:5,fill:i===0?'#214d5a':'#fff',stroke:'#214d5a','stroke-width':2,'data-close':i===0?'yes':''}));});
    }
  }
  function imageForMaterial(st=state){
    const s=st.slabs[st.material];
    if(s.photo){
      let image=imageCache.get(s);
      if(!image||image.src!==s.photo){
        image=new Image();imageCache.set(s,image);
        image.onload=()=>{renderSurfaces();if(s===slab()){renderPanel();draw();}};
        image.onerror=()=>{if(s===slab()){toast('Plaadifotot ei saanud avada. Laadi uus foto.');renderPanel();draw();}};
        image.src=s.photo;
      }
      return image.complete&&image.naturalWidth?image:null;
    }
    const image=photoImages[st.material];
    return image?.complete&&image.naturalWidth?image:null;
  }
  function textureSettings(st=state){
    const s=st.slabs[st.material],material=palettes.find(p=>p.id===st.material);
    return s.texture||MT.defaults(material,{customPhoto:!!s.photo,stockWidthMm:s.width});
  }
  function textureFrame(st,image){return T.mapping(image.naturalWidth,image.naturalHeight,textureSettings(st));}
  function paintPhoto(ctx,image,m){
    if(!image)return;
    ctx.save();ctx.imageSmoothingEnabled=true;ctx.imageSmoothingQuality='high';ctx.transform(m.a,m.b,m.c,m.d,m.e,m.f);ctx.drawImage(image,0,0);ctx.restore();
  }
  function photoCoverage(){
    const image=imageForMaterial();if(!image)return true;
    const frame=textureFrame(state,image),s=slab();
    return parts().every(part=>G.transformPoints(part.points,s.placements[part.id]).every(world=>{
      const p=T.pixelAtWorld(frame,world);
      return p.x>=-.01&&p.y>=-.01&&p.x<=image.naturalWidth+.01&&p.y<=image.naturalHeight+.01;
    }));
  }
  function projected(p){const a=azimuth*Math.PI/180,e=elevation*Math.PI/180;return {x:Math.cos(a)*p.x+Math.sin(a)*p.y,y:Math.sin(a)*Math.sin(e)*p.x-Math.cos(a)*Math.sin(e)*p.y-Math.cos(e)*p.z};}
  function projectSetup(list,rect){
    const world=list.flatMap(p=>p.points.map(q=>p.toWorld(q))),pp=world.map(projected),b=G.bounds(pp);
    const scale=Math.min(rect.w/Math.max(1,b.width),rect.h/Math.max(1,b.height))*fitScale;
    const ox=rect.x+(rect.w-b.width*scale)/2-b.minX*scale,oy=rect.y+(rect.h-b.height*scale)/2-b.minY*scale;
    return p=>{const q=projected(p);return {x:ox+q.x*scale,y:oy+q.y*scale};};
  }
  function path(ctx,points){ctx.beginPath();points.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.closePath();}
  function texturedFace(ctx,part,project,image,placement,shade=0){
    const screen=part.points.map(p=>project(part.toWorld(p)));
    ctx.save();path(ctx,screen);
    if(part.id==='top')for(const h of validHoles()){
      const hole=G.holePoints(h).map(p=>project(part.toWorld(p)));ctx.moveTo(hole[0].x,hole[0].y);hole.slice(1).forEach(p=>ctx.lineTo(p.x,p.y));ctx.closePath();
    }
    ctx.clip('evenodd');
    const s0=project(part.toWorld({x:0,y:0})),sx=project(part.toWorld({x:1,y:0})),sy=project(part.toWorld({x:0,y:1}));
    const bounds=G.bounds(screen);const fillFace=()=>ctx.fillRect(bounds.minX-1,bounds.minY-1,bounds.width+2,bounds.height+2);
    ctx.fillStyle=palette().base;fillFace();
    if(image){
      const m=T.projectedImageTransform(textureFrame(state,image),placement,{origin:s0,x:{x:sx.x-s0.x,y:sx.y-s0.y},y:{x:sy.x-s0.x,y:sy.y-s0.y}});
      paintPhoto(ctx,image,m);
    }
    if(shade){ctx.fillStyle='rgba(16,25,32,'+shade+')';fillFace();}
    ctx.restore();path(ctx,screen);ctx.strokeStyle='rgba(90,91,88,.25)';ctx.lineWidth=.7;ctx.stroke();
    return screen;
  }
  function drawAssembly(ctx,rect,mini=false){
    const s=slab(),image=imageForMaterial(),exploded=jointView&&!mini&&!presenting;
    const mesh=assemblyMesh();
    const gap=exploded?Math.max(70,Math.min(170,Math.max(G.bounds(state.points).width,G.bounds(state.points).height)*.07)):0;
    const offset=id=>{
      if(id==='top')return {x:0,y:0,z:gap};
      const p=stripById(id);if(!p)return {x:0,y:0,z:0};
      const a=state.points[p.edgeIndex],b=state.points[(p.edgeIndex+1)%state.points.length],l=G.distance(a,b);
      const coplanar=mesh.joints?.some(j=>j.kind==='seam'&&(state.strips[j.aIndex]?.id===id||state.strips[j.bIndex]?.id===id));
      const along=coplanar?(p.offset+p.length/2-l/2)/l*gap:0;
      return {x:(b.y-a.y)/l*gap+(b.x-a.x)/l*along,y:-(b.x-a.x)/l*gap+(b.y-a.y)/l*along,z:-gap*.22};
    };
    const moved=(p,id)=>{const o=offset(id);return {x:p.x+o.x,y:p.y+o.y,z:p.z+o.z};};
    const list=parts().map(p=>({...p,toWorld:q=>moved(p.toWorld(q),p.id)})),project=projectSetup(list,rect);
    const a=azimuth*Math.PI/180,e=elevation*Math.PI/180,viewer={x:Math.sin(a)*Math.cos(e),y:-Math.cos(a)*Math.cos(e),z:Math.sin(e)};
    const faces=[],V=window.FaceVisibility,depth=p=>p.x*viewer.x+p.y*viewer.y+p.z*viewer.z;
    const addFace=(data,vertices,holes=[])=>{
      const visibility=V.prepare(vertices.map(project),vertices.map(depth),holes.map(ring=>ring.map(project)));
      if(visibility)faces.push({...data,...visibility});
    };
    if(!mini){
      const bounds=G.bounds(state.points),center=project({x:(bounds.minX+bounds.maxX)/2,y:(bounds.minY+bounds.maxY)/2,z:-140});
      ctx.save();ctx.translate(center.x,center.y+12);ctx.scale(1,.17);const radius=rect.w*.4,g=ctx.createRadialGradient(0,0,radius*.15,0,0,radius);g.addColorStop(0,'rgba(40,48,54,.16)');g.addColorStop(1,'rgba(40,48,54,0)');ctx.fillStyle=g;ctx.beginPath();ctx.arc(0,0,radius,0,Math.PI*2);ctx.fill();ctx.restore();
    }
    for(const f of mesh.faces||[]){
      if(f.kind==='top'||f.kind==='outer'||(!exploded&&f.kind==='bevel'))continue;
      if(f.normal.x*viewer.x+f.normal.y*viewer.y+f.normal.z*viewer.z<=.00001)continue;
      const vertices=f.vertices.map(v=>moved(v,f.partId));
      addFace({body:true,kind:f.kind,id:f.partId},vertices);
    }
    for(const hole of validHoles()){
      const hp=G.holePoints(hole);
      hp.forEach((p,i)=>{const b=hp[(i+1)%hp.length],l=G.distance(p,b),n={x:-(b.y-p.y)/l,y:(b.x-p.x)/l};
        if(n.x*viewer.x+n.y*viewer.y<=0)return;
        const q=[{...p,z:0},{...b,z:0},{...b,z:-s.thickness},{...p,z:-s.thickness}].map(v=>moved(v,'top'));
        addFace({body:true,kind:'hole',id:'top'},q);
      });
    }
    for(const p of list){
      if(p.normal.x*viewer.x+p.normal.y*viewer.y+p.normal.z*viewer.z<=0)continue;
      const w=p.points.map(p.toWorld),holes=p.id==='top'?validHoles().map(h=>G.holePoints(h).map(p.toWorld)):[];
      addFace({part:p,id:p.id},w,holes);
    }
    // Paint the top last (all solid faces lie beneath it in this view).
    // Other planes can overlap even when their centroid ordering is wrong.
    faces.sort((a,b)=>Number(a.part?.id==='top')-Number(b.part?.id==='top')||a.depth-b.depth);
    if(!mini)renderedFaces=faces;
    const painted=[];
    for(const f of faces){
      ctx.save();
      for(const previous of painted){
        const rings=V.nearerRings(f,previous);if(!rings.length)continue;
        ctx.beginPath();const b=f.bounds;ctx.rect(b.minX-3,b.minY-3,b.maxX-b.minX+6,b.maxY-b.minY+6);
        for(const ring of rings){ctx.moveTo(ring[0].x,ring[0].y);for(let i=1;i<ring.length;i++)ctx.lineTo(ring[i].x,ring[i].y);ctx.closePath();}
        ctx.clip('evenodd');
      }
      painted.push(f);
      if(f.body){
        path(ctx,f.screen);ctx.fillStyle=f.kind==='bevel'?'#9baeb3':palette().base;ctx.fill();
        ctx.fillStyle=f.kind==='hole'?'rgba(30,35,38,.27)':f.kind==='inner'?'rgba(30,35,38,.20)':'rgba(30,35,38,.12)';ctx.fill();
        ctx.strokeStyle=f.kind==='bevel'?'rgba(50,76,85,.42)':'rgba(75,84,86,.23)';ctx.lineWidth=.6;ctx.stroke();ctx.restore();continue;
      }
      const screen=texturedFace(ctx,f.part,project,image,s.placements[f.part.id],f.part.id==='top'?0:.07);
      if(!mini&&isEditing()&&f.part.id===selectedStrip){path(ctx,screen);ctx.strokeStyle='rgba(37,76,88,.6)';ctx.lineWidth=1.4;ctx.stroke();}
      ctx.restore();
    }
  }
  function drawSlab(ctx,w,h){
    const s=slab(),pad=42,scale=Math.min((w-pad*2)/s.width,(h-pad*2)/s.height)*.94;
    const ox=(w-s.width*scale)/2,oy=(h-s.height*scale)/2;slabMap={scale,ox,oy};
    ctx.save();ctx.shadowColor='rgba(20,30,40,.12)';ctx.shadowBlur=14;ctx.shadowOffsetY=5;ctx.fillStyle=palette().base;ctx.fillRect(ox,oy,s.width*scale,s.height*scale);ctx.restore();
    const image=imageForMaterial();
    if(image){
      ctx.save();ctx.beginPath();ctx.rect(ox,oy,s.width*scale,s.height*scale);ctx.clip();
      paintPhoto(ctx,image,T.projectedImageTransform(textureFrame(state,image),{x:0,y:0,angle:0},{origin:{x:ox,y:oy},x:{x:scale,y:0},y:{x:0,y:scale}}));ctx.restore();
    }
    ctx.save();ctx.strokeStyle='rgba(65,75,82,.35)';ctx.setLineDash([5,4]);ctx.strokeRect(ox+s.margin*scale,oy+s.margin*scale,(s.width-2*s.margin)*scale,(s.height-2*s.margin)*scale);ctx.restore();
    ctx.font='13px Arial';ctx.fillStyle='#78848b';ctx.textAlign='center';ctx.fillText(fmt(s.width)+' mm',w/2,oy-16);ctx.textAlign='left';ctx.fillText(fmt(s.height)+' mm',ox+6,oy+s.height*scale+22);
    const list=parts(),all=list.map(p=>({p,points:G.transformPoints(p.stockPoints,s.placements[p.id])}));
    for(const {p,points}of all){
      const screen=points.map(p=>({x:ox+p.x*scale,y:oy+p.y*scale})),ch=G.validatePlacement(p.stockPoints,s.placements[p.id],s);
      const collision=all.some(q=>q.p.id!==p.id&&G.polygonsOverlap(points,q.points));
      const active=isEditing()&&p.id===selectedPart;
      path(ctx,screen);ctx.strokeStyle='#fff';ctx.lineWidth=active?5:3;ctx.stroke();
      ctx.strokeStyle=(!ch.valid||collision)?'#b64e45':active?'#214d59':'#526168';ctx.lineWidth=active?2:1;ctx.stroke();
      if(p.stockBounds?.maxExtensionMm>0){
        const outer=G.transformPoints(p.points,s.placements[p.id]).map(q=>({x:ox+q.x*scale,y:oy+q.y*scale}));
        ctx.save();path(ctx,outer);ctx.setLineDash([4,3]);ctx.strokeStyle='#526168';ctx.lineWidth=1;ctx.stroke();ctx.restore();
      }
      if(p.id==='top')for(const h of validHoles()){
        const hole=G.transformPoints(G.holePoints(h),s.placements.top).map(q=>({x:ox+q.x*scale,y:oy+q.y*scale}));path(ctx,hole);ctx.setLineDash([4,3]);ctx.strokeStyle='#59666c';ctx.lineWidth=1;ctx.stroke();ctx.setLineDash([]);
      }
      const b=G.bounds(screen);ctx.font='12px Arial';const label=p.name,tw=ctx.measureText(label).width+16;
      ctx.fillStyle='rgba(255,255,255,.92)';ctx.fillRect(b.minX+6,b.minY+6,tw,23);ctx.fillStyle='#303c43';ctx.textAlign='left';ctx.fillText(label,b.minX+14,b.minY+22);
    }
    // Live assembled view shares exactly the same placements as the stock outlines.
    const miniW=Math.min(220,w*.29),mini={x:w-miniW-22,y:18,w:miniW,h:miniW*.68};ctx.save();ctx.fillStyle='rgba(249,250,250,.94)';ctx.strokeStyle='#e3e7e9';ctx.lineWidth=1;ctx.beginPath();ctx.roundRect(mini.x-10,mini.y-10,mini.w+20,mini.h+38,10);ctx.fill();ctx.stroke();
    drawAssembly(ctx,{x:mini.x,y:mini.y+8,w:mini.w,h:mini.h-12},true);ctx.fillStyle='#738087';ctx.font='12px Arial';ctx.textAlign='center';ctx.fillText('Koostu eelvaade',mini.x+mini.w/2,mini.y+mini.h+14);ctx.restore();
  }
  function draw(){
    if(!activeSurface())return;
    if(mode==='shape'){drawShape();return;}
    const canvas=$('sceneCanvas'),r=canvas.getBoundingClientRect();if(!r.width||!r.height)return;
    const dpr=Math.min(window.devicePixelRatio||1,2);canvas.width=Math.round(r.width*dpr);canvas.height=Math.round(r.height*dpr);
    const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,r.width,r.height);
    if(mode==='slab')drawSlab(ctx,r.width,r.height);
    else drawAssembly(ctx,{x:30,y:20,w:r.width-60,h:r.height-80});
  }
  function chooseShape(type){
    if(type==='custom'){setMode('shape');startDraft();return;}
    change(()=>{
      const b=G.bounds(state.points);
      state.shapeType=type;
      if(type==='rectangle')state.points=G.rectanglePoints(b.width,b.height);
      else {const depth=Math.max(b.height,1400);state.armX=Math.min(600,b.width/2);state.armY=Math.min(600,depth/2);state.points=G.lShapePoints(b.width,depth,state.armX,state.armY);}
      state.strips=[];selectedStrip=null;selectedVertex=null;selectedEdge=0;selectedPart='top';draft=null;
      for(const s of Object.values(state.slabs))s.placements={};
    });
    toast('Uus kuju. Vali servad, kuhu lisada servad.');
  }
  function startDraft(){mode='shape';draft=[];draftHover=null;render();}
  function finishDraft(){
    if(!draft)return;const check=G.validatePolygon(draft);if(!check.valid){toast(check.errors[0].message);return;}
    change(()=>{state.points=normalizeShape(draft);state.shapeType='custom';state.strips=[];selectedStrip=null;selectedVertex=null;selectedEdge=0;selectedPart='top';for(const s of Object.values(state.slabs))s.placements={};draft=null;draftHover=null;});
    toast('Kontuur valmis. Määra nüüd servad.');
  }
  function addStrip(){
    const i=selectedEdge==null?0:selectedEdge,existing=state.strips.find(p=>p.edgeIndex===i);
    if(existing){selectedStrip=existing.id;selectedPart=existing.id;render();toast('Sellel küljel on serv juba olemas.');return;}
    if(state.strips.length>=20){toast('Projektis saab olla kuni 20 serva.');return;}
    change(()=>{const id='strip-'+Date.now().toString(36);state.strips.push({id,edgeIndex:i,offset:0,length:G.edgeLength(state.points,i),drop:Math.max(80,slab().thickness),follow:true});selectedStrip=id;selectedPart=id;});
  }
  function openHoleControls(scroll=true){const section=$('holesSection');if(section){section.open=true;if(scroll)section.scrollIntoView({block:'nearest',behavior:'smooth'});}}
  function addHole(type){
    if(state.holes.length>=20){toast('Selles eelvaates saab kasutada kuni 20 ava.');return;}
    change(()=>{
      const b=G.bounds(state.points),id='hole-'+Date.now().toString(36);
      const base=type==='circle'?{id,type,diameter:35}:{id,type,width:Math.min(500,b.width*.4),height:Math.min(350,b.height*.45)};
      const existingRect=state.holes.find(h=>h.type==='rect');
      const candidates=[];if(type==='circle'&&existingRect)candidates.push({x:existingRect.x+existingRect.width/2,y:existingRect.y+existingRect.height+75});
      candidates.push({x:b.minX+b.width*.5,y:b.minY+b.height*.5});
      for(let yi=1;yi<16;yi++)for(let xi=1;xi<24;xi++)candidates.push({x:b.minX+b.width*xi/24,y:b.minY+b.height*yi/16});
      let chosen;
      for(const center of candidates){const h={...base,x:center.x-(type==='rect'?base.width/2:0),y:center.y-(type==='rect'?base.height/2:0)};
        if(G.validateHoles(state.points,state.holes.concat([h])).valid){chosen=h;break;}}
      if(!chosen)throw Error('Sellise mõõduga ava ei mahu vabale pinnale. Muuda olemasolevaid avasid või tasapinna kuju.');
      state.holes.push(chosen);selectedHole=id;
    });
    openHoleControls();
  }
  function handleInput(el){
    if(!isEditing())return;
    const key=el.dataset.key;if(!key)return;
    const stringKeys=['finish','slab.priceMode','selectedPart','selectedStrip'];
    const value=el.type==='checkbox'?el.checked:stringKeys.includes(key)?el.value:el.valueAsNumber===undefined?Number(el.value):el.valueAsNumber;
    if(!stringKeys.includes(key)&&el.type!=='checkbox'&&(!Number.isFinite(value)||!el.checkValidity())){toast('Sisesta lubatud vahemikus arv.');renderPanel();return;}
    if(key==='edge.selection'){selectEdge(value);render();return;}
    if(key==='selectedStrip'){selectedStrip=value;selectedPart=value;render();return;}
    if(key==='edge.enabled'){
      if(value)addStrip();
      else action('remove-strip',el);
      return;
    }
    if(key==='selectedPart'){selectedPart=value;const p=stripById(value);if(p)selectedStrip=p.id;render();return;}
    change(()=>{
      if(key.startsWith('shape.')){
        const b=G.bounds(state.points),field=key.split('.')[1];
        if(field==='armX'||field==='armY')state[field]=value;
        if(state.shapeType==='l'){
          const w=field==='width'?value:b.width,d=field==='depth'?value:b.height;
          state.points=G.lShapePoints(w,d,state.armX,state.armY);
        }else state.points=G.scaleToBounds(state.points,field==='width'?value:b.width,field==='depth'?value:b.height);
        updateFollowingStrips();
      }else if(key.startsWith('strip.')){
        const p=stripById(selectedStrip),f=key.split('.')[1];if(!p)return;
        p[f]=value;
        if(f==='edgeIndex'){selectedEdge=value;p.offset=0;p.length=G.edgeLength(state.points,value);p.follow=true;}
        if(f==='length')p.follow=false;
        if(f==='offset'&&p.follow)p.length=Math.max(1,G.edgeLength(state.points,p.edgeIndex)-p.offset);
      }else if(key.startsWith('vertex.')){
        state.points[selectedVertex][key.split('.')[1]]=value;const c=G.validatePolygon(state.points);if(!c.valid)throw Error(c.errors[0].message);if(G.signedArea(state.points)<=0)throw Error('Muudatus pööraks kogu kontuuri suuna ümber.');state.shapeType='custom';updateFollowingStrips();
      }else if(key==='slab.priceMode'){
        const s=slab(),area=s.width*s.height/1e6;
        if(s.priceMode!==value)s.price=Math.round((value==='m2'?s.price/area:s.price*area)*100)/100;
        s.priceMode=value;
      }else if(key.startsWith('slab.')){
        const s=slab(),field=key.split('.')[1];s[field]=value;
        if(field==='price'||(s.priceMode==='slab'&&['width','height'].includes(field))){s.priceOrigin='custom';s.priceRevision=P.revision;}
      }
      else if(key.startsWith('rates.'))state.rates[key.split('.')[1]]=value;
      else if(key.startsWith('hole.')){const h=holeById(selectedHole);if(h)h[key.split('.')[1]]=value;}
      else if(key.startsWith('fabrication.')){const f=key.split('.')[1];if(f==='manualCutCount'&&value){const q=G.fabricationQuantities(state.points,state.strips,state.holes);state.fabrication.cutCount=q.valid?q.autoCutCount:0;}state.fabrication[f]=value;}
      else if(key.startsWith('remnant.'))slab().remnant[key.split('.')[1]]=value;
      else if(key.startsWith('placement.'))slab().placements[selectedPart][key.split('.')[1]]=value;
      else if(key.startsWith('texture.')){slab().texture={...textureSettings(),[key.split('.')[1]]:value,origin:'user'};}
      else state[key]=value;
    });
  }
  function action(name,el){
    if(name==='show-cost')return showCost();
    if(name==='edit-costs'){$('costDialog').close();return setView('edit',{tab:'pricing'});}
    if(!isEditing())return;
    if(name.startsWith('shape-'))return chooseShape(name.slice(6));
    if(name==='add-rect-hole')return addHole('rect');
    if(name==='add-circle-hole')return addHole('circle');
    if(name==='select-hole'){selectedHole=el.dataset.id;render();openHoleControls();return;}
    if(name==='locate-hole'){setMode('shape');openHoleControls();return;}
    if(name==='remove-hole')return change(()=>{state.holes=state.holes.filter(h=>h.id!==selectedHole);selectedHole=state.holes[0]?.id||null;});
    if(name==='edit-shape')return setMode('shape');
    if(name==='open-slab')return setMode('slab');
    if(name==='start-draft')return startDraft();
    if(name==='finish-draft')return finishDraft();
    if(name==='cancel-draft'){draft=null;draftHover=null;return render();}
    if(name==='draft-back'){draft.pop();return render();}
    if(name==='add-strip')return addStrip();
    if(name==='select-strip'){selectedStrip=el.dataset.id;selectedPart=selectedStrip;selectedEdge=stripById(selectedStrip).edgeIndex;render();return;}
    if(name==='remove-strip')return change(()=>{
      const removed=selectedStrip;
      state.strips=state.strips.filter(p=>p.id!==removed);
      for(const stock of Object.values(state.slabs))delete stock.placements[removed];
      selectEdge(selectedEdge);
    });
    if(name==='full-edge')return change(()=>{const p=stripById(selectedStrip);p.offset=0;p.length=G.edgeLength(state.points,p.edgeIndex);p.follow=true;});
    if(name==='delete-vertex')return change(()=>{
      if(state.points.length<=3)throw Error('Kontuur vajab vähemalt kolme nurka.');
      state.points.splice(selectedVertex,1);const c=G.validatePolygon(state.points);if(!c.valid)throw Error(c.errors[0].message);
      state.strips=[];state.shapeType='custom';selectedVertex=null;selectedEdge=0;selectedStrip=null;selectedPart='top';
    });
    if(name==='add-vertex')return change(()=>{
      const i=selectedEdge,a=state.points[i],b=state.points[(i+1)%state.points.length];state.points.splice(i+1,0,{x:(a.x+b.x)/2,y:(a.y+b.y)/2});
      state.strips=[];state.shapeType='custom';selectedVertex=i+1;selectedStrip=null;selectedPart='top';
      toast('Serv jagatud. Määra servad uutele servadele.');
    });
    if(name==='rotate-part')return change(()=>{const p=parts().find(p=>p.id===selectedPart),pl=slab().placements[selectedPart],b=G.bounds(p.stockPoints),center={x:(b.minX+b.maxX)/2,y:(b.minY+b.maxY)/2},old=G.transformPoint(center,pl);pl.angle+=90;const moved=G.transformPoint(center,pl);pl.x+=old.x-moved.x;pl.y+=old.y-moved.y;});
    if(name==='align-strips')return change(()=>{for(const p of state.strips)if(G.validatePanel(state.points,p).valid)slab().placements[p.id]=automaticStripPlacement(p);toast('Servad joondatud. Kontrolli plaadi piire.');});
    if(name==='reset-price')return change(()=>Object.assign(slab(),P.reference(palette())));
    if(name==='upload-photo')return $('photoInput').click();
    if(name==='remove-photo')return change(()=>{const s=slab();s.photo=null;s.texture=MT.defaults(palette());imageCache.delete(s);});
    if(name==='reset-texture')return change(()=>{slab().texture=MT.defaults(palette(),{customPhoto:!!slab().photo,stockWidthMm:slab().width});});
  }
  $('addSurface').addEventListener('click',addSurface);
  $('emptyAddSurface').addEventListener('click',addSurface);
  $('surfaceOptions').addEventListener('click',()=>{
    if(!isEditing()||!activeSurface())return;
    $('surfaceName').value=activeSurface().name;$('duplicateSurface').disabled=project.surfaces.length>=S.MAX_SURFACES;
    $('surfaceDialog').showModal();$('surfaceName').select();
  });
  $('closeSurfaceDialog').addEventListener('click',()=>$('surfaceDialog').close());
  $('surfaceForm').addEventListener('submit',e=>{e.preventDefault();if(!isEditing())return;if(change(()=>S.rename(project,project.activeSurfaceId,$('surfaceName').value)))$('surfaceDialog').close();});
  $('duplicateSurface').addEventListener('click',()=>{if(!isEditing())return;cancelSurfaceInteraction();if(change(()=>{S.duplicate(project);bindActiveSurface();}))$('surfaceDialog').close();});
  $('removeSurface').addEventListener('click',()=>removeSurface(project.activeSurfaceId));
  const surfaceTrack=$('surfaceTrack');
  surfaceTrack.addEventListener('click',e=>{
    if(performance.now()<suppressSurfaceClickUntil)return;
    const remove=e.target.closest('[data-remove-surface-id]');if(remove){e.stopPropagation();removeSurface(remove.dataset.removeSurfaceId);return;}
    const card=e.target.closest('[data-surface-id]');if(card){carouselUserScroll=false;activateSurface(card.dataset.surfaceId);}
  });
  surfaceTrack.addEventListener('keydown',e=>{
    if(!e.target.closest('[role="tab"]'))return;
    if(!(verticalSurfaces()?['ArrowUp','ArrowDown','Home','End']:['ArrowLeft','ArrowRight','Home','End']).includes(e.key))return;e.preventDefault();e.stopPropagation();
    const index=project.surfaces.findIndex(s=>s.id===project.activeSurfaceId),last=project.surfaces.length-1;
    const next=e.key==='Home'?0:e.key==='End'?last:Math.max(0,Math.min(last,index+(['ArrowRight','ArrowDown'].includes(e.key)?1:-1)));
    carouselUserScroll=false;activateSurface(project.surfaces[next].id);surfaceTrack.querySelector('[aria-selected="true"]').focus({preventScroll:true});
  });
  surfaceTrack.addEventListener('scroll',settleSurfaceScroll,{passive:true});
  surfaceTrack.addEventListener('wheel',e=>{
    if(verticalSurfaces())return;
    if(surfaceTrack.scrollWidth<=surfaceTrack.clientWidth+1)return;carouselUserScroll=true;
    if(Math.abs(e.deltaY)>Math.abs(e.deltaX)){e.preventDefault();surfaceTrack.scrollLeft+=e.deltaY;}
    settleSurfaceScroll();
  },{passive:false});
  surfaceTrack.addEventListener('pointerdown',e=>{
    if(e.button!==0||verticalSurfaces())return;carouselUserScroll=true;clearTimeout(carouselTimer);
    carouselGesture={id:e.pointerId,type:e.pointerType,x:e.clientX,y:e.clientY,left:surfaceTrack.scrollLeft,moved:false};
  });
  surfaceTrack.addEventListener('pointermove',e=>{
    const g=carouselGesture;if(!g||g.id!==e.pointerId)return;const dx=e.clientX-g.x,dy=e.clientY-g.y;
    if(Math.abs(dx)>8&&Math.abs(dx)>Math.abs(dy))g.moved=true;
    if(g.type==='mouse'&&g.moved){surfaceTrack.setPointerCapture(e.pointerId);surfaceTrack.style.scrollSnapType='none';surfaceTrack.scrollTo({left:g.left-dx,behavior:'instant'});e.preventDefault();}
  });
  function endSurfaceSwipe(e){
    const g=carouselGesture;if(!g||g.id!==e.pointerId)return;carouselGesture=null;
    if(g.moved){suppressSurfaceClickUntil=performance.now()+350;carouselUserScroll=true;}
    surfaceTrack.style.scrollSnapType='';settleSurfaceScroll();
  }
  surfaceTrack.addEventListener('pointerup',endSurfaceSwipe);surfaceTrack.addEventListener('pointercancel',endSurfaceSwipe);
  surfaceTrack.addEventListener('lostpointercapture',endSurfaceSwipe);
  $('workshopButton').addEventListener('click',()=>setView('workshop',{tab:'overview'}));
  $('saveDrawing').addEventListener('click',()=>{
    if(view!=='workshop'||workshopTab!=='drawings'||drawingMode!=='shape')return;
    const sheet=currentDrawingSheet().sheet;if(!sheet.valid)return;
    const blob=new Blob([sheet.svg],{type:'image/svg+xml;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');
    a.href=url;a.download='Tasapind_'+activeSurface().name.normalize('NFD').replace(/\p{M}/gu,'').replace(/[^a-zA-Z0-9_-]+/g,'_')+'_joonis.svg';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  $('presentButton').addEventListener('click',()=>setView('client'));
  $('editButton').addEventListener('click',()=>setView('edit',{tab:workshopTab==='pricing'?'pricing':workshopTab==='drawings'&&drawingMode==='slab'?'slab':'shape'}));
  $('doneButton').addEventListener('click',()=>{
    if(draft?.length){finishDraft();if(draft)return;}
    setView('workshop');
  });
  document.querySelector('.wordmark').addEventListener('click',e=>{e.preventDefault();setView('client');});
  document.querySelectorAll('button[data-edit-tab]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.editTab)));
  document.querySelectorAll('button[data-workshop-tab]').forEach(b=>b.addEventListener('click',()=>setWorkshopTab(b.dataset.workshopTab)));
  document.querySelectorAll('[data-drawing]').forEach(b=>b.addEventListener('click',()=>{
    if(view!=='workshop')return;drawingMode=b.dataset.drawing;jointView=false;resetCamera();render();
  }));
  $('workshopContent').addEventListener('click',e=>{
    const surface=e.target.closest('[data-select-surface]'),nav=e.target.closest('[data-workshop-open]'),command=e.target.closest('[data-action]');
    if(surface)activateSurface(surface.dataset.selectSurface);
    else if(nav)setWorkshopTab(nav.dataset.workshopOpen);
    else if(command)action(command.dataset.action,command);
  });
  $('panelContent').addEventListener('change',e=>handleInput(e.target));
  $('costDetails').addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)action(el.dataset.action,el);});
  $('panelContent').addEventListener('click',e=>{const el=e.target.closest('[data-action]');if(el)action(el.dataset.action,el);});
  $('materialTrack').addEventListener('click',e=>{const b=e.target.closest('[data-material]');if(b&&view!=='workshop')change(()=>{state.material=b.dataset.material;});});
  $('materialTrack').addEventListener('wheel',e=>{
    const el=$('materialTrack');if(el.scrollWidth<=el.clientWidth)return;const delta=Math.abs(e.deltaX)>Math.abs(e.deltaY)?e.deltaX:e.deltaY;if((delta>0&&el.scrollLeft<el.scrollWidth-el.clientWidth-1)||(delta<0&&el.scrollLeft>0)){e.preventDefault();el.scrollLeft+=delta;}
  },{passive:false});
  $('dockPrev').addEventListener('click',()=>$('materialTrack').scrollBy({left:-220,behavior:'smooth'}));
  $('dockNext').addEventListener('click',()=>$('materialTrack').scrollBy({left:220,behavior:'smooth'}));
  $('undoButton').addEventListener('click',undoProject);
  $('redoButton').addEventListener('click',redoProject);
  $('jointView').addEventListener('click',()=>{jointView=!jointView;resetCamera();render();});
  $('fitView').addEventListener('click',()=>{resetCamera();draw();});
  $('costButton').addEventListener('click',showCost);$('closeCost').addEventListener('click',()=>$('costDialog').close());
  function mousePoint(e,el){const r=el.getBoundingClientRect();return {x:e.clientX-r.left,y:e.clientY-r.top};}
  const canvas=$('sceneCanvas');
  canvas.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;const p=mousePoint(e,canvas);canvas.setPointerCapture(e.pointerId);
    if(isEditing()&&mode==='slab'&&slabMap){
      const stock={x:(p.x-slabMap.ox)/slabMap.scale,y:(p.y-slabMap.oy)/slabMap.scale};
      const chosen=parts().slice().reverse().find(part=>G.pointInPolygon(stock,G.transformPoints(part.stockPoints,slab().placements[part.id])));
      if(chosen){selectedPart=chosen.id;if(chosen.strip)selectedStrip=chosen.id;gesture={kind:'stock',before:clone(state),projectBefore:projectSnapshot(),origin:p,placement:clone(slab().placements[chosen.id]),moved:false};renderPanel();draw();}
    }else if(mode==='product')gesture={kind:'orbit',origin:p,azimuth,elevation,moved:false};
  });
  canvas.addEventListener('pointermove',e=>{
    if(!gesture)return;const p=mousePoint(e,canvas),dx=p.x-gesture.origin.x,dy=p.y-gesture.origin.y;gesture.moved=gesture.moved||Math.hypot(dx,dy)>3;
    if(gesture.kind==='orbit'){azimuth=gesture.azimuth+dx*.32;elevation=Math.max(12,Math.min(75,gesture.elevation-dy*.22));draw();}
    else if(gesture.kind==='stock'){const pl=slab().placements[selectedPart];pl.x=snap(gesture.placement.x+dx/slabMap.scale);pl.y=snap(gesture.placement.y+dy/slabMap.scale);draw();renderCost();}
  });
  function canvasUp(e){
    if(!gesture)return;const g=gesture;gesture=null;
    if(g.kind==='stock'){pushHistory(g.projectBefore);renderPanel();renderCost();renderSurfaces();}
    else if(!g.moved&&isEditing()){const p=mousePoint(e,canvas),face=window.FaceVisibility.frontAt(renderedFaces,p);if(face&&face.id!=='top'&&stripById(face.id)){selectedStrip=face.id;selectedPart=face.id;selectedEdge=stripById(face.id).edgeIndex;renderPanel();draw();}}
  }
  canvas.addEventListener('pointerup',canvasUp);canvas.addEventListener('pointercancel',e=>{if(gesture?.kind==='stock')state=gesture.before;gesture=null;render();});
  const svg=$('editorSvg');
  function shapePoint(e){const p=mousePoint(e,svg);return {x:Math.max(0,snap((p.x-sceneMap.origin.x)/sceneMap.scale)),y:Math.max(0,snap((p.y-sceneMap.origin.y)/sceneMap.scale))};}
  svg.addEventListener('pointerdown',e=>{
    if(!isEditing()||e.button!==0||!sceneMap)return;
    if(draft){const p=shapePoint(e);if(draft.length>=3&&G.distance(p,draft[0])*sceneMap.scale<16){finishDraft();return;}if(draft.length>=48){toast('Selles kavandis saab kasutada kuni 48 nurka.');return;}draft.push(p);draftHover=null;renderPanel();drawShape();return;}
    if(e.target.dataset.hole){selectedHole=e.target.dataset.hole;gesture={kind:'hole',before:clone(state),projectBefore:projectSnapshot(),origin:shapePoint(e),hole:clone(holeById(selectedHole))};svg.setPointerCapture(e.pointerId);renderPanel();openHoleControls(false);drawShape();}
    else if(e.target.dataset.vertex!=null){selectEdge(Number(e.target.dataset.vertex));selectedVertex=Number(e.target.dataset.vertex);gesture={kind:'vertex',before:clone(state),projectBefore:projectSnapshot(),index:selectedVertex,valid:true};svg.setPointerCapture(e.pointerId);renderPanel();drawShape();}
    else if(e.target.dataset.edge!=null){selectEdge(Number(e.target.dataset.edge));renderPanel();drawShape();}
    else if(e.target.dataset.strip){selectedStrip=e.target.dataset.strip;selectedPart=selectedStrip;selectedEdge=stripById(selectedStrip).edgeIndex;render();}
  });
  svg.addEventListener('pointermove',e=>{
    if(!isEditing()||!sceneMap)return;
    if(draft){draftHover=shapePoint(e);drawShape();return;}
    if(gesture?.kind==='hole'){const p=shapePoint(e),h=holeById(selectedHole);h.x=Math.max(0,gesture.hole.x+p.x-gesture.origin.x);h.y=Math.max(0,gesture.hole.y+p.y-gesture.origin.y);drawShape();renderCost();return;}
    if(gesture?.kind==='vertex'){state.points[gesture.index]=shapePoint(e);state.shapeType='custom';updateFollowingStrips();gesture.valid=G.validatePolygon(state.points).valid;drawShape();renderCost();}
  });
  svg.addEventListener('pointerup',()=>{
    if(gesture?.kind==='hole'){const g=gesture;gesture=null;if(!G.validateHoles(state.points,state.holes).valid){state=g.before;toast('Ava peab jääma kontuuri sisse ega tohi teiste avadega kattuda.');}else pushHistory(g.projectBefore);render();return;}
    if(gesture?.kind!=='vertex')return;const g=gesture;gesture=null;
    if(!G.validatePolygon(state.points).valid||G.signedArea(state.points)<=0){state=g.before;toast('See liigutus muudaks kontuuri vigaseks. Nurk taastati.');}
    else pushHistory(g.projectBefore);
    render();
  });
  svg.addEventListener('pointercancel',()=>{if(['vertex','hole'].includes(gesture?.kind))state=gesture.before;gesture=null;render();});
  document.addEventListener('keydown',e=>{
    if(['INPUT','SELECT','TEXTAREA'].includes(e.target.tagName)||$('costDialog').open||$('surfaceDialog').open)return;
    if(canManageSurfaces()&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();(e.shiftKey?redoProject:undoProject)();return;}
    if(e.key==='Escape'&&presenting){setView('workshop');return;}
    if(!isEditing())return;
    if(e.key==='Escape'&&draft){draft=null;draftHover=null;render();return;}
    if(e.key==='Enter'&&draft){finishDraft();return;}
    if(mode==='slab'&&['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){e.preventDefault();change(()=>{const amount=e.shiftKey?10:1,pl=slab().placements[selectedPart];pl.x+=(e.key==='ArrowRight'?amount:e.key==='ArrowLeft'?-amount:0);pl.y+=(e.key==='ArrowDown'?amount:e.key==='ArrowUp'?-amount:0);});}
  });
  $('photoInput').addEventListener('change',e=>{
    if(!isEditing()){e.target.value='';return;}
    const file=e.target.files[0],materialId=state.material,surfaceId=project.activeSurfaceId,epoch=projectEpoch,version=++textureLoadVersion;if(!file)return;if(!/^image\/(png|jpeg|webp)$/.test(file.type)){toast('Kasuta JPG-, PNG- või WebP-fotot.');return;}
    if(file.size>20*1024*1024){toast('Vali alla 20 MB pilt.');return;}
    const reader=new FileReader();reader.onerror=()=>toast('Pildi lugemine ebaõnnestus.');reader.onload=()=>{
      const image=new Image();image.onload=()=>{if(!isEditing()||epoch!==projectEpoch||version!==textureLoadVersion)return;const target=project.surfaces.find(s=>s.id===surfaceId);if(!target)return;const c=document.createElement('canvas'),scale=Math.min(1,1800/image.width,1800/image.height);c.width=image.width*scale;c.height=image.height*scale;c.getContext('2d').drawImage(image,0,0,c.width,c.height);change(()=>{const stock=target.state.slabs[materialId];stock.photo=c.toDataURL('image/jpeg',.84);stock.texture=MT.defaults(palettes.find(p=>p.id===materialId),{customPhoto:true,stockWidthMm:stock.width});imageCache.delete(stock);});toast('Foto lisatud. Sisesta fotol kujutatud ala laius.');};image.onerror=()=>toast('Pildifaili ei saanud avada.');image.src=reader.result;
    };reader.readAsDataURL(file);e.target.value='';
  });
  function validateImport(obj){return S.restore(obj,validateSurfaceImport);}
  function validateSurfaceImport(obj){
    if(!obj||!['tasapind-v1','tasapind-v2'].includes(obj.schema))throw Error('See ei ole Tasapinna projektifail.');
    if(obj.schema==='tasapind-v2'&&!Array.isArray(obj.holes))throw Error('Projekti avade andmed puuduvad.');
    if(!Array.isArray(obj.points)||obj.points.length>48||!G.validatePolygon(obj.points).valid||obj.points.some(p=>Math.abs(p.x)>10000||Math.abs(p.y)>10000))throw Error('Projektis on vigane kontuur.');
    if(G.signedArea(obj.points)<=0)throw Error('Kontuuri suund ei sobi selle projekti vorminguga.');
    if(!palettes.some(p=>p.id===obj.material)||!Array.isArray(obj.strips)||obj.strips.length>20)throw Error('Projektis on vigased materjali- või servaandmed.');
    const fresh=freshState();fresh.points=obj.points.map(p=>({x:p.x,y:p.y}));fresh.shapeType=['rectangle','l','custom'].includes(obj.shapeType)?obj.shapeType:'custom';
    fresh.strips=obj.strips.map((p,i)=>{if(p.id==='top'||!/^[a-z0-9-]{1,40}$/.test(p.id)||!G.validatePanel(fresh.points,p).valid)throw Error('Projektis on vigane serva.');return {id:p.id,edgeIndex:p.edgeIndex,offset:p.offset,length:p.length,drop:p.drop,follow:!!p.follow};});
    if(new Set(fresh.strips.map(p=>p.id)).size!==fresh.strips.length)throw Error('Projektis on korduvad servatunnused.');
    fresh.material=obj.material;fresh.armX=Number(obj.armX);fresh.armY=Number(obj.armY);
    if(!Number.isFinite(fresh.armX)||!Number.isFinite(fresh.armY))throw Error('Vigased haru mõõdud.');
    // Upgrade the old demo's zero VAT once. Explicit rates in the new pricing
    // model, including zero margin or zero VAT, remain exactly as saved.
    const legacyPricing=obj.rates?.profitMargin==null;
    for(const [key,value]of Object.entries(fresh.rates)){
      let v=obj.rates?.[key]??(obj.schema==='tasapind-v1'&&!['vat','profitMargin'].includes(key)?0:value);
      if(key==='vat'&&legacyPricing&&v===0)v=fresh.rates.vat;
      if(!Number.isFinite(v)||v<0||v>100000||(key==='vat'&&v>100)||(key==='profitMargin'&&v>=100))throw Error('Vigane ühikuhind või marginaal.');
      fresh.rates[key]=v;
    }
    fresh.snap=[0,10,25,50,100].includes(obj.snap)?obj.snap:25;fresh.finish=['straight','chamfer','round'].includes(obj.finish)?obj.finish:'chamfer';
    const importedHoles=Array.isArray(obj.holes)?obj.holes:(obj.hole?.enabled?[{...obj.hole,type:'rect',id:'hole-legacy'}]:[]);
    if(importedHoles.length>20)throw Error('Projektis on liiga palju avasid.');
    fresh.holes=importedHoles.map((h,i)=>{
      if(!['rect','circle'].includes(h.type)||!/^[a-z0-9-]{1,40}$/.test(h.id))throw Error('Projektis on vigane ava.');
      const result={id:h.id,type:h.type,x:h.x,y:h.y};
      const fields=h.type==='circle'?['diameter']:['width','height'];
      for(const key of fields){if(!Number.isFinite(h[key])||h[key]<=0||h[key]>10000)throw Error('Vigased ava mõõdud.');result[key]=h[key];}
      return result;
    });
    if(new Set(fresh.holes.map(h=>h.id)).size!==fresh.holes.length||!G.validateHoles(fresh.points,fresh.holes).valid)throw Error('Avad ei mahu kontuuri sisse või kattuvad.');
    if(obj.fabrication){const f=obj.fabrication;if(!Number.isInteger(f.cutCount)||f.cutCount<0||f.cutCount>10000||!Number.isFinite(f.extraGlueM)||f.extraGlueM<0||f.extraGlueM>10000)throw Error('Vigased tootmise kogused.');fresh.fabrication={manualCutCount:!!f.manualCutCount,cutCount:f.cutCount,extraGlueM:f.extraGlueM};}
    for(const p of palettes){
      const o=obj.slabs?.[p.id],s=fresh.slabs[p.id];
      // Older projects predate catalogue additions. Only those unselected new
      // materials receive defaults; existing and selected material data is required.
      if(!o){if(p.catalogueVersion>1&&p.id!==obj.material)continue;throw Error('Plaadiandmed puuduvad.');}
      for(const key of ['width','height','thickness','price','quantity','margin','gap']){
        if(!Number.isFinite(o[key])||o[key]<0||o[key]>100000)throw Error('Vigased plaadiandmed.');s[key]=o[key];
      }
      if(s.width<100||s.height<100||s.thickness<3||s.quantity<1||s.quantity>99||!Number.isInteger(s.quantity))throw Error('Vigased plaadi mõõdud või kogus.');
      if(!['slab','m2'].includes(o.priceMode))throw Error('Vigane hinnastuse alus.');s.priceMode=o.priceMode;
      if(o.photo){if(typeof o.photo!=='string'||o.photo.length>4000000||!/^data:image\/(jpeg|png|webp);base64,/.test(o.photo))throw Error('Vigane plaadifoto.');s.photo=o.photo;}
      s.texture=MT.restore(o.texture,p,{customPhoto:!!s.photo,stockWidthMm:s.width});
      Object.assign(s,P.restore(p,o));
      if(o.remnant){const r=o.remnant;if(!Number.isFinite(r.rate)||r.rate<0||r.rate>100000)throw Error('Vigane jäägi tagasiarvestus.');s.remnant={enabled:!!r.enabled,rate:r.rate};}
      s.placements={};for(const id of ['top',...fresh.strips.map(s=>s.id)]){
        const pl=o.placements?.[id];if(!pl)continue;
        if(!['x','y','angle'].every(k=>Number.isFinite(pl[k])&&Math.abs(pl[k])<100000))throw Error('Vigane detaili paigutus.');
        s.placements[id]={x:pl.x,y:pl.y,angle:pl.angle};
      }
    }
    return fresh;
  }
  $('saveProject').addEventListener('click',()=>{
    $('projectFileMenu').open=false;
    syncActiveState();const blob=new Blob([JSON.stringify(project,null,2)],{type:'application/json'});
    if(blob.size>MAX_PROJECT_BYTES){toast('Projekt ületab 100 MB. Vähenda üles laaditud plaadifotode arvu või suurust.');return;}
    const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='Tasapind_projekt.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
    toast('Projekt salvestatud · '+project.surfaces.length+' tasapind'+(project.surfaces.length===1?'':'a')+'.');
  });
  $('loadProject').addEventListener('click',()=>{$('projectFileMenu').open=false;$('projectInput').click();});
  document.addEventListener('pointerdown',e=>{if(!e.target.closest('#projectFileMenu'))$('projectFileMenu').open=false;});
  $('projectInput').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f)return;
    try{
      if(f.size>MAX_PROJECT_BYTES)throw Error('Projektifail ületab 100 MB.');
      const next=validateImport(JSON.parse(await f.text()));cancelSurfaceInteraction();
      if(change(()=>restoreProject(next)))toast('Projekt avatud · '+project.surfaces.length+' tasapind'+(project.surfaces.length===1?'':'a')+'.');
    }catch(err){toast(err.message||'Projektifaili ei saanud avada.');}e.target.value='';
  });
  window.addEventListener('resize',()=>requestAnimationFrame(()=>{renderSurfaces();draw();centerActiveSurface(false);}));
  let migrateLegacy=false;
  try{const saved=localStorage.getItem(STORE);if(saved){const raw=JSON.parse(saved);project=validateImport(raw);state=activeSurface()?.state||freshState();migrateLegacy=raw.schema!==S.SCHEMA||(raw.surfaces||[]).some(surface=>surface.state?.rates?.profitMargin==null);}}
  catch(e){toast('Eelmist projekti ei saanud taastada. Avati näidis.');}
  for(const p of palettes){
    const image=new Image();photoImages[p.id]=image;
    image.onload=()=>{renderSurfaces();if(state.material===p.id)requestAnimationFrame(()=>{renderPanel();draw();});};
    image.onerror=()=>{if(state.material===p.id)toast('Materjalifoto laadimine ebaõnnestus. Lisa oma plaadifoto või laadi leht uuesti.');};
    image.src=p.photo;
  }
  selectEdge(0);selectedHole=state.holes[0]?.id||null;ensurePlacements();resetCamera();if(!projectCosts().valid){view='workshop';presenting=false;}render();if(migrateLegacy)persist();
  // Read-only diagnostics support focused regression checks without modifying app state.
  window.TasapindDebug=Object.freeze({snapshot:()=>clone(state),project:()=>projectSnapshot(),cost:()=>clone(cost()),checks:()=>clone(checks())});
})();
