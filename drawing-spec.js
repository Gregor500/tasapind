(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./geometry.js') : root.SurfaceGeometry,
    isNode ? require('./miter-mesh.js') : root.MiterMesh);
  if (isNode) module.exports = api;
  if (root) root.DrawingSpec = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (G, M) {
  'use strict';
  const EPS = 1e-6;
  const finishLabels = Object.freeze({straight:'Sirge',chamfer:'Väike faas',round:'Ümardatud'});
  const angleConvention = Object.freeze({
    cutDeg:'Lõikepinna ja nähtava materjalipinna vaheline väiksem nurk: 90° on täisnurkne lõige, 45° kaldlõige.',
    bevelDeg:'Kõrvalekalle täisnurksest lõikest; bevelDeg = 90° − cutDeg. See ei määra masina seadistust.',
    depth:'Sügavus algab pealispinna ülapinnast ja suureneb allapoole.',
    direction:'Algus ja lõpp järgivad kontuuripunktide järjekorda.'
  });
  const near = (a,b) => Math.abs(a-b) <= EPS;
  const degrees = value => {
    const n=value*180/Math.PI;
    return near(n,Math.round(n)) ? Math.round(n) : n;
  };
  const copyPoint = p => ({x:p.x===0?0:p.x,y:p.y===0?0:p.y});
  function basis(points,index) {
    const start=points[index],end=points[(index+1)%points.length],length=G.distance(start,end);
    const tangent={x:(end.x-start.x)/length,y:(end.y-start.y)/length};
    return {start,end,length,tangent,inward:{x:-tangent.y,y:tangent.x}};
  }
  const dot2 = (a,b) => a.x*b.x+a.y*b.y;
  function cutFromFace(face,b,thickness) {
    // Both normals refer to actual mesh planes. Absolute dot gives the acute
    // plane-to-plane angle, not a CNC or bridge-saw axis setting.
    const normal=face.normal,normalLength=Math.hypot(normal.x,normal.y,normal.z);
    const faceDot=Math.min(1,Math.max(0,Math.abs(dot2(normal,b.inward))/normalLength));
    const cutDeg=degrees(Math.acos(faceDot)),bevelDeg=90-cutDeg;
    const along=dot2(normal,b.tangent),slope=-dot2(normal,b.inward)/along;
    return {cutDeg,bevelDeg:near(bevelDeg,0)?0:bevelDeg,slope:near(slope,0)?0:slope,
      backOffsetMm:near(slope*thickness,0)?0:slope*thickness,
      normal:{x:normal.x,y:normal.y,z:normal.z}};
  }
  function endSpecification(panelIndex,end,sourcePanels,panelSpecs,mesh,b,thickness) {
    const panel=sourcePanels[panelIndex];
    const joint=mesh.joints.find(j=>(j.aIndex===panelIndex&&j.aEnd===end)||(j.bIndex===panelIndex&&j.bEnd===end));
    const mateIndex=joint?(joint.aIndex===panelIndex?joint.bIndex:joint.aIndex):null;
    const connection=joint?{
      mateId:sourcePanels[mateIndex].id,mateLabel:panelSpecs[mateIndex].label,
      kind:joint.kind,heightMm:joint.heightMm,turnDeg:joint.turnDeg,
      interiorDeg:joint.kind==='corner'?180-joint.turnDeg:180,
      bevelDeg:joint.bevelDeg,cutDeg:90-joint.bevelDeg
    }:null;
    const faces=mesh.faces.filter(face=>face.partId===panel.id&&!face.transition&&
      (face.kind==='end'||face.jointType==='side-side')&&
      (end==='start'?dot2(face.normal,b.tangent)<-EPS:dot2(face.normal,b.tangent)>EPS));
    const candidates=faces.map(face=>{
      const cut=cutFromFace(face,b,thickness),connected=face.jointType==='side-side';
      return {fromDepthMm:face.depthFrom,toDepthMm:face.depthTo,heightMm:face.depthTo-face.depthFrom,
        ...cut,kind:connected?'miter':near(cut.cutDeg,90)?'square':'trim',
        ...(connected?{jointKind:joint.kind,mateId:connection.mateId,mateLabel:connection.mateLabel,
          turnDeg:joint.turnDeg,interiorDeg:connection.interiorDeg}:{})};
    }).sort((a,b)=>a.fromDepthMm-b.fromDepthMm);
    const runs=[];
    for (const candidate of candidates) {
      const last=runs[runs.length-1];
      if(last&&near(last.toDepthMm,candidate.fromDepthMm)&&last.kind===candidate.kind&&
        last.mateId===candidate.mateId&&near(last.cutDeg,candidate.cutDeg)&&near(last.slope,candidate.slope)){
        last.toDepthMm=candidate.toDepthMm;last.heightMm=last.toDepthMm-last.fromDepthMm;
      }else runs.push(candidate);
    }
    const sameAngle=runs.length&&runs.every(run=>near(run.cutDeg,runs[0].cutDeg));
    return {end,uniform:runs.length===1,kind:runs.length===1?runs[0].kind:'mixed',
      cutDeg:sameAngle?runs[0].cutDeg:null,bevelDeg:sameAngle?runs[0].bevelDeg:null,
      joint:connection,freeHeightMm:panel.drop-(connection?.heightMm||0),runs};
  }
  const cross2 = (a,b) => a.x*b.y-a.y*b.x;
  const sub2 = (a,b) => ({x:a.x-b.x,y:a.y-b.y});
  const mix2 = (a,b,u) => ({x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u});
  const length2 = a => Math.hypot(a.x,a.y);
  const samePoint = (a,b) => length2(sub2(a,b))<=EPS;
  const area2 = points => points.reduce((sum,p,i)=>sum+cross2(p,points[(i+1)%points.length]),0)/2;
  function viewBounds(points) {
    const xs=points.map(p=>p.x),ys=points.map(p=>p.y);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    return {minX,minY,maxX,maxY,width:maxX-minX,height:maxY-minY};
  }
  function cleanLoop(points) {
    const out=points.filter((p,i)=>!i||!samePoint(p,points[i-1])).map(copyPoint);
    if(out.length>1&&samePoint(out[0],out[out.length-1]))out.pop();
    let changed=true;
    while(changed&&out.length>3){
      changed=false;
      for(let i=0;i<out.length;i++){
        const a=out[(i+out.length-1)%out.length],b=out[i],c=out[(i+1)%out.length];
        if(Math.abs(cross2(sub2(b,a),sub2(c,b)))<=EPS*Math.max(1,length2(sub2(c,a)))){
          out.splice(i,1);changed=true;break;
        }
      }
    }
    if(area2(out)<0)out.reverse();
    const first=out.reduce((best,p,i)=>p.y<out[best].y-EPS||(near(p.y,out[best].y)&&p.x<out[best].x)?i:best,0);
    return out.slice(first).concat(out.slice(0,first));
  }
  function hull(points) {
    const sorted=points.map(copyPoint).sort((a,b)=>a.x-b.x||a.y-b.y)
      .filter((p,i,a)=>!i||!samePoint(p,a[i-1]));
    const half=sequence=>{
      const out=[];
      for(const p of sequence){
        while(out.length>1&&cross2(sub2(out[out.length-1],out[out.length-2]),sub2(p,out[out.length-1]))<=EPS)out.pop();
        out.push(p);
      }
      return out;
    };
    return cleanLoop(half(sorted).slice(0,-1).concat(half(sorted.slice().reverse()).slice(0,-1)));
  }
  function lineSplits(a,b,c,d) {
    const u=sub2(b,a),v=sub2(d,c),w=sub2(c,a),den=cross2(u,v),len=dot2(u,u);
    if(Math.abs(den)>EPS){
      const t=cross2(w,v)/den,q=cross2(w,u)/den;
      return t>EPS&&t<1-EPS&&q>=-EPS&&q<=1+EPS?[t]:[];
    }
    if(Math.abs(cross2(w,u))>EPS*Math.max(1,Math.sqrt(len)))return [];
    return [dot2(sub2(c,a),u)/len,dot2(sub2(d,a),u)/len].filter(t=>t>EPS&&t<1-EPS);
  }
  function insidePolygon(point,points) {
    let positive=false,negative=false;
    for(let i=0;i<points.length;i++){
      const v=cross2(sub2(points[(i+1)%points.length],points[i]),sub2(point,points[i]));
      if(v>EPS)positive=true;if(v<-EPS)negative=true;
    }
    return !(positive&&negative);
  }
  function mergeLines(lines) {
    const out=lines.map(line=>({a:copyPoint(line.a),b:copyPoint(line.b)}));
    let changed=true;
    while(changed){
      changed=false;
      outer:for(let i=0;i<out.length;i++)for(let j=i+1;j<out.length;j++){
        const a=out[i],b=out[j],common=samePoint(a.a,b.a)?[a.b,b.b,a.a]:
          samePoint(a.a,b.b)?[a.b,b.a,a.a]:samePoint(a.b,b.a)?[a.a,b.b,a.b]:samePoint(a.b,b.b)?[a.a,b.a,a.b]:null;
        if(common){
          const [p,q,join]=common;
          if(Math.abs(cross2(sub2(p,join),sub2(q,join)))<=EPS*Math.max(1,length2(sub2(p,q)))&&dot2(sub2(p,join),sub2(q,join))<=EPS){
            out[i]={a:p,b:q};out.splice(j,1);changed=true;break outer;
          }
        }
      }
    }
    return out;
  }
  function planView(localFaces,sectionAtMm) {
    const projectedFaces=localFaces.filter(face=>face.upward).map(face=>({...face,points:face.vertices.map(copyPoint)}))
      .filter(face=>Math.abs(area2(face.points))>EPS);
    const edges=localFaces.flatMap(face=>face.vertices.map((a,i)=>({a,b:face.vertices[(i+1)%face.vertices.length]})))
      .filter(line=>!samePoint(line.a,line.b));
    const unique=[];
    for(const edge of edges){
      const splits=[0,1,...edges.flatMap(other=>lineSplits(edge.a,edge.b,other.a,other.b))]
        .sort((a,b)=>a-b).filter((value,i,array)=>!i||!near(value,array[i-1]));
      for(let i=0;i<splits.length-1;i++){
        const from=splits[i],to=splits[i+1],mid=(from+to)/2,p= mix2(edge.a,edge.b,mid);
        const depth=edge.a.depth+(edge.b.depth-edge.a.depth)*mid;
        let nearest=Infinity;
        for(const face of projectedFaces)if(insidePolygon(p,face.points)){
          // All upward faces in this model are planar: either the 45° upper
          // contact (depth=inward), or a horizontal shoulder between end cuts.
          nearest=Math.min(nearest,face.depthAt(p));
        }
        const candidate={a:mix2(edge.a,edge.b,from),b:mix2(edge.a,edge.b,to),visible:depth<=nearest+EPS};
        const prior=unique.find(line=>(samePoint(line.a,candidate.a)&&samePoint(line.b,candidate.b))||
          (samePoint(line.a,candidate.b)&&samePoint(line.b,candidate.a)));
        if(prior)prior.visible=prior.visible||candidate.visible;else unique.push(candidate);
      }
    }
    // Every panel in MiterMesh is a stack of positive-width quadrilaterals
    // sharing its outer 0..L edge. Their orthographic union is this convex
    // envelope, including lower shoulders and concave/scarf stock extensions.
    const outline=hull(localFaces.flatMap(face=>face.vertices));
    return {outline,visibleLines:mergeLines(unique.filter(line=>line.visible)),
      hiddenLines:mergeLines(unique.filter(line=>!line.visible)),bounds:viewBounds(outline),sectionAtMm};
  }
  function transverseSection(localFaces,atMm) {
    const nodes=[],segments=[];
    const node=point=>{
      const existing=nodes.findIndex(p=>samePoint(p,point));
      if(existing>=0)return existing;nodes.push(point);return nodes.length-1;
    };
    for(const face of localFaces){
      const intersections=[];
      const add=p=>{const q={x:p.y,y:p.depth};if(!intersections.some(v=>samePoint(v,q)))intersections.push(q);};
      for(let i=0;i<face.vertices.length;i++){
        const a=face.vertices[i],b=face.vertices[(i+1)%face.vertices.length],da=a.x-atMm,db=b.x-atMm;
        if(Math.abs(da)<=EPS)add(a);
        if((da< -EPS&&db>EPS)||(da>EPS&&db< -EPS)){
          const u=da/(da-db);add({y:a.y+(b.y-a.y)*u,depth:a.depth+(b.depth-a.depth)*u});
        }
      }
      if(intersections.length<2)continue;
      let best=null,largest=0;
      for(let i=0;i<intersections.length;i++)for(let j=i+1;j<intersections.length;j++){
        const length=length2(sub2(intersections[i],intersections[j]));
        if(length>largest){largest=length;best=[intersections[i],intersections[j]];}
      }
      if(!best||largest<=EPS)continue;
      const edge=best.map(node);
      if(!segments.some(s=>s.includes(edge[0])&&s.includes(edge[1])))segments.push(edge);
    }
    const used=new Set(),loops=[];
    for(let first=0;first<segments.length;first++){
      if(used.has(first))continue;
      const loop=[segments[first][0]],start=loop[0];let cursor=segments[first][1];used.add(first);
      while(cursor!==start){
        loop.push(cursor);
        const next=segments.findIndex((edge,i)=>!used.has(i)&&edge.includes(cursor));
        if(next<0)break;
        used.add(next);cursor=segments[next][0]===cursor?segments[next][1]:segments[next][0];
      }
      if(cursor===start&&loop.length>=3)loops.push(cleanLoop(loop.map(i=>nodes[i])));
    }
    const points=loops.sort((a,b)=>Math.abs(area2(b))-Math.abs(area2(a)))[0]||[];
    return {points,atMm,bounds:points.length?viewBounds(points):null,topCutDeg:45,bottomCutDeg:90};
  }
  function pieceViews(panel,mesh,b) {
    const origin={x:b.start.x+b.tangent.x*panel.offset,y:b.start.y+b.tangent.y*panel.offset};
    const localFaces=mesh.faces.filter(face=>face.partId===panel.id).map(face=>{
      const vertices=face.vertices.map(p=>{
        const from={x:p.x-origin.x,y:p.y-origin.y};
        return {x:dot2(from,b.tangent),y:dot2(from,b.inward),depth:-p.z};
      });
      const n={x:dot2(face.normal,b.tangent),y:dot2(face.normal,b.inward),depth:-face.normal.z};
      const first=vertices[0],constant=n.x*first.x+n.y*first.y+n.depth*first.depth;
      return {vertices,upward:face.normal.z>EPS,
        depthAt:p=>(constant-n.x*p.x-n.y*p.y)/n.depth};
    });
    const atMm=panel.length/2;
    return {plan:planView(localFaces,atMm),section:transverseSection(localFaces,atMm)};
  }
  function build(state) {
    const result={valid:false,thicknessMm:null,edges:[],panels:[],undersidePoints:[],errors:[],warnings:[],angleConvention};
    if(!G||!M){result.errors.push({code:'MISSING_GEOMETRY',message:'Joonise geomeetria moodul puudub.'});return result;}
    const thickness=state?.slabs?.[state?.material]?.thickness;
    result.thicknessMm=Number.isFinite(thickness)?thickness:null;
    // MiterMesh has a convenience default of 20 mm. A fabrication drawing
    // must use the actual project thickness instead of silently adopting it.
    if(!Number.isFinite(thickness)||thickness<=0){
      result.errors.push({code:'INVALID_THICKNESS',message:'Plaadi paksus peab olema positiivne arv.'});
      return result;
    }
    const points=state?.points,sourcePanels=state?.strips??[];
    const mesh=M.build(points,sourcePanels,thickness);
    result.errors=mesh.errors.map(e=>({...e}));
    result.warnings=mesh.warnings.map(e=>e.code==='NON_RIGHT_ANGLE'?{
      ...e,cutDeg:90-e.bevelDeg,
      message:'Külgede otsaliite lõikepinna nurk on '+Number((90-e.bevelDeg).toFixed(2))+'°.'
    }:{...e});
    if(!mesh.valid)return result;
    result.undersidePoints=mesh.faces.find(face=>face.partId==='top'&&face.kind==='bottom').vertices.map(copyPoint);
    const materialId=typeof state.material==='string'?state.material:null;
    result.materialId=materialId;
    result.finishLabel=finishLabels[state.finish]||finishLabels.straight;
    const byEdge=points.map((_,edgeIndex)=>sourcePanels.map((panel,index)=>({panel,index}))
      .filter(item=>item.panel.edgeIndex===edgeIndex).sort((a,b)=>a.panel.offset-b.panel.offset||a.index-b.index));
    const panelSpecs=sourcePanels.map((panel,index)=>{
      const edge=byEdge[panel.edgeIndex],partIndex=edge.findIndex(item=>item.index===index);
      const label='S'+(panel.edgeIndex+1)+(edge.length>1?'.'+(partIndex+1):'');
      const stock=mesh.stockBounds[panel.id];
      const transitionDepthsMm=mesh.faces.filter(face=>face.partId===panel.id&&face.transition)
        .map(face=>-face.vertices[0].z).sort((a,b)=>a-b)
        .filter((depth,i,array)=>!i||!near(depth,array[i-1]));
      return {id:panel.id,label,edgeIndex:panel.edgeIndex,offsetMm:panel.offset,lengthMm:panel.length,
        endOffsetMm:panel.offset+panel.length,dropMm:panel.drop,thicknessMm:thickness,
        topCutDeg:45,bottomCutDeg:90,stockLengthMm:stock.requiredLengthMm,
        stockDropMm:stock.requiredDropMm,extensionStartMm:stock.extensionStartMm,
        extensionEndMm:stock.extensionEndMm,transitionDepthsMm};
    });
    sourcePanels.forEach((panel,index)=>{
      const b=basis(points,panel.edgeIndex);
      panelSpecs[index].startCut=endSpecification(index,'start',sourcePanels,panelSpecs,mesh,b,thickness);
      panelSpecs[index].endCut=endSpecification(index,'end',sourcePanels,panelSpecs,mesh,b,thickness);
      panelSpecs[index].views=pieceViews(panel,mesh,b);
    });
    result.panels=panelSpecs;
    result.edges=points.map((point,index)=>{
      const b=basis(points,index),attached=byEdge[index].map(item=>panelSpecs[item.index]);
      const breaks=[0,b.length,...attached.flatMap(panel=>[panel.offsetMm,panel.endOffsetMm])]
        .sort((a,b)=>a-b).filter((value,i,array)=>!i||!near(value,array[i-1]));
      const topCutRuns=[];
      for(let i=0;i<breaks.length-1;i++){
        const fromMm=breaks[i],toMm=breaks[i+1],mid=(fromMm+toMm)/2;
        const panel=attached.find(part=>mid>part.offsetMm-EPS&&mid<part.endOffsetMm+EPS);
        topCutRuns.push({fromMm,toMm,lengthMm:toMm-fromMm,cutDeg:panel?45:90,bevelDeg:panel?45:0,
          kind:panel?'miter':'square',...(panel?{panelId:panel.id,panelLabel:panel.label}:{finishLabel:result.finishLabel})});
      }
      return {id:'S'+(index+1),label:'S'+(index+1),index,lengthMm:b.length,
        start:copyPoint(b.start),end:copyPoint(b.end),tangent:{...b.tangent},
        outward:{x:-b.inward.x,y:-b.inward.y},attachedSegments:attached,topCutRuns,
        finishLabel:topCutRuns.some(run=>run.kind==='square')?result.finishLabel:null};
    });
    result.valid=true;
    return result;
  }
  return Object.freeze({build,angleConvention});
});
