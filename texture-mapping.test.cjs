const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('./texture-mapping.js');
const G=require('./geometry.js');
const near=(actual,expected,tolerance=1e-8)=>assert.ok(Math.abs(actual-expected)<tolerance,`${actual} != ${expected}`);
const nearPoint=(a,b)=>{near(a.x,b.x);near(a.y,b.y);};
const project=(basis,p)=>({x:basis.origin.x+basis.x.x*p.x+basis.y.x*p.y,y:basis.origin.y+basis.x.y*p.x+basis.y.y*p.y});

test('one measured photo width calibrates both axes without stretching a square',()=>{
  const frame=T.mapping(1200,658,{widthMm:3450,rotationDeg:23,offsetX:100,offsetY:-70});
  near(frame.widthMm,3450);
  near(frame.heightMm,1891.75);
  const origin=T.worldAtPixel(frame,{x:0,y:0});
  const x=T.worldAtPixel(frame,{x:100,y:0});
  const y=T.worldAtPixel(frame,{x:0,y:100});
  near(Math.hypot(x.x-origin.x,x.y-origin.y),287.5);
  near(Math.hypot(y.x-origin.x,y.y-origin.y),287.5);
  near((x.x-origin.x)*(y.x-origin.x)+(x.y-origin.y)*(y.y-origin.y),0);
});

test('offset and rotation preserve pixel-to-world round trips including points outside the photo',()=>{
  for(const rotationDeg of [0,90,180,270,-31.25,755]){
    const frame=T.mapping(2400,1600,{widthMm:3200,rotationDeg,offsetX:-125,offsetY:450});
    for(const pixel of [{x:0,y:0},{x:2400,y:1600},{x:651.25,y:812.5},{x:-18,y:1900}]){
      nearPoint(T.pixelAtWorld(frame,T.worldAtPixel(frame,pixel)),pixel);
    }
  }
});

test('a 100 mm feature keeps its physical size across slab and viewport dimensions',()=>{
  const frame=T.mapping(1200,800,{widthMm:3000});
  const from={x:200,y:120},to={x:240,y:120};
  for(const [slabWidth,slabHeight,viewportWidth,viewportHeight] of [[3200,1600,800,400],[1800,900,450,225],[4000,2100,390,400]]){
    const scale=Math.min(viewportWidth/slabWidth,viewportHeight/slabHeight);
    const screen=T.projectedImageTransform(frame,{x:0,y:0,angle:0},{origin:{x:12,y:30},x:{x:scale,y:0},y:{x:0,y:scale}});
    const a=T.worldAtPixel(screen,from),b=T.worldAtPixel(screen,to);
    near(Math.hypot(b.x-a.x,b.y-a.y)/scale,100);
    nearPoint(T.pixelAtWorld(frame,{x:500,y:300}),from);
  }
});

test('rotated and folded parts sample the same calibrated source coordinates as the slab',()=>{
  const frame=T.mapping(2000,1200,{widthMm:3450,rotationDeg:-17,offsetX:114,offsetY:-80});
  const bases=[
    {origin:{x:320,y:190},x:{x:.5,y:.2},y:{x:.2,y:-.45}},
    {origin:{x:130,y:210},x:{x:0,y:.6},y:{x:.5,y:.2}},
    {origin:{x:830,y:470},x:{x:0,y:.4},y:{x:-.2,y:.45}}
  ];
  for(const angle of [0,90,180,270,37]){
    const placement={x:280,y:340,angle};
    for(const basis of bases){
      const screen=T.projectedImageTransform(frame,placement,basis);
      for(const local of [{x:0,y:0},{x:100,y:0},{x:0,y:80},{x:1400,y:70}]){
        const slabPoint=G.transformPoint(local,placement);
        const sourcePixel=T.pixelAtWorld(frame,slabPoint);
        nearPoint(T.worldAtPixel(screen,sourcePixel),project(basis,local));
      }
    }
  }
});

test('mapping and projection leave calibration and placement inputs untouched',()=>{
  const config=Object.freeze({widthMm:3200,offsetX:100,offsetY:25,rotationDeg:8});
  const frame=Object.freeze(T.mapping(1200,900,config));
  const placement=Object.freeze({x:70,y:140,angle:90});
  const basis=Object.freeze({origin:Object.freeze({x:10,y:15}),x:Object.freeze({x:.25,y:0}),y:Object.freeze({x:0,y:.25})});
  const expected=JSON.stringify([config,frame,placement,basis]);
  T.projectedImageTransform(frame,placement,basis);
  T.pixelAtWorld(frame,T.worldAtPixel(frame,{x:1,y:2}));
  assert.equal(JSON.stringify([config,frame,placement,basis]),expected);
});

test('missing or invalid calibration fails explicitly instead of inventing a photo size',()=>{
  for(const config of [{},{widthMm:0},{widthMm:-10},{widthMm:NaN},{widthMm:'3200'},{widthMm:3200,offsetX:Infinity},{widthMm:3200,rotationDeg:null}])assert.throws(()=>T.mapping(1200,800,config),RangeError);
  assert.throws(()=>T.mapping(0,800,{widthMm:3200}),RangeError);
  assert.throws(()=>T.mapping(1200,Infinity,{widthMm:3200}),RangeError);
  assert.throws(()=>T.pixelAtWorld({a:0,b:0,c:0,d:0,e:0,f:0},{x:1,y:2}),RangeError);
  const frame=T.mapping(1200,800,{widthMm:3200});
  assert.throws(()=>T.projectedImageTransform(frame,{x:0,y:0,angle:NaN},{origin:{x:0,y:0},x:{x:1,y:0},y:{x:0,y:1}}),RangeError);
});
