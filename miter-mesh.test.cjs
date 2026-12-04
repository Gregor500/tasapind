const test=require('node:test');
const assert=require('node:assert/strict');
const G=require('./geometry.js');
const M=require('./miter-mesh.js');
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol,`${a} != ${b}`);
const dot=(a,b)=>a.x*b.x+a.y*b.y+a.z*b.z;
const sub=(a,b)=>({x:a.x-b.x,y:a.y-b.y,z:a.z-b.z});
const cross=(a,b)=>({x:a.y*b.z-a.z*b.y,y:a.z*b.x-a.x*b.z,z:a.x*b.y-a.y*b.x});
const panel=(id,edgeIndex,length,drop=80,offset=0)=>({id,edgeIndex,length,drop,offset});
const rectangle=G.rectanglePoints(1000,600);
function vectorArea(face){const a=face.vertices[0],sum={x:0,y:0,z:0};for(let i=1;i<face.vertices.length-1;i++){const c=cross(sub(face.vertices[i],a),sub(face.vertices[i+1],a));sum.x+=c.x/2;sum.y+=c.y/2;sum.z+=c.z/2;}return sum;}
function area(face){const a=vectorArea(face);return Math.hypot(a.x,a.y,a.z);}
function volume(faces){let v=0;for(const f of faces)for(let i=1;i<f.vertices.length-1;i++)v+=dot(f.vertices[0],cross(f.vertices[i],f.vertices[i+1]))/6;return v;}
function watertight(faces){for(const id of new Set(faces.map(f=>f.partId))){const fs=faces.filter(f=>f.partId===id),sum={x:0,y:0,z:0};for(const f of fs){near(Math.hypot(f.normal.x,f.normal.y,f.normal.z),1);const av=vectorArea(f);assert.ok(dot(av,f.normal)>0);for(const v of f.vertices)near(dot(sub(v,f.vertices[0]),f.normal),0);sum.x+=av.x;sum.y+=av.y;sum.z+=av.z;}near(sum.x,0);near(sum.y,0);near(sum.z,0);assert.ok(volume(fs)>0,`positive volume for ${id}`);}}
function keys(face){return face.vertices.map(p=>[p.x,p.y,p.z].map(v=>Math.round(v*1e7)/1e7).join(',')).sort();}
function assertMatchingContacts(mesh,idA,idB,type){const a=mesh.faces.filter(f=>f.partId===idA&&f.jointType===type),b=mesh.faces.filter(f=>f.partId===idB&&f.jointType===type);for(const f of a){const partner=b.find(g=>JSON.stringify(keys(f))===JSON.stringify(keys(g)));assert.ok(partner,`shared contact face ${idA}/${idB}`);near(dot(f.normal,partner.normal),-1);}}
function assertNoBottomOverlap(mesh,idA,idB,x0,x1,y0,y1){const a=mesh.faces.find(f=>f.partId===idA&&f.kind==='bottom').vertices,b=mesh.faces.find(f=>f.partId===idB&&f.kind==='bottom').vertices;for(let x=x0+.37;x<x1;x+=.73)for(let y=y0+.19;y<y1;y+=.67)assert.ok(!(G.pointInPolygon({x,y},a,false)&&G.pointInPolygon({x,y},b,false)),`overlap at ${x},${y}`);}

test('an unwrapped top is a closed solid with the exact slab volume',()=>{const mesh=M.build(rectangle,[],20);assert.equal(mesh.valid,true);assert.equal(mesh.faces.length,6);near(volume(mesh.faces),1000*600*20);watertight(mesh.faces);});

test('top and one full side share the same 45 degree cut without a square overlapping fascia',()=>{const mesh=M.build(rectangle,[panel('a',0,1000)],20);assert.equal(mesh.valid,true);assertMatchingContacts(mesh,'top','a','top-side');const bevel=mesh.faces.find(f=>f.partId==='top'&&f.kind==='bevel');for(const p of bevel.vertices)near(p.y,-p.z);assert.equal(mesh.faces.filter(f=>f.partId==='top'&&f.kind==='end'&&f.vertices.every(v=>Math.abs(v.y)<1e-7)).length,0);near(volume(mesh.faces.filter(f=>f.partId==='top')),1000*600*20-1000*20*20/2);near(volume(mesh.faces.filter(f=>f.partId==='a')),1000*(20*80-20*20/2));watertight(mesh.faces);});

