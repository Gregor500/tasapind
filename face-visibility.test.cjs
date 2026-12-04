const test=require('node:test');
const assert=require('node:assert/strict');
const V=require('./face-visibility.js');
const G=require('./geometry.js');
const M=require('./miter-mesh.js');
const rect=(x,y,w,h)=>[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
const face=(rings,z,id)=>({...V.prepare(rings[0],rings[0].map(z),rings.slice(1)),id});
test('depth is evaluated at a point, not at a face centroid',()=>{
  const front=face([rect(0,0,10,10)],p=>100-p.x,'front');
  const long=face([rect(5,2,100,6)],p=>p.x,'long');
  // Long face has a smaller centroid depth but can hide a face locally.
  assert.equal(V.frontAt([front,long],{x:7,y:5}).id,'front');
  assert.equal(V.frontAt([front,long],{x:100,y:5}).id,'long');
  assert.ok(V.contains(V.nearerRings(long,front),{x:7,y:5}));
});
test('overlapping planes change front/back at their crossing',()=>{
  const a=face([rect(0,0,20,20)],p=>p.x,'a');
  const b=face([rect(0,0,20,20)],()=>10,'b');
  const rings=V.nearerRings(a,b);
  assert.ok(V.contains(rings,{x:2,y:10}));
  assert.ok(!V.contains(rings,{x:18,y:10}));
  assert.equal(V.frontAt([a,b],{x:18,y:10}).id,'a');
  assert.equal(V.frontAt([a,b],{x:2,y:10}).id,'b');
});
test('openings do not hide the solid behind them',()=>{
  const a=face([rect(0,0,100,100),rect(35,35,30,30)],()=>20,'top');
  const b=face([rect(10,10,80,80)],()=>0,'side');
  assert.equal(V.frontAt([a,b],{x:50,y:50}).id,'side');
  assert.equal(V.frontAt([a,b],{x:20,y:20}).id,'top');
  const r=V.nearerRings(b,a);
  assert.equal(V.contains(r,{x:50,y:50}),false);
  assert.equal(V.contains(r,{x:20,y:20}),true);
});
test('partially clipped holes and disconnected regions remain open',()=>{
  const outer=[{x:0,y:0},{x:20,y:0},{x:20,y:20},{x:15,y:20},{x:15,y:5},{x:5,y:5},{x:5,y:20},{x:0,y:20}];
  const a=face([outer,rect(1,12,3,5)],p=>p.y,'notched');
  const b=face([rect(0,0,20,20)],()=>10,'behind');
  const rings=V.nearerRings(b,a);
  assert.ok(V.contains(rings,{x:.5,y:15}));
  assert.ok(V.contains(rings,{x:18,y:15}));
  assert.ok(!V.contains(rings,{x:2,y:15}));
  assert.ok(!V.contains(rings,{x:10,y:15}));
  assert.ok(!V.contains(rings,{x:2,y:8}));
});
test('coplanar edges, disjoint faces, and edge-on faces do not create masks',()=>{
  const a=face([rect(0,0,10,10)],()=>5,'a');
  const b=face([rect(0,0,10,10)],()=>5,'b');
  const c=face([rect(100,100,10,10)],()=>20,'c');
  assert.deepEqual(V.nearerRings(a,b),[]);
  assert.deepEqual(V.nearerRings(a,c),[]);
  assert.equal(V.prepare([{x:0,y:0},{x:1,y:1},{x:2,y:2}],[0,1,2]),null);
});
test('real miter meshes and an opening agree with nearest-depth rendering around the orbit',()=>{
  for(const outer of [G.rectanglePoints(1800,800),G.lShapePoints(2200,1400,600,600)]){
    const panels=outer.map((_,edgeIndex)=>({id:'s'+edgeIndex,edgeIndex,offset:0,length:G.edgeLength(outer,edgeIndex),drop:60+edgeIndex*17}));
    const mesh=M.build(outer,panels,20);
    assert.ok(mesh.valid);
    const hole=rect(150,150,200,130);
    for(let angle=0;angle<360;angle+=15)for(const elevation of [12,32,55,75]){
      const a=angle*Math.PI/180,e=elevation*Math.PI/180;
      const viewer={x:Math.sin(a)*Math.cos(e),y:-Math.cos(a)*Math.cos(e),z:Math.sin(e)};
      const project=p=>({x:(Math.cos(a)*p.x+Math.sin(a)*p.y)*.35,y:(Math.sin(a)*Math.sin(e)*p.x-Math.cos(a)*Math.sin(e)*p.y-Math.cos(e)*p.z)*.35});
      const depth=p=>p.x*viewer.x+p.y*viewer.y+p.z*viewer.z;
      const faces=mesh.faces.filter(f=>!f.contact&&depth(f.normal)>1e-5).map((f,i)=>{
        const h=f.kind==='top'?[hole.map(p=>project({...p,z:0}))]:[];
        const v=V.prepare(f.vertices.map(project),f.vertices.map(depth),h);
        return v&&{...v,id:i,kind:f.kind};
      }).filter(Boolean).sort((a,b)=>Number(a.kind==='top')-Number(b.kind==='top')||a.depth-b.depth);
      const masks=faces.map((f,i)=>faces.slice(0,i).map(p=>V.nearerRings(f,p)).filter(r=>r.length));
      // Sampling avoids mathematically coincident edge points. The painter
      // with exclusion masks must produce the exact same visible plane as
      // independently evaluating the closest depth at each covered point.
      const bounds=G.bounds(faces.flatMap(f=>f.screen));
      for(let x=bounds.minX+3.173;x<bounds.maxX;x+=29.17)for(let y=bounds.minY+2.519;y<bounds.maxY;y+=23.71){
        const p={x,y};let drawn=null;
        for(let i=0;i<faces.length;i++)if(V.contains(faces[i].rings,p)&&!masks[i].some(r=>V.contains(r,p)))drawn=faces[i];
        const expected=V.frontAt(faces,p);
        assert.equal(drawn?.id,expected?.id,'wrong visible face: '+angle+'/'+elevation+' '+x+','+y);
      }
    }
  }
});
