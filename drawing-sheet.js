(function (root, factory) {
  const isNode = typeof module === 'object' && module.exports;
  const api = factory(isNode ? require('./geometry.js') : root.SurfaceGeometry,
    isNode ? require('./drawing-spec.js') : root.DrawingSpec);
  if (isNode) module.exports = api;
  if (root) root.DrawingSheet = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (G, D) {
  'use strict';
  const WIDTH = 1000, MARGIN = 44, CONTENT = WIDTH - MARGIN * 2;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const fmt = value => Number(value).toLocaleString('et-EE', {useGrouping:false,maximumFractionDigits:3});
  const coord = value => Number(Number(value).toFixed(4));
  const signed = value => (value > 0 ? '+' : '') + fmt(value);
  const pointList = points => points.map(p => coord(p.x) + ',' + coord(p.y)).join(' ');
  function wrap(value, limit) {
    const words = String(value ?? '').replace(/\s+/g,' ').trim().split(' '), lines = [];
    let line = '';
    for (let word of words) {
      while(word.length > limit) {
        if(line){lines.push(line);line='';}
        lines.push(word.slice(0,limit));word=word.slice(limit);
      }
      if(line.length + word.length + 1 > limit){lines.push(line);line=word;}
      else line += (line ? ' ' : '') + word;
    }
    if(line)lines.push(line);
    return lines.length ? lines : [''];
  }
  const style = `<style>
    .drawing-sheet-export text{font-family:Arial,Helvetica,sans-serif;fill:#253034;font-size:14px}
    .ds-title{font-size:27px;font-weight:600;letter-spacing:-.4px}
    .ds-overline{font-size:10px;font-weight:700;letter-spacing:1.6px;fill:#647273}
    .ds-heading{font-size:17px;font-weight:600}
    .ds-body{font-size:14px}.ds-small{font-size:12px;fill:#647273}
    .ds-label{font-size:14px;font-weight:600}.ds-number{font-variant-numeric:tabular-nums}
    .ds-rule{stroke:#dbe1e0;stroke-width:1;fill:none}
    .ds-outline{stroke:#465355;stroke-width:1.5;fill:#edf1ef;stroke-linejoin:round}
    .ds-dim{stroke:#8b9797;stroke-width:.8;fill:none}
    .ds-hidden{stroke:#7e9290;stroke-width:1;stroke-dasharray:4 3;fill:none}
    .ds-section-line{stroke:#2c7972;stroke-width:1;stroke-dasharray:10 3 2 3;fill:none}
    .ds-miter{stroke:#2c7972;stroke-width:3;fill:none;stroke-linecap:round}
    .ds-free{stroke:#465355;stroke-width:1.5;fill:none;stroke-linecap:round}
  </style>`.replace(/\.ds-/g,'.drawing-sheet-export .ds-');
  // Every orthographic view keeps one common X/Y scale. Long plan views use a
  // marked longitudinal break instead of stretching the material thickness.
  function panelFigure(panel,kind,width=400) {
    const height=kind==='elevation'?222:250,out=[];
    const text=(x,y,value,cls='ds-body',anchor='start')=>out.push(`<text x="${coord(x)}" y="${coord(y)}" class="${cls}" text-anchor="${anchor}">${esc(value)}</text>`);
    const line=(a,b,cls='ds-free',extra='')=>out.push(`<line x1="${coord(a.x)}" y1="${coord(a.y)}" x2="${coord(b.x)}" y2="${coord(b.y)}" class="${cls}"${extra}/>`);
    const dim=(a,b,offset,value,vertical=false)=>{
      const n=vertical?{x:-1,y:0}:{x:0,y:-1};
      const p={x:a.x+n.x*offset,y:a.y+n.y*offset},q={x:b.x+n.x*offset,y:b.y+n.y*offset};
      for(const v of [a,b])line({x:v.x+n.x*4,y:v.y+n.y*4},{x:v.x+n.x*(offset+4),y:v.y+n.y*(offset+4)},'ds-dim');
      line(p,q,'ds-dim');
      for(const v of [p,q])line({x:v.x-3,y:v.y+3},{x:v.x+3,y:v.y-3},'ds-dim');
      const side=Math.sign(offset)||1,x=(p.x+q.x)/2+n.x*12*side,y=(p.y+q.y)/2+n.y*12*side;
      out.push(`<text x="${coord(x)}" y="${coord(y)}" class="ds-label ds-number" text-anchor="middle"${vertical?` transform="rotate(-90 ${coord(x)} ${coord(y)})"`:''}>${esc(value)}</text>`);
    };
    const polygon=(points,fill='#edf1ef',extra='')=>out.push(`<polygon points="${pointList(points)}" fill="${fill}"${extra}/>`);
    const title=kind==='elevation'?'Eestvaade':kind==='plan'?'Pealtvaade':'Ristlõige A–A';
    const view=kind==='elevation'?'elevation':kind==='plan'?'piece-plan':'piece-section';
    out.push(`<g data-view="${view}" data-piece="${esc(panel.id)}">`);
    text(14,24,title,'ds-label');
    if(kind==='elevation'){
      const s=Math.min((width-90)/panel.stockLengthMm,83/panel.dropMm),dx=width/2-panel.stockLengthMm*s/2+panel.extensionStartMm*s,dy=110-panel.dropMm*s/2;
      const endOutline=(end,base,limit)=>end.runs.flatMap(run=>{
        const depths=[run.fromDepthMm,...(panel.thicknessMm>run.fromDepthMm&&panel.thicknessMm<run.toDepthMm?[panel.thicknessMm]:[]),run.toDepthMm];
        return depths.map(depth=>({x:dx+(base+limit(0,run.slope*Math.min(panel.thicknessMm,depth)))*s,y:dy+depth*s}));
      });
      const silhouette=[...endOutline(panel.startCut,0,Math.min),...endOutline(panel.endCut,panel.lengthMm,Math.max).reverse()];
      polygon(silhouette,'#edf1ef');
      polygon([{x:dx,y:dy},{x:dx+panel.lengthMm*s,y:dy},{x:dx+panel.lengthMm*s,y:dy+panel.dropMm*s},{x:dx,y:dy+panel.dropMm*s}],'none',' stroke="#465355" stroke-width="1.3"');
      for(const [end,base] of [[panel.startCut,0],[panel.endCut,panel.lengthMm]]){
        const profile=[];
        for(const run of end.runs){
          const depths=[run.fromDepthMm,...(panel.thicknessMm>run.fromDepthMm&&panel.thicknessMm<run.toDepthMm?[panel.thicknessMm]:[]),run.toDepthMm];
          for(const depth of depths)profile.push({x:dx+(base+run.slope*Math.min(panel.thicknessMm,depth))*s,y:dy+depth*s});
        }
        out.push(`<polyline points="${pointList(profile)}" class="ds-hidden" data-end-profile="${end.end}"/>`);
      }
      const start=panel.startCut.runs.find(run=>run.fromDepthMm<=panel.thicknessMm&&run.toDepthMm>=panel.thicknessMm),end=panel.endCut.runs.find(run=>run.fromDepthMm<=panel.thicknessMm&&run.toDepthMm>=panel.thicknessMm);
      line({x:dx+start.slope*panel.thicknessMm*s,y:dy+panel.thicknessMm*s},{x:dx+(panel.lengthMm+end.slope*panel.thicknessMm)*s,y:dy+panel.thicknessMm*s},'ds-hidden');
      polygon(silhouette,'none',' stroke="#465355" stroke-width="1.3" data-elevation-outline="true"');
      dim({x:dx,y:dy},{x:dx+panel.lengthMm*s,y:dy},24,fmt(panel.lengthMm));
      dim({x:dx,y:dy},{x:dx,y:dy+panel.dropMm*s},20,fmt(panel.dropMm),true);
      const at=panel.views.section.atMm,sx=dx+at*s;
      line({x:sx,y:dy-10},{x:sx,y:dy+panel.dropMm*s+16},'ds-section-line',` data-section-at="${at}"`);
      for(const hy of [dy-10,dy+panel.dropMm*s+16]){
        line({x:sx+15,y:hy},{x:sx-4,y:hy},'ds-free');
        polygon([{x:sx-4,y:hy},{x:sx+2,y:hy-3},{x:sx+2,y:hy+3}],'#465355');
        text(sx+20,hy+4,'A','ds-small');
      }
      text(dx,184,'Algus','ds-small');text(dx+panel.lengthMm*s,184,'Lõpp','ds-small','end');
      text(width/2,210,'A–A · '+fmt(at)+' mm algusest','ds-small','middle');
    }else if(kind==='plan'){
      const plan=panel.views.plan,b=plan.bounds,t=panel.thicknessMm,available=width-110;
      let scale=Math.min(available/b.width,48/t),windows=[{min:b.minX,max:b.maxX}],gap=0;
      if(scale*t<17){
        const xs=[...plan.outline,...plan.visibleLines.flatMap(edge=>[edge.a,edge.b]),...plan.hiddenLines.flatMap(edge=>[edge.a,edge.b])].map(p=>p.x);
        const middle=panel.lengthMm/2,left=Math.max(0,...xs.filter(x=>x<middle-1e-6))+1.5*t,right=Math.min(panel.lengthMm,...xs.filter(x=>x>middle+1e-6))-1.5*t;
        if(right>left+t&&!xs.some(x=>Math.abs(x-middle)<1e-6)){
          gap=22;windows=[{min:b.minX,max:left},{min:right,max:b.maxX}];
          scale=Math.min(3,48/t,(available-gap)/(left-b.minX+b.maxX-right));
        }
      }
      const drawn=windows.reduce((sum,w)=>sum+(w.max-w.min)*scale,0)+gap,ox=(width-drawn)/2,oy=97-t*scale/2;
      let offset=0;
      const clipPolygon=(points,min,max)=>{
        let result=points;
        for(const [bound,sign] of [[min,1],[max,-1]]){
          const next=[];
          for(let i=0;i<result.length;i++){
            const a=result[i],b=result[(i+1)%result.length],insideA=(a.x-bound)*sign>=-1e-8,insideB=(b.x-bound)*sign>=-1e-8;
            if(insideA)next.push(a);
            if(insideA!==insideB){const u=(bound-a.x)/(b.x-a.x);next.push({x:bound,y:a.y+(b.y-a.y)*u});}
          }result=next;
        }return result;
      };
      const clipLine=(a,b,min,max)=>{
        let from=0,to=1;const dx=b.x-a.x;
        if(Math.abs(dx)<1e-8){if(a.x<min-1e-8||a.x>max+1e-8)return null;}
        else{const lo=(min-a.x)/dx,hi=(max-a.x)/dx;from=Math.max(0,Math.min(lo,hi));to=Math.min(1,Math.max(lo,hi));if(to<from-1e-8)return null;}
        return [{x:a.x+(b.x-a.x)*from,y:a.y+(b.y-a.y)*from},{x:a.x+(b.x-a.x)*to,y:a.y+(b.y-a.y)*to}];
      };
      const maps=[];
      out.push(`<g data-plan-scale="${scale}" data-longitudinal-break="${windows.length>1}">`);
      for(const w of windows){
        const x=ox+offset,p=q=>({x:x+(q.x-w.min)*scale,y:oy+q.y*scale});maps.push({w,p});
        polygon(clipPolygon(plan.outline,w.min,w.max).map(p));
        for(const [segments,cls] of [[plan.hiddenLines,'ds-hidden'],[plan.visibleLines,'ds-free']])for(const segment of segments){
          const clipped=clipLine(segment.a,segment.b,w.min,w.max);if(clipped)line(p(clipped[0]),p(clipped[1]),cls);
        }
        offset+=(w.max-w.min)*scale+gap;
      }
      if(windows.length>1){
        const left=ox+(windows[0].max-windows[0].min)*scale,right=left+gap;
        for(const x of [left,right])out.push(`<path d="M ${coord(x-3)} ${coord(oy-5)} l 6 ${coord(t*scale/3+3)} -6 ${coord(t*scale/3)} 6 ${coord(t*scale/3+2)}" fill="none" stroke="#465355" stroke-width="1.3"/>`);
      }
      const first=maps[0].p({x:0,y:0}),last=maps[maps.length-1].p({x:panel.lengthMm,y:0});
      dim(first,last,23,fmt(panel.lengthMm));
      // Thickness is dimensioned at the drawing's far right, clear of the end cut.
      dim({x:ox+drawn,y:oy},{x:ox+drawn,y:oy+t*scale},-19,'t '+fmt(t),true);
      out.push('</g>');
      const angles=end=>[...new Set(end.runs.map(run=>fmt(run.cutDeg)+'°'))].join(' / ');
      text(32,160,'Algus','ds-small');text(width-32,160,'Lõpp','ds-small','end');
      text(32,180,angles(panel.startCut),'ds-label');text(width-32,180,angles(panel.endCut),'ds-label','end');
      text(width/2,211,windows.length>1?'Keskmine osa katkestatud':'Vaade ülalt','ds-small','middle');
      text(width/2,231,'Katkendjoon · varjatud lõikeserv','ds-small','middle');
    }else{
      const section=panel.views.section,b=section.bounds,t=panel.thicknessMm,s=Math.min(3,128/b.height,(width-156)/Math.max(t,b.width));
      const ox=width/2-b.width*s/2,oy=64,p=q=>({x:ox+(q.x-b.minX)*s,y:oy+(q.y-b.minY)*s});
      text(width/2,45,fmt(section.atMm)+' mm algusest · vaade lõpu poolt','ds-small','middle');
      out.push(`<g data-section-at="${section.atMm}" data-section-width="${b.width}" data-section-scale="${s}">`);
      polygon(section.points.map(p),'#dbe8e2',' stroke="#465355" stroke-width="1.5" data-section-outline="true"');
      const diagonals=section.points.map((a,i)=>({a,b:section.points[(i+1)%section.points.length]})).filter(e=>Math.abs(e.b.x-e.a.x)>1e-7&&Math.abs(Math.abs(e.b.x-e.a.x)-Math.abs(e.b.y-e.a.y))<1e-6);
      const bevel=diagonals.find(e=>e.a.y<=t+1e-6&&e.b.y<=t+1e-6);
      if(bevel){
        line(p(bevel.a),p(bevel.b),'ds-miter');
        const mid=p({x:(bevel.a.x+bevel.b.x)/2,y:(bevel.a.y+bevel.b.y)/2}),end={x:ox+b.width*s+36,y:oy+8};
        line(mid,end,'ds-dim');text(end.x+5,end.y+4,'45°','ds-label');
      }
      const bottom={x:ox+b.width*s,y:oy+b.height*s};
      line({x:ox+b.width*s/2,y:bottom.y},{x:bottom.x+24,y:bottom.y+9},'ds-dim');
      text(bottom.x+30,bottom.y+13,'90°','ds-label');
      dim({x:ox,y:oy},{x:ox,y:bottom.y},24,fmt(b.height),true);
      dim({x:ox,y:bottom.y},{x:bottom.x,y:bottom.y},-21,fmt(b.width));
      out.push('</g>');
      if(Math.abs(b.width-t)>1e-6)text(width/2,244,'Lõike laius '+fmt(b.width)+' · plaadi t '+fmt(t),'ds-small','middle');
    }
    out.push('</g>');
    const body=out.join('');
    return {body,width,height,svg:`<svg xmlns="http://www.w3.org/2000/svg" class="drawing-sheet-export" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(panel.label+': '+title)}"><defs>${style}</defs>${body}</svg>`};
  }
  function render(state, options = {}) {
    const parts = [], figures = {panels:Object.create(null)}, add = value => parts.push(value);
    const text = (x,y,value,cls='ds-body',anchor='start',extra='') => add(`<text x="${coord(x)}" y="${coord(y)}" class="${cls}" text-anchor="${anchor}"${extra}>${esc(value)}</text>`);
    const line = (a,b,cls='ds-rule') => add(`<line x1="${coord(a.x)}" y1="${coord(a.y)}" x2="${coord(b.x)}" y2="${coord(b.y)}" class="${cls}"/>`);
    const rect = (x,y,width,height,fill='#fff',radius=0,stroke='none') => add(`<rect x="${coord(x)}" y="${coord(y)}" width="${coord(width)}" height="${coord(height)}" rx="${radius}" fill="${fill}" stroke="${stroke}"/>`);
    const label = (x,y,value,cls='ds-label') => {
      const width=String(value).length*7.4+12;
      rect(x-width/2,y-12,width,23,'#fff',4);
      text(x,y+3,value,cls,'middle');
    };
    function dimension(a,b,normal,offset,value,vertical=false) {
      const p={x:a.x+normal.x*offset,y:a.y+normal.y*offset},q={x:b.x+normal.x*offset,y:b.y+normal.y*offset};
      for(const v of [a,b])line({x:v.x+normal.x*4,y:v.y+normal.y*4},{x:v.x+normal.x*(offset+5),y:v.y+normal.y*(offset+5)},'ds-dim');
      line(p,q,'ds-dim');
      for(const v of [p,q])line({x:v.x-3,y:v.y+3},{x:v.x+3,y:v.y-3},'ds-dim');
      if(value!=null){
        const x=(p.x+q.x)/2+normal.x*12,y=(p.y+q.y)/2+normal.y*12;
        if(vertical)text(x,y,value,'ds-label ds-number','middle',` transform="rotate(-90 ${coord(x)} ${coord(y)})"`);
        else label(x,y,value,'ds-label ds-number');
      }
    }
    let y=44;
    function heading(value){text(MARGIN,y,value,'ds-heading');y+=19;}
    const spec = D && G ? D.build(state) : {valid:false,errors:[{code:'MISSING_GEOMETRY',message:'Joonise geomeetria moodul puudub.'}],warnings:[]};
    const holes = state?.holes ?? (state?.hole?.enabled ? [{...state.hole,type:'rect'}] : []);
    const holeCheck = spec.valid ? G.validateHoles(state.points,holes) : {valid:false,errors:[]};
    const errors = [...spec.errors,...holeCheck.errors];
    if(spec.valid&&holeCheck.valid&&holes.length&&spec.undersidePoints?.length&&
      !G.validateHoles(spec.undersidePoints,holes).valid){
      errors.push({code:'HOLE_INTERSECTS_MITER',message:'Ava ulatub kaldliite sisse. Nihuta ava servast kaugemale.'});
    }
    const name=String(options.name || 'Tasapind'),material=String(options.materialName || spec.materialId || '');
    text(MARGIN,y,'TÖÖKOJA JOONIS','ds-overline');y+=35;
    for(const title of wrap(name,55)){text(MARGIN,y,title,'ds-title');y+=31;}
    for(const item of wrap([material,spec.thicknessMm!=null?'t = '+fmt(spec.thicknessMm)+' mm':''].filter(Boolean).join(' · '),112)){text(MARGIN,y,item,'ds-body');y+=21;}
    if(options.sourceLabel)for(const item of wrap(options.sourceLabel,122)){text(MARGIN,y,item,'ds-small');y+=17;}
    text(MARGIN,y+5,'Mõõdud mm · vaated eri mõõtkavas','ds-small');y+=32;
    line({x:MARGIN,y},{x:WIDTH-MARGIN,y});y+=32;
    if(!spec.valid || !holeCheck.valid || errors.length){
      text(MARGIN,y,'Joonise andmed vajavad parandamist','ds-heading');y+=29;
      for(const error of errors)for(const item of wrap(error.message,112)){text(MARGIN,y,item);y+=22;}
      y+=32;
      return finish(false);
    }
    const bounds=G.bounds(state.points);
    const orderedPanels=spec.panels.slice().sort((a,b)=>a.edgeIndex-b.edgeIndex||a.offsetMm-b.offsetMm);
    heading('Pealtvaade');
    const boxY=y,boxHeight=500;
    rect(MARGIN,boxY,CONTENT,boxHeight,'#fbfcfb',12,'#e1e6e3');
    const scale=Math.min(650/bounds.width,270/bounds.height);
    const ox=520-bounds.width*scale/2,oy=boxY+240-bounds.height*scale/2;
    const project=p=>({x:ox+(p.x-bounds.minX)*scale,y:oy+(p.y-bounds.minY)*scale});
    const outline=state.points.map(project);
    add(`<polygon points="${pointList(outline)}" class="ds-outline"/>`);
    const placed=[];
    function edgeLabel(edge) {
      const a=project(edge.start),b=project(edge.end),mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const value=edge.label+(spec.edges.length<=12?' · '+fmt(edge.lengthMm):''),w=value.length*7.4+12;
      let candidate;
      search:for(const distance of [36,56,76,96])for(const shift of [0,30,-30,60,-60]){
        const x=mid.x+edge.outward.x*distance+edge.tangent.x*shift,y=mid.y+edge.outward.y*distance+edge.tangent.y*shift;
        const box={x:x-w/2,y:y-12,w,h:23};
        candidate={x,y,box,distance,shift};
        if(box.x<60||box.x+w>940||box.y<boxY+24||box.y+20>boxY+425)continue;
        if(!placed.some(p=>box.x<p.x+p.w+6&&box.x+w+6>p.x&&box.y<p.y+p.h+5&&box.y+box.h+5>p.y))break search;
      }
      placed.push(candidate.box);
      if(candidate.distance>36||candidate.shift)line(mid,{x:candidate.x,y:candidate.y},'ds-dim');
      dimension(a,b,edge.outward,17,null);
      label(candidate.x,candidate.y,value);
    }
    for(const edge of spec.edges){
      add(`<g data-edge-id="${edge.id}">`);
      for(const run of edge.topCutRuns){
        const a=project({x:edge.start.x+edge.tangent.x*run.fromMm,y:edge.start.y+edge.tangent.y*run.fromMm});
        const b=project({x:edge.start.x+edge.tangent.x*run.toMm,y:edge.start.y+edge.tangent.y*run.toMm});
        line(a,b,run.kind==='miter'?'ds-miter':'ds-free');
      }
      edgeLabel(edge);add('</g>');
    }
    holes.forEach((hole,i)=>{
      const circle=hole.type==='circle',center=project(circle?hole:{x:hole.x+hole.width/2,y:hole.y+hole.height/2});
      add(`<g data-hole-id="A${i+1}">`);
      if(circle)add(`<circle cx="${coord(center.x)}" cy="${coord(center.y)}" r="${coord(hole.diameter*scale/2)}" fill="#fff" stroke="#647675" stroke-width="1.2"/>`);
      else add(`<polygon points="${pointList(G.holePoints(hole).map(project))}" fill="#fff" stroke="#647675" stroke-width="1.2"/>`);
      line({x:center.x-7,y:center.y},{x:center.x+7,y:center.y},'ds-dim');
      line({x:center.x,y:center.y-7},{x:center.x,y:center.y+7},'ds-dim');
      const tiny=(circle?hole.diameter:Math.min(hole.width,hole.height))*scale<35;
      if(tiny)line(center,{x:center.x+30,y:center.y-24},'ds-dim');
      label(center.x+(tiny?30:0),center.y+(tiny?-24:0),'A'+(i+1));add('</g>');
    });
    const topLeft={x:ox,y:oy},bottomLeft={x:ox,y:oy+bounds.height*scale},bottomRight={x:ox+bounds.width*scale,y:oy+bounds.height*scale};
    dimension(bottomLeft,bottomRight,{x:0,y:1},72,fmt(bounds.width));
    dimension(topLeft,bottomLeft,{x:-1,y:0},90,fmt(bounds.height),true);
    add(`<circle cx="${coord(ox)}" cy="${coord(oy)}" r="3" fill="#fff" stroke="#344e4c"/>`);
    text(ox+10,oy+18,'0, 0','ds-small');
    line({x:67,y:boxY+477},{x:94,y:boxY+477},'ds-miter');text(104,boxY+481,'45° liide','ds-small');
    line({x:211,y:boxY+477},{x:238,y:boxY+477},'ds-free');text(248,boxY+481,'90° vaba lõige','ds-small');
    text(934,boxY+481,'X →  Y ↓','ds-small','end');
    y=boxY+boxHeight+36;
    heading('Kontuur ja lõiked');
    rect(MARGIN,y,CONTENT,30,'#f0f3f1',4);
    const edgeColumns=[60,137,264,438];
    ['Serv','Pikkus','Vahemik algusest','Pealmise detaili lõige / viimistlus'].forEach((value,i)=>text(edgeColumns[i],y+19,value,'ds-small'));
    y+=30;
    for(const edge of spec.edges)edge.topCutRuns.forEach((run,i)=>{
      add(`<g data-cut-edge="${edge.id}" data-from="${run.fromMm}" data-to="${run.toMm}" data-cut-angle="${run.cutDeg}">`);
      if(edge.index%2===1)rect(MARGIN,y,CONTENT,32,'#fafbf9');
      if(i===0){text(edgeColumns[0],y+21,edge.label,'ds-label');text(edgeColumns[1],y+21,fmt(edge.lengthMm),'ds-body ds-number');}
      text(edgeColumns[2],y+21,fmt(run.fromMm)+'–'+fmt(run.toMm),'ds-body ds-number');
      text(edgeColumns[3],y+21,fmt(run.cutDeg)+'° · '+(run.kind==='miter'?'liide servaga '+run.panelLabel:run.finishLabel),'ds-body');
      line({x:MARGIN,y:y+32},{x:WIDTH-MARGIN,y:y+32});add('</g>');y+=32;
    });
    y+=17;
    text(MARGIN,y,'Lõikenurk on lõikepinna ja nähtava pinna vaheline nurk: 90° täisnurkne, 45° kaldlõige.','ds-small');y+=17;
    text(MARGIN,y,'Algus → lõpp järgib kontuuri järjekorda. Tagakülje nihe on mõõdetud samas suunas.','ds-small');y+=36;
    if(holes.length){
      heading('Avad');rect(MARGIN,y,CONTENT,30,'#f0f3f1',4);
      const columns=[60,260,438,546,663];
      ['Ava','Mõõt','X','Y','Asukoha alus'].forEach((value,i)=>text(columns[i],y+19,value,'ds-small'));y+=30;
      holes.forEach((hole,i)=>{
        const circle=hole.type==='circle',x=hole.x-bounds.minX,hy=hole.y-bounds.minY;
        add(`<g data-hole-row="A${i+1}" data-position-x="${x}" data-position-y="${hy}">`);
        if(i%2)rect(MARGIN,y,CONTENT,38,'#fafbf9');
        text(columns[0],y+24,'A'+(i+1)+' · '+(circle?'Ümar':'Ristkülik'),'ds-label');
        text(columns[1],y+24,circle?'Ø '+fmt(hole.diameter):fmt(hole.width)+' × '+fmt(hole.height),'ds-body ds-number');
        text(columns[2],y+24,fmt(x),'ds-body ds-number');text(columns[3],y+24,fmt(hy),'ds-body ds-number');
        text(columns[4],y+24,circle?'Keskpunkt':'Vasak ülanurk');
        line({x:MARGIN,y:y+38},{x:WIDTH-MARGIN,y:y+38});add('</g>');y+=38;
      });
      y+=18;text(MARGIN,y,'X ja Y lähtuvad kontuuri vasakust ülanurgast (0, 0).','ds-small');y+=36;
    }
    if(spec.panels.length){
      heading('Servade detailid');
      for(const panel of orderedPanels){
        const runs=panel.startCut.runs.length+panel.endCut.runs.length;
        const upperHeight=Math.max(277,148+runs*42),height=upperHeight+290,cardY=y;
        add(`<g data-panel-id="${esc(panel.id)}" data-panel-label="${panel.label}" data-stock-length="${panel.stockLengthMm}">`);
        rect(MARGIN,cardY,CONTENT,height,'#fff',10,'#dbe1de');
        text(62,cardY+29,panel.label,'ds-heading');text(108,cardY+28,'Serv','ds-small');
        text(938,cardY+28,'L '+fmt(panel.lengthMm)+' × H '+fmt(panel.dropMm)+' × t '+fmt(panel.thicknessMm),'ds-label ds-number','end');
        line({x:62,y:cardY+43},{x:938,y:cardY+43});
        add(`<g transform="translate(62 ${cardY+48})">${panelFigure(panel,'elevation',380).body}</g>`);
        let detailY=cardY+67;
        text(462,detailY,'Asukoht '+spec.edges[panel.edgeIndex].label+': '+fmt(panel.offsetMm)+'–'+fmt(panel.endOffsetMm)+' mm');detailY+=20;
        text(462,detailY,'Ülemine lõige '+fmt(panel.topCutDeg)+'° · alumine '+fmt(panel.bottomCutDeg)+'°');detailY+=25;
        for(const [end,endLabel] of [[panel.startCut,'Algus'],[panel.endCut,'Lõpp']]){
          end.runs.forEach((run,i)=>{
            add(`<g data-end="${end.end}" data-cut-angle="${run.cutDeg}" data-from-depth="${run.fromDepthMm}" data-to-depth="${run.toDepthMm}">`);
            text(462,detailY,(i===0?endLabel+': ':'')+fmt(run.cutDeg)+'° · sügavus '+fmt(run.fromDepthMm)+'–'+fmt(run.toDepthMm),'ds-label');
            let description=run.kind==='miter'?'Liide '+run.mateLabel+(run.jointKind==='seam'?' · jätk': ' · sisenurk '+fmt(run.interiorDeg)+'°'):run.kind==='trim'?'Vaba ots · kontuuri järgi':'Vaba ots';
            description+=' · tagakülg '+signed(run.backOffsetMm);
            text(462,detailY+17,description,'ds-small');add('</g>');detailY+=42;
          });
        }
        line({x:62,y:cardY+upperHeight},{x:938,y:cardY+upperHeight});
        add(`<g transform="translate(62 ${cardY+upperHeight+7})">${panelFigure(panel,'plan',420).body}</g>`);
        add(`<g transform="translate(506 ${cardY+upperHeight+7})">${panelFigure(panel,'section',420).body}</g>`);
        figures.panels[panel.id]={};
        for(const view of ['elevation','plan','section'])figures.panels[panel.id][view]=panelFigure(panel,view,300).svg;
        line({x:62,y:cardY+height-35},{x:938,y:cardY+height-35});
        text(62,cardY+height-13,'Toorik '+fmt(panel.stockLengthMm)+' × '+fmt(panel.stockDropMm)+' mm','ds-label ds-number');
        text(938,cardY+height-13,'Lisapikkus: alguses '+fmt(panel.extensionStartMm)+' · lõpus '+fmt(panel.extensionEndMm)+' mm','ds-small','end');
        add('</g>');y+=height+14;
      }
      y+=22;heading('Pealmise detaili ja serva liide');
      const panel=orderedPanels[0],t=panel.thicknessMm,drop=panel.dropMm,sectionY=y,sectionHeight=230;
      rect(MARGIN,y,CONTENT,sectionHeight,'#fbfcfb',10,'#e1e6e3');
      const s=Math.min(3,140/drop,180/(t*4)),x=132,sy=y+40;
      const proj=(px,py)=>({x:x+px*s,y:sy+py*s});
      const sectionStart=parts.length;
      add(`<g data-view="joint-section" data-thickness="${t}" data-drop="${drop}">`);
      add(`<polygon points="${pointList([[0,0],[t*4,0],[t*4,t],[t,t]].map(p=>proj(...p)))}" fill="#e5eeea" stroke="#465355" stroke-width="1.3"/>`);
      add(`<polygon points="${pointList([[0,0],[t,t],[t,drop],[0,drop]].map(p=>proj(...p)))}" fill="#d5e4de" stroke="#465355" stroke-width="1.3"/>`);
      line(proj(0,0),proj(t,t),'ds-miter');
      dimension(proj(0,0),proj(0,drop),{x:-1,y:0},24,fmt(drop),true);
      dimension(proj(t*4,0),proj(t*4,t),{x:1,y:0},21,fmt(t),true);
      dimension(proj(0,drop),proj(t,drop),{x:0,y:1},20,fmt(t));
      const middle=proj(t/2,t/2),leader={x:x-39,y:sy-14};line(middle,leader,'ds-dim');label(leader.x,leader.y-6,'45°');
      // The far end is a cropped top, not another represented outside edge.
      add(`<path d="M ${coord(x+t*4*s-3)} ${coord(sy-4)} l 6 8 -6 8 6 8 -6 8" stroke="#fbfcfb" stroke-width="4" fill="none"/>`);
      add('</g>');
      figures.section=`<svg xmlns="http://www.w3.org/2000/svg" class="drawing-sheet-export" width="310" height="220" viewBox="70 ${coord(sectionY+4)} 310 220" role="img" aria-label="${esc(panel.label)}: pealmise detaili ja serva ristlõige"><defs>${style}</defs>${parts.slice(sectionStart).join('')}</svg>`;
      text(462,sectionY+50,panel.label+' · ristlõige','ds-heading');
      text(462,sectionY+81,'Pealmine detail 45° · serv 45°');
      text(462,sectionY+105,'Plaadi paksus '+fmt(t)+' mm');
      text(462,sectionY+129,'Serva sügavus '+fmt(drop)+' mm');
      text(462,sectionY+153,'Serva alumine lõige 90°');
      text(462,sectionY+188,'Ühendusjoon tähistab liimvuuki.','ds-small');
      y+=sectionHeight+30;
    }
    const messages=[...new Set(spec.warnings.filter(w=>w.code!=='STOCK_EXTENSION').map(w=>w.message))];
    if(messages.length){
      text(MARGIN,y,'Liidete märkused','ds-label');y+=21;
      for(const message of messages)for(const row of wrap(message,125)){text(MARGIN,y,row,'ds-small');y+=17;}
      y+=18;
    }
    line({x:MARGIN,y},{x:WIDTH-MARGIN,y});y+=23;
    text(MARGIN,y,'Lõikenurgad kirjeldavad geomeetriat, mitte masina seadistust.','ds-small');y+=24;
    return finish(true);
    function finish(valid) {
      const height=Math.ceil(y+24);
      return {svg:`<svg xmlns="http://www.w3.org/2000/svg" class="drawing-sheet-export" width="${WIDTH}" height="${height}" viewBox="0 0 ${WIDTH} ${height}" role="img" aria-labelledby="drawing-sheet-title drawing-sheet-desc"><title id="drawing-sheet-title">${esc(name)} — mõõtjoonis</title><desc id="drawing-sheet-desc">Pealtvaade, kontuuri mõõdud, avad ja servade lõikeandmed.</desc><defs>${style}</defs><rect width="${WIDTH}" height="${height}" fill="#fff"/>${parts.join('')}</svg>`,width:WIDTH,height,valid,errors,figures};
    }
  }
  function compactPlan(state,spec,holes) {
    const b=G.bounds(state.points),scale=Math.min(260/b.width,160/b.height),ox=220-b.width*scale/2,oy=145-b.height*scale/2;
    const p=q=>({x:ox+(q.x-b.minX)*scale,y:oy+(q.y-b.minY)*scale}),out=[];
    const line=(a,b,color='#a3afac',width=1)=>out.push(`<line x1="${coord(a.x)}" y1="${coord(a.y)}" x2="${coord(b.x)}" y2="${coord(b.y)}" stroke="${color}" stroke-width="${width}"/>`);
    const text=(x,y,value,size=12,extra='')=>out.push(`<text x="${coord(x)}" y="${coord(y)}" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="${size}" fill="#253034"${extra}>${esc(value)}</text>`);
    const tag=(x,y,value)=>{out.push(`<rect x="${coord(x-15)}" y="${coord(y-12)}" width="30" height="23" rx="5" fill="#fff"/>`);text(x,y+4,value,13,' font-weight="600"');};
    out.push(`<polygon points="${pointList(state.points.map(p))}" fill="#edf1ef" stroke="#465355" stroke-width="1.5"/>`);
    for(const edge of spec.edges){
      for(const run of edge.topCutRuns){
        const from=p({x:edge.start.x+edge.tangent.x*run.fromMm,y:edge.start.y+edge.tangent.y*run.fromMm});
        const to=p({x:edge.start.x+edge.tangent.x*run.toMm,y:edge.start.y+edge.tangent.y*run.toMm});
        line(from,to,run.kind==='miter'?'#2c7972':'#465355',run.kind==='miter'?2.5:1.5);
      }
      const a=p(edge.start),z=p(edge.end);tag((a.x+z.x)/2+edge.outward.x*22,(a.y+z.y)/2+edge.outward.y*22,edge.label);
    }
    holes.forEach((hole,i)=>{
      const circle=hole.type==='circle',center=p(circle?hole:{x:hole.x+hole.width/2,y:hole.y+hole.height/2});
      if(circle)out.push(`<circle cx="${coord(center.x)}" cy="${coord(center.y)}" r="${coord(hole.diameter*scale/2)}" fill="#fff" stroke="#647675"/>`);
      else out.push(`<polygon points="${pointList(G.holePoints(hole).map(p))}" fill="#fff" stroke="#647675"/>`);
      const small=(circle?hole.diameter:Math.min(hole.width,hole.height))*scale<30;
      if(small)line(center,{x:center.x+22,y:center.y-22});
      tag(center.x+(small?22:0),center.y+(small?-22:0),'A'+(i+1));
    });
    const bottom=oy+b.height*scale,right=ox+b.width*scale;
    line({x:ox,y:bottom+5},{x:ox,y:bottom+52});line({x:right,y:bottom+5},{x:right,y:bottom+52});
    line({x:ox,y:bottom+46},{x:right,y:bottom+46});text((ox+right)/2,bottom+63,fmt(b.width));
    line({x:ox-5,y:oy},{x:ox-52,y:oy});line({x:ox-5,y:bottom},{x:ox-52,y:bottom});
    line({x:ox-46,y:oy},{x:ox-46,y:bottom});text(ox-58,(oy+bottom)/2,fmt(b.height),12,` transform="rotate(-90 ${coord(ox-58)} ${coord((oy+bottom)/2)})"`);
    text(348,309,'mm',11);
    return `<svg xmlns="http://www.w3.org/2000/svg" class="ds-mobile-plan" width="400" height="320" viewBox="0 0 400 320" role="img" aria-label="Pealtvaade: kontuuri servad, avad ja üldmõõdud">${out.join('')}</svg>`;
  }
  function screen(state,options={}) {
    const exported=render(state,options),spec=D&&G?D.build(state):null;
    const name=String(options.name||'Tasapind'),material=String(options.materialName||spec?.materialId||'');
    const out=[`<div class="ds-mobile"><header class="ds-mobile-header"><h2>${esc(name)}</h2><p>${esc(material)}${spec?.thicknessMm!=null?' · t = '+esc(fmt(spec.thicknessMm))+' mm':''}</p>${options.sourceLabel?'<p class="ds-mobile-note">'+esc(options.sourceLabel)+'</p>':''}</header>`];
    const properties=rows=>'<dl class="ds-mobile-properties">'+rows.map(([key,value])=>'<dt>'+esc(key)+'</dt><dd>'+esc(value)+'</dd>').join('')+'</dl>';
    if(!exported.valid){
      out.push('<section class="ds-mobile-error"><h3>Joonise andmed vajavad parandamist</h3>'+exported.errors.map(e=>'<p>'+esc(e.message)+'</p>').join('')+'</section></div>');
      return {html:out.join(''),valid:false,errors:exported.errors};
    }
    const holes=state.holes??(state.hole?.enabled?[{...state.hole,type:'rect'}]:[]),b=G.bounds(state.points);
    const orderedPanels=spec.panels.slice().sort((a,b)=>a.edgeIndex-b.edgeIndex||a.offsetMm-b.offsetMm);
    out.push('<section class="ds-mobile-section"><h3>Pealtvaade</h3><figure class="ds-mobile-figure">'+compactPlan(state,spec,holes)+'</figure><p class="ds-mobile-note">S · kontuuri serv. A · ava. Mõõdud mm.</p></section>');
    out.push('<section class="ds-mobile-section"><h3>Kontuur ja lõiked</h3><div class="ds-mobile-cards">');
    for(const edge of spec.edges){
      out.push(`<article class="ds-mobile-card" data-mobile-edge="${edge.id}"><header class="ds-mobile-card-head"><h4>${edge.label}</h4><p>${esc(fmt(edge.lengthMm))} mm</p></header><ul class="ds-mobile-cuts">`);
      for(const run of edge.topCutRuns)out.push('<li><strong>'+esc(fmt(run.fromMm)+'–'+fmt(run.toMm)+' mm')+'</strong><span>'+esc(fmt(run.cutDeg)+'° · '+(run.kind==='miter'?'liide servaga '+run.panelLabel:run.finishLabel))+'</span></li>');
      out.push('</ul></article>');
    }
    out.push('</div><p class="ds-mobile-note">Lõikenurk on lõikepinna ja nähtava pinna vaheline nurk: 90° täisnurkne, 45° kaldlõige.</p></section>');
    if(holes.length){
      out.push('<section class="ds-mobile-section"><h3>Avad</h3><div class="ds-mobile-cards">');
      holes.forEach((hole,i)=>{
        const circle=hole.type==='circle';
        out.push(`<article class="ds-mobile-card" data-mobile-hole="A${i+1}"><header class="ds-mobile-card-head"><h4>A${i+1}</h4><p>${circle?'Ümar':'Ristkülik'}</p></header>`+properties([
          ['Mõõt',circle?'Ø '+fmt(hole.diameter)+' mm':fmt(hole.width)+' × '+fmt(hole.height)+' mm'],
          ['X',fmt(hole.x-b.minX)+' mm'],['Y',fmt(hole.y-b.minY)+' mm'],['Asukoha alus',circle?'Keskpunkt':'Vasak ülanurk']
        ])+'</article>');
      });
      out.push('</div><p class="ds-mobile-note">X ja Y lähtuvad kontuuri vasakust ülanurgast.</p></section>');
    }
    if(spec.panels.length){
      out.push('<section class="ds-mobile-section"><h3>Servade detailid</h3><div class="ds-mobile-cards">');
      for(const panel of orderedPanels){
        out.push(`<article class="ds-mobile-card" data-mobile-panel="${esc(panel.id)}"><header class="ds-mobile-card-head"><h4>${panel.label}</h4><p>Serv</p></header>`);
        for(const view of ['elevation','plan','section'])out.push(`<figure class="ds-mobile-figure" data-piece-view="${view}">${exported.figures.panels[panel.id][view]}</figure>`);
        out.push(properties([
          ['Kontuuri serv',spec.edges[panel.edgeIndex].label],['Algus',fmt(panel.offsetMm)+' mm'],['Pikkus',fmt(panel.lengthMm)+' mm'],
          ['Sügavus',fmt(panel.dropMm)+' mm'],['Paksus',fmt(panel.thicknessMm)+' mm'],['Ülemine lõige',fmt(panel.topCutDeg)+'°'],['Alumine lõige',fmt(panel.bottomCutDeg)+'°']
        ]));
        for(const [end,label] of [[panel.startCut,'Alguse lõige'],[panel.endCut,'Lõpu lõige']]){
          out.push('<h5>'+label+'</h5><ul class="ds-mobile-cuts">');
          for(const run of end.runs){
            const connection=run.kind==='miter'?'Liide '+run.mateLabel+(run.jointKind==='seam'?' · jätk':' · sisenurk '+fmt(run.interiorDeg)+'°'):run.kind==='trim'?'Vaba ots · kontuuri järgi':'Vaba ots';
            out.push(`<li data-mobile-end="${end.end}" data-cut-angle="${run.cutDeg}"><strong>`+esc(fmt(run.cutDeg)+'° · sügavus '+fmt(run.fromDepthMm)+'–'+fmt(run.toDepthMm)+' mm')+'</strong><span>'+esc(connection)+'</span><span>'+esc('Tagakülje nihe '+signed(run.backOffsetMm)+' mm')+'</span></li>');
          }
          out.push('</ul>');
        }
        out.push(properties([['Toorik',fmt(panel.stockLengthMm)+' × '+fmt(panel.stockDropMm)+' mm'],['Lisapikkus alguses',fmt(panel.extensionStartMm)+' mm'],['Lisapikkus lõpus',fmt(panel.extensionEndMm)+' mm']])+'</article>');
      }
      out.push('</div><p class="ds-mobile-note">Algus → lõpp järgib kontuuri järjekorda. Tagakülje nihe on mõõdetud samas suunas.</p></section>');
      const panel=orderedPanels[0];
      out.push('<section class="ds-mobile-section"><h3>Pealmise detaili ja serva liide</h3><figure class="ds-mobile-figure">'+exported.figures.section+'</figure>'+properties([
        ['Ristlõige',panel.label],['Pealmine detail','45°'],['Serv','45°'],['Plaadi paksus',fmt(panel.thicknessMm)+' mm'],['Serva sügavus',fmt(panel.dropMm)+' mm'],['Alumine lõige','90°']
      ])+'</section>');
    }
    const warnings=[...new Set(spec.warnings.filter(w=>w.code!=='STOCK_EXTENSION').map(w=>w.message))];
    if(warnings.length)out.push('<section class="ds-mobile-section"><h3>Liidete märkused</h3>'+warnings.map(w=>'<p class="ds-mobile-note">'+esc(w)+'</p>').join('')+'</section>');
    out.push('<p class="ds-mobile-note">Lõikenurgad kirjeldavad geomeetriat, mitte masina seadistust.</p></div>');
    return {html:out.join(''),valid:true,errors:[]};
  }
  return Object.freeze({render,screen});
});