test('perpendicular sides have coincident bisector cuts and disjoint solid interiors',()=>{const mesh=M.build(rectangle,[panel('a',0,1000),panel('b',1,600)],20);assert.equal(mesh.valid,true);assertMatchingContacts(mesh,'a','b','side-side');for(const f of mesh.faces.filter(f=>f.jointType==='side-side'))for(const v of f.vertices)near(v.x+v.y,1000);assertNoBottomOverlap(mesh,'a','b',979,1001,-1,21);watertight(mesh.faces);});

test('all four sides meet the top along exact matching bevel polygons',()=>{const mesh=M.build(rectangle,[panel('a',0,1000),panel('b',1,600),panel('c',2,1000),panel('d',3,600)],30);assert.equal(mesh.valid,true);for(const id of ['a','b','c','d']){const top=mesh.faces.find(f=>f.partId==='top'&&f.jointId==='top-'+id),side=mesh.faces.find(f=>f.partId===id&&f.jointType==='top-side');assert.deepEqual(keys(top),keys(side));near(dot(top.normal,side.normal),-1);}watertight(mesh.faces);});

test('concave L corners extend their inner miter endpoints and do not overlap',()=>{const outer=G.lShapePoints(1000,800,400,400),mesh=M.build(outer,[panel('a',2,600),panel('b',3,400)],20);assert.equal(mesh.valid,true);assertMatchingContacts(mesh,'a','b','side-side');assert.ok(mesh.faces.some(f=>f.partId==='a'&&f.vertices.some(v=>Math.abs(v.x-380)<1e-7&&Math.abs(v.y-380)<1e-7)));assertNoBottomOverlap(mesh,'a','b',379,401,379,401);watertight(mesh.faces);});

test('an entirely wrapped concave outline remains closed and all cuts are planar',()=>{const outer=G.lShapePoints(1000,800,400,400),panels=outer.map((_,i)=>panel('p'+i,i,G.edgeLength(outer,i),120));const mesh=M.build(outer,panels,30);assert.equal(mesh.valid,true);watertight(mesh.faces);});

test('partial strips bevel only their covered span and keep exposed gaps square',()=>{const mesh=M.build(rectangle,[panel('a',0,300,80,100),panel('b',0,200,80,500)],20);assert.equal(mesh.valid,true);assert.equal(mesh.joints.length,0);const front=mesh.faces.filter(f=>f.partId==='top'&&f.kind==='end'&&f.vertices.every(v=>Math.abs(v.y)<1e-7));assert.equal(front.length,3);assert.ok(front.some(f=>Math.min(...f.vertices.map(v=>v.x))===400&&Math.max(...f.vertices.map(v=>v.x))===500));assert.equal(mesh.faces.filter(f=>f.partId==='top'&&f.transition).length,4);watertight(mesh.faces);});

test('coplanar abutting strips use complementary 45 degree scarf planes',()=>{const mesh=M.build(rectangle,[panel('a',0,400),panel('b',0,600,80,400)],20);assert.equal(mesh.valid,true);assert.equal(mesh.joints[0].kind,'seam');assertMatchingContacts(mesh,'a','b','side-side');for(const f of mesh.faces.filter(f=>f.jointType==='side-side'))for(const v of f.vertices)near(v.x-v.y,400);assertNoBottomOverlap(mesh,'a','b',399,421,-1,21);const topArea=mesh.faces.filter(f=>f.partId==='top'&&f.jointType==='top-side').reduce((s,f)=>s+area(f),0),sideArea=mesh.faces.filter(f=>f.partId!=='top'&&f.jointType==='top-side').reduce((s,f)=>s+area(f),0);near(topArea,sideArea);watertight(mesh.faces);});

