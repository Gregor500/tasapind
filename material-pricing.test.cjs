const test=require('node:test');
const assert=require('node:assert/strict');
const P=require('./material-pricing.js');
const material={id:'ivory',priceM2:80};
const old={width:3200,height:1600,thickness:20,price:640,priceMode:'slab'};
test('only untouched old demonstration prices receive the researched default',()=>{
  assert.equal(P.restore(material,old).price,80);
  assert.equal(P.restore(material,{...old,price:125,priceMode:'m2'}).price,80);
  assert.equal(P.restore(material,{...old,price:1000}).price,1000);
  assert.equal(P.restore(material,{...old,width:3000}).price,640);
  assert.equal(P.restore(material,{...old,photo:'data:image/jpeg;base64,photo'}).price,640);
});
test('custom prices survive reloads even when equal to the old demonstration price',()=>{
  assert.equal(P.restore(material,{...old,priceOrigin:'custom'}).price,640);
  assert.equal(P.restore(material,{...old,priceRevision:P.revision}).price,640);
  assert.equal(P.restore(material,{...old,price:0,priceOrigin:'custom'}).price,0);
});
test('restoring a reference changes price fields without replacing slab geometry',()=>{
  assert.deepEqual(P.reference(material),{price:80,priceMode:'m2',priceOrigin:'reference',priceRevision:P.revision});
});
test('sample photo crop preserves aspect ratio for wide and tall slabs',()=>{
  assert.deepEqual(P.coverRect(1200,1200,1600,800),{x:0,y:-400,width:1600,height:1600});
  assert.deepEqual(P.coverRect(1200,800,600,1200),{x:-600,y:0,width:1800,height:1200});
  assert.throws(()=>P.coverRect(0,1200,1600,800),RangeError);
});
