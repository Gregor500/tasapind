const test = require('node:test');
const assert = require('node:assert/strict');
const P = require('./surface-project.js');
const clone = value => JSON.parse(JSON.stringify(value));
function surface() {
  return {schema:'tasapind-v2', points:[{x:0,y:0},{x:2200,y:0},{x:2200,y:800},{x:0,y:800}], material:'ivory', holes:[{id:'sink',type:'rect',x:850,y:225,width:500,height:350}], slabs:{ivory:{price:173.25,priceMode:'m2',priceOrigin:'custom',photo:'data:image/jpeg;base64,actual-slab',placements:{top:{x:100,y:180,angle:0}},remnant:{enabled:true,rate:24}}}, rates:{cut:8,glue:12}};
}
function validate(state) {
  if (!state || !['tasapind-v1','tasapind-v2'].includes(state.schema) || !Array.isArray(state.points) || state.points.length < 3) throw new Error('Vigane kuju.');
  return {...clone(state),schema:'tasapind-v2'};
}
test('new surfaces and duplicates own independent geometry, prices, photos and placements', () => {
  const source = surface(), project = P.create(source), first = P.active(project);
  source.slabs.ivory.price = 1;
  assert.equal(first.state.slabs.ivory.price,173.25);
  const second = P.add(project,first.state);
  second.state.points[0].x = 100;
  second.state.slabs.ivory.placements.top.angle = 90;
  second.state.slabs.ivory.photo = null;
  assert.equal(first.state.points[0].x,0);
  assert.equal(first.state.slabs.ivory.placements.top.angle,0);
  assert.equal(first.state.slabs.ivory.photo,'data:image/jpeg;base64,actual-slab');
  P.activate(project,first.id);
  const duplicate = P.duplicate(project);
  duplicate.state.slabs.ivory.price = 300;
  duplicate.state.holes[0].width = 600;
  assert.equal(first.state.slabs.ivory.price,173.25);
  assert.equal(first.state.holes[0].width,500);
  assert.equal(P.active(project),duplicate);
  assert.equal(new Set(project.surfaces.map(item=>item.id)).size,3);
});
test('project JSON roundtrip preserves every surface and the active choice without sharing references', () => {
  const original = P.create(surface());
  const added = P.add(original,surface());
  P.rename(original,added.id,'Köögisaar');
  added.state.slabs.ivory.price = 241.50;
  const serialized = JSON.parse(JSON.stringify(original));
  const restored = P.restore(serialized,validate);
  assert.deepEqual(restored,original);
  restored.surfaces[1].state.slabs.ivory.price = 0;
  assert.equal(original.surfaces[1].state.slabs.ivory.price,241.50);
  assert.equal(serialized.surfaces[1].state.slabs.ivory.price,241.50);
});
test('legacy v1 and v2 projects keep user data when wrapped into a multi-surface project', () => {
  for (const schema of ['tasapind-v1','tasapind-v2']) {
    const original = {...surface(),schema};
    const restored = P.restore(original,validate);
    assert.equal(restored.schema,'tasapind-v3');
    assert.equal(restored.surfaces.length,1);
    assert.equal(P.active(restored).name,'Tasapind 1');
    assert.deepEqual(P.active(restored).state,{...original,schema:'tasapind-v2'});
  }
});
test('restoration rejects malformed identities, counts and active references atomically', () => {
  const base = P.create(surface());
  P.add(base,surface());
  for (const alter of [
    value => {value.surfaces[1].id=value.surfaces[0].id;},
    value => {value.activeSurfaceId='missing';},
    value => {value.activeSurfaceId=null;},
    value => {value.surfaces[0].id='__proto__';},
    value => {value.surfaces[0].name=' ';},
    value => {value.surfaces[0].name='x'.repeat(41);},
    value => {value.surfaces[0].state.schema='tasapind-v3';},
    value => {value.surfaces[1].state.points=[];},
    value => {value.surfaces=[];},
    value => {value.surfaces=Array.from({length:31},(_,i)=>({...clone(value.surfaces[0]),id:'surface-'+i}));}
  ]) {
    const bad=clone(base);alter(bad);const before=clone(bad);
    assert.throws(()=>P.restore(bad,validate));
    assert.deepEqual(bad,before);
  }
  const malicious=JSON.parse(JSON.stringify(base).replace('"schema":"tasapind-v3"','"__proto__":{"polluted":true},"schema":"tasapind-v3"'));
  assert.equal(Object.prototype.polluted,undefined);
  assert.equal(Object.hasOwn(P.restore(malicious,validate),'__proto__'),false);
  assert.equal(Object.prototype.polluted,undefined);
});
test('a validator that mutates its input cannot partly change a failed import', () => {
  const raw=P.create(surface());P.add(raw,surface());const before=clone(raw);
  let count=0;
  assert.throws(()=>P.restore(raw,state=>{state.slabs.ivory.price=999;if(++count===2)throw Error('Second surface invalid');return state;}));
  assert.deepEqual(raw,before);
});
test('deleting the active surface selects its neighbour and the last deletion leaves an empty project', () => {
  const project=P.create(surface()),first=P.active(project),second=P.add(project,surface()),third=P.add(project,surface());
  P.activate(project,second.id);P.remove(project,second.id);
  assert.equal(P.active(project).id,third.id);
  P.remove(project,third.id);
  assert.equal(P.active(project).id,first.id);
  const removed=P.remove(project,first.id);
  assert.equal(removed,first);
  assert.deepEqual(project,{schema:P.SCHEMA,activeSurfaceId:null,surfaces:[]});
  assert.equal(P.active(project),null);
});
test('empty projects roundtrip without inventing a surface and additions own independent state', () => {
  const original=P.create(surface()),removed=P.remove(original,P.active(original).id);
  const serialized=JSON.parse(JSON.stringify(original));
  const restored=P.restore(serialized,()=>{throw Error('An empty project has no surface to validate');});
  assert.deepEqual(restored,original);
  assert.equal(P.active(restored),null);
  assert.notEqual(restored.surfaces,original.surfaces);
  assert.notEqual(restored.surfaces,serialized.surfaces);
  const added=P.add(restored,removed.state);
  assert.equal(P.active(restored),added);
  assert.equal(added.name,'Tasapind 1');
  assert.notEqual(added.id,removed.id);
  added.state.points[0].x=100;
  added.state.slabs.ivory.price=999;
  assert.equal(removed.state.points[0].x,0);
  assert.equal(removed.state.slabs.ivory.price,173.25);
  assert.deepEqual(original,{schema:P.SCHEMA,activeSurfaceId:null,surfaces:[]});
  assert.deepEqual(serialized,original);
});
test('empty projects reject active references and invalid operations without mutations', () => {
  const empty={schema:P.SCHEMA,activeSurfaceId:null,surfaces:[]};
  for (const activeSurfaceId of [undefined,'missing',0,false]) {
    const bad={...empty,activeSurfaceId},before=clone(bad);
    assert.throws(()=>P.restore(bad,validate));
    assert.throws(()=>P.active(bad));
    assert.throws(()=>P.add(bad,surface()));
    assert.deepEqual(clone(bad),before);
  }
  const before=clone(empty);
  for (const operation of [()=>P.activate(empty,'missing'),()=>P.rename(empty,'missing','Uus'),()=>P.duplicate(empty),()=>P.remove(empty,'missing'),()=>P.add(empty,null)]) assert.throws(operation);
  assert.deepEqual(empty,before);
  const invalidActive=P.create(surface());invalidActive.activeSurfaceId=null;
  assert.throws(()=>P.active(invalidActive));
});
test('deleting an inactive surface preserves the active selection and invalid actions are inert', () => {
  const project=P.create(surface()),first=P.active(project),second=P.add(project,surface());
  P.remove(project,first.id);assert.equal(P.active(project).id,second.id);
  const before=clone(project);
  for (const operation of [()=>P.activate(project,'missing'),()=>P.rename(project,'missing','Uus'),()=>P.duplicate(project,'missing'),()=>P.remove(project,'missing')]) assert.throws(operation);
  assert.deepEqual(project,before);
});
test('names normalize whitespace, duplicate names stay unique and bounded, and numbering advances', () => {
  const project=P.create(surface()),first=P.active(project);
  const second=P.add(project,surface());assert.equal(second.name,'Tasapind 2');
  P.rename(project,second.id,'  Köögi\n  tasapind  ');assert.equal(second.name,'Köögi tasapind');
  const before=clone(project);
  for (const name of ['', ' ', 'x'.repeat(41), null, 'nimi\u0000']) assert.throws(()=>P.rename(project,first.id,name));
  assert.deepEqual(project,before);
  P.rename(project,first.id,'x'.repeat(40));
  const a=P.duplicate(project,first.id),b=P.duplicate(project,first.id);
  assert.notEqual(a.name,b.name);assert.equal(a.name.length<=40,true);assert.equal(b.name.length<=40,true);
  assert.equal(a.name.endsWith(' koopia'),true);assert.equal(b.name.endsWith(' koopia 2'),true);
  P.rename(project,second.id,'Tasapind 8');assert.equal(P.add(project,surface()).name,'Tasapind 9');
});
test('surface limit rejects additions and duplicates without losing current selection', () => {
  const project=P.create(surface());while(project.surfaces.length<P.MAX_SURFACES)P.add(project,surface());
  const before=clone(project);
  assert.throws(()=>P.add(project,surface()),/30/);assert.throws(()=>P.duplicate(project),/30/);
  assert.deepEqual(project,before);
});

test('extreme numeric names from an import cannot overflow the next-name counter', () => {
  const project=P.create(surface());
  P.rename(project,P.active(project).id,'Tasapind 9007199254740991');
  const second=P.add(project,surface());
  P.rename(project,second.id,'Tasapind 9007199254740992');
  const next=P.add(project,surface());
  assert.equal(next.name,'Tasapind 1');
  assert.equal(project.surfaces.length,3);
});
