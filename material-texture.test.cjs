const test=require('node:test');
const assert=require('node:assert/strict');
const T=require('./material-texture.js');
const initial={widthMm:3200,offsetX:0,offsetY:0,rotationDeg:0,origin:'preview'};

test('legacy projects without texture settings receive catalogue preview defaults',()=>{
  assert.deepEqual(T.restore(undefined,{}),initial);
  assert.deepEqual(T.restore(null,{}),initial);
  assert.deepEqual(T.defaults({previewWidthMm:1450}),{...initial,widthMm:1450});
  assert.deepEqual(T.defaults({previewWidthMm:1450},{stockWidthMm:5000}),{...initial,widthMm:1450});
});

test('an uncalibrated uploaded photograph starts at the entered slab width',()=>{
  assert.deepEqual(T.defaults({previewWidthMm:1450},{customPhoto:true,stockWidthMm:2870}),{...initial,widthMm:2870,origin:'custom-photo'});
  assert.deepEqual(T.restore(undefined,{}, {customPhoto:true,stockWidthMm:3100}),{...initial,widthMm:3100,origin:'custom-photo'});
});

test('existing settings survive changed slab dimensions and changed catalogue defaults',()=>{
  for(const origin of ['preview','custom-photo','user']){
    const saved={widthMm:2350,offsetX:175,offsetY:-84,rotationDeg:37.5,origin};
    assert.deepEqual(T.restore(saved,{previewWidthMm:6000},{customPhoto:true,stockWidthMm:4500}),saved);
    assert.notEqual(T.restore(saved,{}),saved);
  }
});

test('restoration returns only supported fields and does not mutate inputs',()=>{
  const saved=Object.freeze({...initial,widthMm:1875,offsetY:-35,extra:'ignored'});
  const material=Object.freeze({previewWidthMm:1800});
  const options=Object.freeze({customPhoto:true,stockWidthMm:4100});
  const before=JSON.stringify([saved,material,options]);
  assert.deepEqual(T.restore(saved,material,options),{...initial,widthMm:1875,offsetY:-35});
  assert.equal(JSON.stringify([saved,material,options]),before);
});

test('explicit state requires finite numeric values within the supported ranges',()=>{
  for(const field of ['widthMm','offsetX','offsetY','rotationDeg']){
    for(const value of [undefined,null,NaN,Infinity,-Infinity,'3200'])assert.throws(()=>T.restore({...initial,[field]:value},{}),RangeError);
  }
  for(const widthMm of [0,49.99,100000.01])assert.throws(()=>T.restore({...initial,widthMm},{}),RangeError);
  for(const field of ['offsetX','offsetY'])for(const value of [-100000.01,100000.01])assert.throws(()=>T.restore({...initial,[field]:value},{}),RangeError);
  for(const rotationDeg of [-3600.01,3600.01])assert.throws(()=>T.restore({...initial,rotationDeg},{}),RangeError);
  for(const origin of ['',undefined,null,'measured'])assert.throws(()=>T.restore({...initial,origin},{}),RangeError);
  for(const raw of [[],false,0,'texture'])assert.throws(()=>T.restore(raw,{}),RangeError);
});

test('range boundaries are retained and invalid initial widths are not silently replaced',()=>{
  assert.deepEqual(T.restore({...initial,widthMm:50,offsetX:-100000,offsetY:100000,rotationDeg:-3600},{}),{...initial,widthMm:50,offsetX:-100000,offsetY:100000,rotationDeg:-3600});
  assert.equal(T.restore({...initial,widthMm:100000,rotationDeg:3600},{}).widthMm,100000);
  assert.throws(()=>T.defaults({previewWidthMm:0}),RangeError);
  assert.throws(()=>T.defaults({},{customPhoto:true,stockWidthMm:Infinity}),RangeError);
});