test('unequal drops miter only the shared height and close the remaining end with a transition',()=>{const mesh=M.build(rectangle,[panel('a',0,1000,100),panel('b',1,600,60)],20);assert.equal(mesh.valid,true);assertMatchingContacts(mesh,'b','a','side-side');for(const f of mesh.faces.filter(f=>f.jointType==='side-side'))assert.ok(f.vertices.every(v=>v.z>=-60-1e-7));const transition=mesh.faces.filter(f=>f.partId==='a'&&f.transition);assert.equal(transition.length,1);near(area(transition[0]),20*20/2);near(transition[0].normal.z,1);assert.ok(mesh.faces.some(f=>f.partId==='a'&&f.kind==='end'&&f.vertices.every(v=>Math.abs(v.x-1000)<1e-7)&&f.vertices.some(v=>v.z===-100)));watertight(mesh.faces);});

test('the minimum valid strip drop equals thickness; shorter or narrow profiles are explicit errors',()=>{const mesh=M.build(rectangle,[panel('a',0,1000,30)],30);assert.equal(mesh.valid,true);watertight(mesh.faces);const short=M.build(rectangle,[panel('a',0,1000,10)],20);assert.equal(short.valid,false);assert.equal(short.faces.length,0);assert.equal(short.errors[0].code,'DROP_BELOW_THICKNESS');const small=G.rectanglePoints(20,20),bad=M.build(small,small.map((_,i)=>panel('p'+i,i,20)),20);assert.equal(bad.valid,false);assert.equal(bad.faces.length,0);assert.equal(M.build(rectangle,[],0).valid,false);});

test('oblique corners use their real bisector angle and remain planar closed solids',()=>{const outer=[{x:0,y:0},{x:1000,y:0},{x:800,y:600},{x:0,y:600}],panels=outer.map((_,i)=>panel('p'+i,i,G.edgeLength(outer,i),80));const mesh=M.build(outer,panels,20);assert.equal(mesh.valid,true);assert.ok(mesh.warnings.some(w=>w.code==='NON_RIGHT_ANGLE'));watertight(mesh.faces);});

test('invalid contacts fail without throwing and building never modifies source geometry',()=>{const panels=[panel('a',0,1000),panel('b',1,600)],before=JSON.stringify({rectangle,panels});M.build(rectangle,panels,20);assert.equal(JSON.stringify({rectangle,panels}),before);let invalid;assert.doesNotThrow(()=>invalid=M.build(rectangle,[panel('a',0,700),panel('b',0,600,80,400)],20));assert.equal(invalid.valid,false);assert.equal(invalid.faces.length,0);assert.equal(M.build(rectangle,[panel('top',0,1000)],20).valid,false);});


test('convex right-angle joints fit nominal blanks; concave and scarf longpoints declare extra stock',()=>{
  const convex=M.build(rectangle,[panel('a',0,1000),panel('b',1,600)],20);
  assert.equal(convex.stockBounds.a.requiredLengthMm,1000);assert.equal(convex.stockBounds.b.requiredLengthMm,600);
  assert.equal(convex.warnings.filter(w=>w.code==='STOCK_EXTENSION').length,0);
  const outer=G.lShapePoints(1000,800,400,400),concave=M.build(outer,[panel('a',2,600),panel('b',3,400)],20);
  near(concave.stockBounds.a.extensionEndMm,20);near(concave.stockBounds.a.extensionStartMm,0);near(concave.stockBounds.a.requiredLengthMm,620);
  near(concave.stockBounds.b.extensionStartMm,20);near(concave.stockBounds.b.extensionEndMm,0);near(concave.stockBounds.b.requiredLengthMm,420);
  assert.equal(concave.warnings.filter(w=>w.code==='STOCK_EXTENSION').length,2);
  const scarf=M.build(rectangle,[panel('a',0,400),panel('b',0,600,80,400)],20);
  near(scarf.stockBounds.a.requiredLengthMm,420);near(scarf.stockBounds.b.requiredLengthMm,600);
  for(const mesh of [convex,concave,scarf])for(const bound of Object.values(mesh.stockBounds)){
    const p=(mesh===concave?[panel('a',2,600),panel('b',3,400)]:mesh===convex?[panel('a',0,1000),panel('b',1,600)]:[panel('a',0,400),panel('b',0,600,80,400)]).find(p=>p.id===bound.partId);
    near(bound.requiredDropMm,p.drop);assert.ok(bound.maxAlongMm-bound.minAlongMm<=bound.requiredLengthMm+1e-6);
  }
});
