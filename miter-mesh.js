(function (root, factory) {
  const geometry = typeof module === 'object' && module.exports ? require('./geometry.js') : root.SurfaceGeometry;
  const api = factory(geometry);
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MiterMesh = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (G) {
  'use strict';
  // Millimetres, positive-area XY outline, top Z=0, thickness and drops point down.
  // Parts are separate solids. Coincident contact faces are deliberately retained
  // so an exploded view can show each physical cut; hide contact faces in assembly.
  const EPS = 1e-7;
  const dot = (a,b) => a.x*b.x+a.y*b.y+(a.z||0)*(b.z||0);
  const sub = (a,b) => ({x:a.x-b.x,y:a.y-b.y,z:(a.z||0)-(b.z||0)});
  const cross = (a,b) => ({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
  const norm = a => Math.hypot(a.x,a.y,a.z||0);
  const unit = a => {const l=norm(a);return {x:a.x/l,y:a.y/l,z:(a.z||0)/l};};
  const dist = (a,b) => norm(sub(a,b));
  const cross2 = (a,b) => a.x*b.y-a.y*b.x;
  const issue = (code,message,extra={}) => ({code,message,...extra});
  const zpoint = (p,z) => ({x:p.x,y:p.y,z});
  function clean(points) {
    const result=[];
    for(const p of points)if(!result.length||dist(p,result[result.length-1])>EPS)result.push({...p});
    if(result.length>1&&dist(result[0],result[result.length-1])<=EPS)result.pop();
    return result;
  }
  function faceNormal(vertices) {
    for(let i=1;i<vertices.length-1;i++){
      const n=cross(sub(vertices[i],vertices[0]),sub(vertices[i+1],vertices[0]));
      if(norm(n)>EPS)return unit(n);
    }
    return null;
  }
  function emit(faces,partId,kind,vertices,hint,extra={}) {
    let v=clean(vertices),n=faceNormal(v);if(v.length<3||!n)return;
    if(hint&&dot(n,hint)<0){v=v.reverse();n=unit({x:-n.x,y:-n.y,z:-n.z});}
    faces.push({partId,kind,vertices:v,normal:n,...extra});
  }
  function intersection(p,u,q,v) {
    const d=cross2(u,v);if(Math.abs(d)<1e-9)return null;
    const k=cross2(sub(q,p),v)/d;
    return {x:p.x+u.x*k,y:p.y+u.y*k};
  }
  function basis(outer,index) {
    const a=outer[index],b=outer[(index+1)%outer.length],length=G.distance(a,b);
    const tangent={x:(b.x-a.x)/length,y:(b.y-a.y)/length};
    return {a,b,length,tangent,inward:{x:-tangent.y,y:tangent.x}};
  }
  const at = (b,s,d=0) => ({x:b.a.x+b.tangent.x*s+b.inward.x*d,y:b.a.y+b.tangent.y*s+b.inward.y*d});
  function topBoundary(outer,panels,thickness) {
    const segments=[];
    outer.forEach((v,edgeIndex)=>{
      const b=basis(outer,edgeIndex),attached=panels.map((p,index)=>({p,index})).filter(x=>x.p.edgeIndex===edgeIndex);
      const positions=[0,b.length,...attached.flatMap(x=>[x.p.offset,x.p.offset+x.p.length])].sort((a,b)=>a-b);
      const cuts=positions.filter((x,i)=>!i||x-positions[i-1]>EPS);
      for(let j=0;j<cuts.length-1;j++){
        const start=cuts[j],end=cuts[j+1],mid=(start+end)/2,strip=attached.find(x=>mid>=x.p.offset-EPS&&mid<=x.p.offset+x.p.length+EPS);
        segments.push({a:at(b,start),b:at(b,end),basis:b,offset:strip?thickness:0,panelIndex:strip?strip.index:null,edgeIndex});
      }
    });
    for(let i=0;i<segments.length;i++){
      const current=segments[i],prev=segments[(i+segments.length-1)%segments.length],next=segments[(i+1)%segments.length];
      const shifted=(s,p)=>({x:p.x+s.basis.inward.x*s.offset,y:p.y+s.basis.inward.y*s.offset});
      current.lowerA=intersection(shifted(current,current.a),current.basis.tangent,shifted(prev,current.a),prev.basis.tangent)||shifted(current,current.a);
      current.lowerB=intersection(shifted(current,current.b),current.basis.tangent,shifted(next,current.b),next.basis.tangent)||shifted(current,current.b);
    }
    const bottom=clean(segments.flatMap(s=>[s.lowerA,s.lowerB]));
    return {segments,bottom};
  }
  function freeEndSlope(outer,panel,end,b,thickness) {
    const s=end==='start'?panel.offset:panel.offset+panel.length;
    const corner=end==='start'?s<=EPS:Math.abs(s-b.length)<=EPS;
    if(!corner)return 0;
    const other=basis(outer,(panel.edgeIndex+(end==='start'?-1:1)+outer.length)%outer.length);
    const v=at(b,s),q=intersection(at(b,s,thickness),b.tangent,v,other.tangent);
    return q?dot(sub(q,v),b.tangent)/thickness:0;
  }
  function stripConfigs(outer,panels,joints,thickness) {
    const configs=panels.map((p,index)=>{
      const b=basis(outer,p.edgeIndex);
      return {p,index,b,start:{free:freeEndSlope(outer,p,'start',b,thickness)},end:{free:freeEndSlope(outer,p,'end',b,thickness)}};
    });
    for(const j of joints){
      const a=configs[j.aIndex],b=configs[j.bIndex];
      const q=j.kind==='seam'?null:intersection(
        {x:j.point.x+a.b.inward.x*thickness,y:j.point.y+a.b.inward.y*thickness},a.b.tangent,
        {x:j.point.x+b.b.inward.x*thickness,y:j.point.y+b.b.inward.y*thickness},b.b.tangent);
      if(j.kind!=='seam'&&!q)throw new RangeError('Külgede nurga poolituspinda ei saanud arvutada.');
      const jointId='side-'+[String(a.p.id),String(b.p.id)].sort().join('-');
      for(const [c,end]of [[a,j.aEnd],[b,j.bEnd]]){
        c[end].joint={...j,jointId,slope:j.kind==='seam'?1:dot(sub(q,j.point),c.b.tangent)/thickness};
      }
    }
    return configs;
  }
  function polygonArea(points) {
    return points.reduce((s,p,i)=>s+p.x*points[(i+1)%points.length].y-p.y*points[(i+1)%points.length].x,0)/2;
  }
  function clipHalfPlane(poly,a,b,inside=true) {
    if(!poly.length)return [];
    const edge=sub(b,a),side=p=>cross2(edge,sub(p,a))*(inside?1:-1),out=[];
    for(let i=0;i<poly.length;i++){
      const p=poly[i],q=poly[(i+1)%poly.length],sp=side(p),sq=side(q),pin=sp>=-EPS,qin=sq>=-EPS;
      if(pin)out.push(p);
      if(pin!==qin){const t=sp/(sp-sq);out.push({x:p.x+(q.x-p.x)*t,y:p.y+(q.y-p.y)*t});}
    }
    return clean(out);
  }
  // Convex A minus convex B, partitioned into disjoint convex polygons.
  function difference(a,b) {
    let remainder=a;const result=[];
    for(let i=0;i<b.length&&remainder.length>=3;i++){
      const from=b[i],to=b[(i+1)%b.length],outside=clipHalfPlane(remainder,from,to,false);
      if(outside.length>=3&&Math.abs(polygonArea(outside))>EPS)result.push(outside);
      remainder=clipHalfPlane(remainder,from,to,true);
    }
    return result;
  }
  function stripCrossSection(config,depth,thickness,start,end) {
    const width=Math.min(thickness,depth),length=config.p.length;
    return [{x:0,y:0},{x:length,y:0},{x:length+end*width,y:width},{x:start*width,y:width}];
  }
  function buildStripFaces(faces,config,thickness) {
    const {p,b}=config,levels=[0,thickness,p.drop];
    for(const end of ['start','end'])if(config[end].joint&&config[end].joint.heightMm<p.drop-EPS)levels.push(config[end].joint.heightMm);
    const cuts=levels.filter(h=>h>=0&&h<=p.drop+EPS).sort((a,b)=>a-b).filter((h,i,a)=>!i||h-a[i-1]>EPS);
    const world=(q,h)=>{const a=at(b,p.offset+q.x,q.y);return {x:a.x,y:a.y,z:-h};};
    let previous=null;
    for(let band=0;band<cuts.length-1;band++){
      const h0=cuts[band],h1=cuts[band+1],mid=(h0+h1)/2;
      const configFor=end=>{const e=config[end],joint=e.joint&&mid<e.joint.heightMm+EPS?e.joint:null;return {joint,slope:joint?joint.slope:e.free};};
      const start=configFor('start'),end=configFor('end');
      const low=stripCrossSection(config,h0,thickness,start.slope,end.slope),high=stripCrossSection(config,h1,thickness,start.slope,end.slope);
      if(previous){
        for(const poly of difference(clean(previous),clean(low)))emit(faces,p.id,'end',poly.map(q=>world(q,h0)),{x:0,y:0,z:-1},{transition:true});
        for(const poly of difference(clean(low),clean(previous)))emit(faces,p.id,'end',poly.map(q=>world(q,h0)),{x:0,y:0,z:1},{transition:true});
      }
      for(let edge=0;edge<4;edge++){
        const next=(edge+1)%4,v=[world(low[edge],h0),world(low[next],h0),world(high[next],h1),world(high[edge],h1)];
        let kind,hint,meta={};
        if(edge===0){kind='outer';hint={x:-b.inward.x,y:-b.inward.y,z:0};}
        else if(edge===2){
          const topBevel=h1<=thickness+EPS;kind=topBevel?'bevel':'inner';hint={x:b.inward.x,y:b.inward.y,z:topBevel?1:0};
          if(topBevel)meta={contact:true,jointType:'top-side',jointId:'top-'+p.id,bevelDeg:45};
        }else{
          const c=edge===1?end:start,sign=edge===1?1:-1;
          kind=c.joint?'bevel':'end';hint={x:sign*(b.tangent.x-c.slope*b.inward.x),y:sign*(b.tangent.y-c.slope*b.inward.y),z:0};
          if(c.joint)meta={contact:true,jointType:'side-side',jointId:c.joint.jointId,bevelDeg:c.joint.bevelDeg,jointKind:c.joint.kind};
        }
        emit(faces,p.id,kind,v,hint,{...meta,depthFrom:h0,depthTo:h1});
      }
      previous=high;
    }
    if(previous)emit(faces,p.id,'bottom',previous.map(q=>world(q,p.drop)),{x:0,y:0,z:-1});
  }
  function build(outer,panels=[],thickness=20) {
    const faces=[],warnings=[],errors=[];
    const invalid=()=>({valid:false,faces:[],warnings,errors,joints:[],stockBounds:{}});
    if(!G){errors.push(issue('MISSING_GEOMETRY','Geomeetria moodul puudub.'));return invalid();}
    const polygon=G.validatePolygon(outer);
    if(!polygon.valid){errors.push(...polygon.errors);return invalid();}
    if(G.signedArea(outer)<=0){errors.push(issue('OUTER_DIRECTION','Kontuur peab kulgema vastupäeva.'));return invalid();}
    if(!Number.isFinite(thickness)||thickness<=0){errors.push(issue('INVALID_THICKNESS','Plaadi paksus peab olema positiivne arv.'));return invalid();}
    if(!Array.isArray(panels)){errors.push(issue('INVALID_PANELS','Servad peavad olema loendina.'));return invalid();}
    const ids=new Set(['top']);
    panels.forEach((p,index)=>{
      const check=G.validatePanel(outer,p);errors.push(...check.errors.map(e=>({...e,panelIndex:index})));
      if(!p||typeof p.id!=='string'||!p.id||ids.has(p.id))errors.push(issue('INVALID_PART_ID','Servadel peavad olema erinevad tunnused.',{panelIndex:index}));else ids.add(p.id);
      if(p&&Number.isFinite(p.drop)&&p.drop<thickness-EPS)errors.push(issue('DROP_BELOW_THICKNESS','Täispaksusega 45° liite jaoks peab serva sügavus olema vähemalt plaadi paksus.',{panelIndex:index}));
      if(p&&p.thickness!=null&&Math.abs(p.thickness-thickness)>EPS)errors.push(issue('MIXED_THICKNESS','Selle liitemudeli detailidel peab olema sama plaadipaksus.',{panelIndex:index}));
    });
    if(errors.length)return invalid();
    let joints,profile,configs;
    try{
      if(typeof G.panelJoints!=='function')throw new Error('Külgühenduste geomeetria puudub.');
      joints=G.panelJoints(outer,panels);
      profile=topBoundary(outer,panels,thickness);
      const bottomCheck=G.validatePolygon(profile.bottom);
      if(!bottomCheck.valid||G.signedArea(profile.bottom)<=0){errors.push(issue('THICKNESS_COLLISION','Paksus või servade vahed tekitavad alumises kontuuris kattumise. Vähenda paksust või muuda kontuuri.'));return invalid();}
      configs=stripConfigs(outer,panels,joints,thickness);
      for(const c of configs){
        const slopes=[c.start.free,c.start.joint?.slope??c.start.free].flatMap(a=>[c.end.free,c.end.joint?.slope??c.end.free].map(b=>[a,b]));
        for(const [a,b]of slopes)if(c.p.length+(b-a)*thickness<=EPS){errors.push(issue('STRIP_TOO_NARROW','Serv on valitud paksuse ja otsaliidete jaoks liiga lühike.',{panelIndex:c.index}));break;}
      }
      if(errors.length)return invalid();
    }catch(error){errors.push(issue(error.code||'JOINT_GEOMETRY',error.message));return invalid();}
    emit(faces,'top','top',outer.map(p=>zpoint(p,0)),{x:0,y:0,z:1});
    emit(faces,'top','bottom',profile.bottom.map(p=>zpoint(p,-thickness)),{x:0,y:0,z:-1});
    profile.segments.forEach((s,index)=>{
      const attached=s.panelIndex!=null,p=attached?panels[s.panelIndex]:null,n=s.basis.inward;
      emit(faces,'top',attached?'bevel':'end',[zpoint(s.a,0),zpoint(s.b,0),zpoint(s.lowerB,-thickness),zpoint(s.lowerA,-thickness)],{x:-n.x,y:-n.y,z:attached?-1:0},attached?{contact:true,jointType:'top-side',jointId:'top-'+p.id,bevelDeg:45}:{});
      const previous=profile.segments[(index+profile.segments.length-1)%profile.segments.length];
      if(dist(previous.lowerB,s.lowerA)>EPS)emit(faces,'top','end',[zpoint(s.a,0),zpoint(previous.lowerB,-thickness),zpoint(s.lowerA,-thickness)],null,{transition:true});
    });
    configs.forEach(c=>buildStripFaces(faces,c,thickness));
    for(const j of joints){
      if(j.kind==='corner'&&Math.abs(j.bevelDeg-45)>1e-5)warnings.push(issue('NON_RIGHT_ANGLE','Külgede nurk nõuab '+Number(j.bevelDeg.toFixed(2))+'° poolituslõiget.',{panelIndices:[j.aIndex,j.bIndex],bevelDeg:j.bevelDeg}));
      if(Math.abs(panels[j.aIndex].drop-panels[j.bIndex].drop)>EPS)warnings.push(issue('PARTIAL_HEIGHT_MITER','Eri sügavusega servade otsaliide ulatub väiksema sügavuseni.',{panelIndices:[j.aIndex,j.bIndex],heightMm:j.heightMm}));
    }
    const stockBounds={};
    for(const c of configs){
      const vertices=faces.filter(f=>f.partId===c.p.id).flatMap(f=>f.vertices),origin=at(c.b,c.p.offset);
      const along=vertices.map(v=>dot(sub(v,origin),c.b.tangent));
      const minAlong=Math.min(...along),maxAlong=Math.max(...along);
      const extensionStartMm=Math.max(0,-minAlong)>EPS?Math.max(0,-minAlong):0;
      const extensionEndMm=Math.max(0,maxAlong-c.p.length)>EPS?Math.max(0,maxAlong-c.p.length):0;
      const requiredLengthMm=c.p.length+extensionStartMm+extensionEndMm;
      stockBounds[c.p.id]={partId:c.p.id,minAlongMm:minAlong,maxAlongMm:maxAlong,minDropMm:0,maxDropMm:c.p.drop,nominalLengthMm:c.p.length,nominalDropMm:c.p.drop,requiredLengthMm,requiredDropMm:c.p.drop,extensionStartMm,extensionEndMm,maxExtensionMm:Math.max(extensionStartMm,extensionEndMm)};
      if(extensionStartMm||extensionEndMm)warnings.push(issue('STOCK_EXTENSION','Serva toorik vajab liite tõttu '+Number((extensionStartMm+extensionEndMm).toFixed(2))+' mm lisapikkust.',{partId:c.p.id,extensionStartMm,extensionEndMm,requiredLengthMm,nominalLengthMm:c.p.length}));
    }
    return {valid:true,faces,warnings,errors,joints,stockBounds};
  }
  return Object.freeze({build});
});
