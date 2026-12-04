const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('./geometry.js');
const M = require('./miter-mesh.js');
const D = require('./drawing-spec.js');

const panel = (id, edgeIndex, length, drop = 80, offset = 0) => ({ id, edgeIndex, length, drop, offset });
const state = (points = G.rectanglePoints(1000, 600), strips = [], thickness = 20) => ({
  points, strips, material: 'sample', slabs: { sample: { thickness } }, finish: 'chamfer'
});
const close = (actual, expected, tolerance = 1e-8) => assert.ok(Math.abs(actual - expected) < tolerance,
  `Expected ${actual} to be within ${tolerance} of ${expected}`);
const shape = G.rectanglePoints(1000, 600);
const trapezoid = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 800, y: 600 }, { x: 0, y: 600 }];

test('all four contour sides retain dimensions and share 45° end joints', () => {
  const project = state(shape, [panel('a', 0, 1000), panel('b', 1, 600), panel('c', 2, 1000), panel('d', 3, 600)]);
  const result = D.build(project);
  assert.equal(result.valid, true);
  assert.deepEqual(result.errors, []);
  assert.equal(result.thicknessMm, 20);
  assert.equal(result.materialId, 'sample');
  assert.deepEqual(result.edges.map(e => [e.id, e.lengthMm]), [['S1', 1000], ['S2', 600], ['S3', 1000], ['S4', 600]]);
  for (const edge of result.edges) {
    assert.equal(edge.attachedSegments.length, 1);
    assert.equal(edge.topCutRuns.length, 1);
    assert.equal(edge.topCutRuns[0].cutDeg, 45);
    assert.equal(edge.topCutRuns[0].lengthMm, edge.lengthMm);
    assert.equal(edge.finishLabel, null);
  }
  for (const part of result.panels) {
    assert.equal(part.topCutDeg, 45);
    assert.equal(part.bottomCutDeg, 90);
    assert.equal(part.stockLengthMm, part.lengthMm);
    assert.equal(part.extensionStartMm, 0);
    assert.equal(part.extensionEndMm, 0);
    for (const end of [part.startCut, part.endCut]) {
      assert.equal(end.cutDeg, 45);
      assert.equal(end.bevelDeg, 45);
      assert.equal(end.uniform, true);
      assert.equal(end.runs.length, 1, 'The same end cut is merged across the top bevel depth.');
      assert.equal(end.runs[0].fromDepthMm, 0);
      assert.equal(end.runs[0].toDepthMm, 80);
      assert.equal(end.freeHeightMm, 0);
      assert.equal(end.joint.kind, 'corner');
      assert.equal(end.joint.interiorDeg, 90);
    }
  }
  assert.equal(result.panels[0].endCut.joint.mateId, 'b');
  assert.equal(result.panels[0].startCut.joint.mateId, 'd');
});

test('a top without attached sides still describes every free cut and its finish', () => {
  const result = D.build(state());
  assert.equal(result.valid, true);
  assert.deepEqual(result.panels, []);
  assert.equal(result.edges.length, 4);
  for (const edge of result.edges) {
    assert.equal(edge.attachedSegments.length, 0);
    assert.equal(edge.topCutRuns.length, 1);
    assert.equal(edge.topCutRuns[0].cutDeg, 90);
    assert.equal(edge.topCutRuns[0].kind, 'square');
    assert.equal(edge.topCutRuns[0].fromMm, 0);
    assert.equal(edge.topCutRuns[0].toMm, edge.lengthMm);
    assert.equal(edge.finishLabel, 'Väike faas');
  }
});

test('partial attachments describe free spans and stable labels in contour order', () => {
  const result = D.build(state(shape, [panel('later', 0, 200, 80, 500), panel('first', 0, 300, 80, 100)]));
  assert.equal(result.valid, true);
  assert.deepEqual(result.edges[0].topCutRuns.map(r => [r.fromMm, r.toMm, r.cutDeg]), [
    [0, 100, 90], [100, 400, 45], [400, 500, 90], [500, 700, 45], [700, 1000, 90]
  ]);
  assert.deepEqual(result.edges[0].attachedSegments.map(p => [p.id, p.label]), [['first', 'S1.1'], ['later', 'S1.2']]);
  for (const part of result.panels) {
    assert.equal(part.startCut.cutDeg, 90);
    assert.equal(part.endCut.cutDeg, 90);
    assert.equal(part.startCut.joint, null);
    assert.equal(part.endCut.joint, null);
    assert.equal(part.startCut.freeHeightMm, part.dropMm);
  }
});

test('unequal side depths expose the joined height, free remainder and shoulder', () => {
  const result = D.build(state(shape, [panel('tall', 0, 1000, 100), panel('short', 1, 600, 60)]));
  assert.equal(result.valid, true);
  const [tall, short] = result.panels;
  assert.equal(tall.endCut.uniform, false);
  assert.equal(tall.endCut.cutDeg, null);
  assert.equal(tall.endCut.joint.heightMm, 60);
  assert.equal(tall.endCut.freeHeightMm, 40);
  assert.deepEqual(tall.endCut.runs.map(r => [r.fromDepthMm, r.toDepthMm, r.cutDeg, r.kind]), [
    [0, 60, 45, 'miter'], [60, 100, 90, 'square']
  ]);
  assert.deepEqual(tall.transitionDepthsMm, [60]);
  assert.equal(short.startCut.cutDeg, 45);
  assert.equal(short.startCut.freeHeightMm, 0);
  assert.deepEqual(short.transitionDepthsMm, []);
  assert.ok(result.warnings.some(w => w.code === 'PARTIAL_HEIGHT_MITER' && w.heightMm === 60));
});

test('concave L corners preserve signed turn and the extra stock needed behind the visible face', () => {
  const result = D.build(state(G.lShapePoints(1000, 800, 400, 400), [panel('horizontal', 2, 600), panel('vertical', 3, 400)]));
  assert.equal(result.valid, true);
  const [horizontal, vertical] = result.panels;
  assert.equal(horizontal.endCut.joint.turnDeg, -90);
  assert.equal(horizontal.endCut.joint.interiorDeg, 270);
  assert.equal(horizontal.endCut.cutDeg, 45);
  close(horizontal.stockLengthMm, 620);
  close(horizontal.extensionEndMm, 20);
  close(vertical.stockLengthMm, 420);
  close(vertical.extensionStartMm, 20);
  assert.ok(result.warnings.some(w => w.code === 'STOCK_EXTENSION' && w.partId === 'horizontal'));
});

test('oblique joined ends distinguish cut-plane angle from departure from a square cut', () => {
  const strips = trapezoid.map((_, i) => panel('p' + i, i, G.edgeLength(trapezoid, i)));
  const project = state(trapezoid, strips);
  const result = D.build(project);
  assert.equal(result.valid, true);
  const end = result.panels[0].endCut;
  close(end.cutDeg, 35.782525588539);
  close(end.bevelDeg, 54.217474411461);
  close(end.cutDeg + end.bevelDeg, 90);
  close(end.joint.turnDeg, 108.434948822922);
  close(end.joint.cutDeg, end.cutDeg);
  const mesh = M.build(project.points, project.strips, 20);
  const actualCutFace = mesh.faces.find(f => f.partId === 'p0' && f.jointType === 'side-side' && f.normal.x > 0);
  const angleFromPlanes = Math.acos(Math.abs(actualCutFace.normal.y)) * 180 / Math.PI;
  close(end.cutDeg, angleFromPlanes);
  assert.ok(result.warnings.some(w => w.code === 'NON_RIGHT_ANGLE' && Math.abs(w.cutDeg - end.cutDeg) < 1e-8));
});

test('an oblique unjoined corner exposes the actual contour trim, not a fictional square end', () => {
  const result = D.build(state(trapezoid, [panel('a', 0, 1000)]));
  assert.equal(result.valid, true);
  const end = result.panels[0].endCut;
  assert.equal(end.kind, 'trim');
  assert.equal(end.joint, null);
  assert.equal(end.uniform, true);
  close(end.cutDeg, 71.565051177078);
  close(end.bevelDeg, 18.434948822922);
  close(end.runs[0].slope, -1 / 3);
  close(end.runs[0].backOffsetMm, -20 / 3);
  assert.equal(result.panels[0].startCut.cutDeg, 90);
});

test('collinear touching panels use the real 45° scarf and its stock extension', () => {
  const result = D.build(state(shape, [panel('a', 0, 400), panel('b', 0, 600, 80, 400)]));
  assert.equal(result.valid, true);
  const [a, b] = result.panels;
  assert.equal(a.label, 'S1.1');
  assert.equal(b.label, 'S1.2');
  assert.equal(a.endCut.cutDeg, 45);
  assert.equal(a.endCut.joint.kind, 'seam');
  assert.equal(a.endCut.joint.turnDeg, 0);
  assert.equal(a.endCut.joint.mateLabel, 'S1.2');
  assert.equal(b.startCut.joint.mateLabel, 'S1.1');
  assert.equal(b.startCut.cutDeg, 45);
  close(a.stockLengthMm, 420);
  close(a.extensionEndMm, 20);
  close(b.stockLengthMm, 600);
  assert.equal(result.edges[0].topCutRuns.length, 2);
  assert.ok(result.edges[0].topCutRuns.every(run => run.cutDeg === 45));
});

test('invalid assembly dimensions return errors instead of fabricated cutting instructions', () => {
  for (const project of [state(shape, [panel('shallow', 0, 1000, 10)]),
    state(shape, [panel('a', 0, 600), panel('b', 0, 600, 80, 400)]),
    { ...state(), slabs: {} }, state(shape, [], 0), undefined]) {
    const result = D.build(project);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
    assert.deepEqual(result.panels, []);
    assert.deepEqual(result.edges, []);
  }
  assert.equal(D.build({ ...state(), slabs: {} }).errors[0].code, 'INVALID_THICKNESS');
});

test('drawing extraction does not mutate the source project', () => {
  const project = state(shape, [panel('a', 0, 1000, 100), panel('b', 1, 600, 60)]);
  const before = JSON.stringify(project);
  const result = D.build(project);
  assert.equal(result.valid, true);
  assert.equal(JSON.stringify(project), before);
  result.edges[0].start.x = -1;
  result.panels[0].endCut.runs[0].normal.x = 100;
  assert.equal(JSON.stringify(project), before);
});

test('each panel has a measured top projection and a true transverse material section', () => {
  const result = D.build(state(shape, [panel('a', 0, 1000), panel('b', 1, 600), panel('c', 2, 1000), panel('d', 3, 600)], 30));
  assert.equal(result.valid, true);
  for (const part of result.panels) {
    const {plan, section} = part.views;
    assert.deepEqual(plan.outline, [{x:0,y:0},{x:part.lengthMm,y:0},{x:part.lengthMm-30,y:30},{x:30,y:30}]);
    assert.deepEqual(section.points, [{x:0,y:0},{x:30,y:30},{x:30,y:80},{x:0,y:80}]);
    assert.equal(plan.bounds.width, part.lengthMm);
    assert.equal(plan.bounds.height, 30);
    assert.equal(section.bounds.width, 30);
    assert.equal(section.bounds.height, 80);
    assert.equal(section.atMm, part.lengthMm/2);
    assert.equal(plan.sectionAtMm, section.atMm);
    assert.equal(plan.visibleLines.length, 4);
    assert.deepEqual(plan.hiddenLines, []);
  }
});

test('top projections preserve outward concave and scarf miters instead of cropping them to nominal length', () => {
  const concave = D.build(state(G.lShapePoints(1000,800,400,400), [panel('a',2,600),panel('b',3,400)]));
  assert.equal(concave.valid, true);
  assert.deepEqual(concave.panels[0].views.plan.outline, [{x:0,y:0},{x:600,y:0},{x:620,y:20},{x:0,y:20}]);
  assert.equal(concave.panels[1].views.plan.bounds.minX, -20);
  assert.equal(concave.panels[1].views.plan.bounds.width, 420);
  const scarf = D.build(state(shape,[panel('a',0,400),panel('b',0,600,80,400)]));
  assert.equal(scarf.panels[0].views.plan.bounds.maxX, 420);
  assert.equal(scarf.panels[1].views.plan.outline.find(p=>p.y===20&&p.x<100).x, 20);
});

const hasLine = (lines,a,b) => lines.some(line =>
  [line.a,line.b].some(p=>Math.hypot(p.x-a.x,p.y-a.y)<1e-6) &&
  [line.a,line.b].some(p=>Math.hypot(p.x-b.x,p.y-b.y)<1e-6));

test('unequal-height plans show exposed shoulders and hide cuts covered by the upper material', () => {
  const convex = D.build(state(shape,[panel('a',0,1000,100),panel('b',1,600,60)]));
  const plan = convex.panels[0].views.plan;
  assert.equal(plan.bounds.maxX,1000);
  assert.ok(hasLine(plan.visibleLines,{x:1000,y:0},{x:980,y:20}), 'Upper 45° end remains a visible edge.');
  assert.ok(hasLine(plan.visibleLines,{x:1000,y:0},{x:1000,y:20}), 'Lower square end bounds an exposed horizontal shoulder.');
  assert.deepEqual(plan.hiddenLines,[]);
  const concave = D.build(state(G.lShapePoints(1000,800,400,400),[panel('a',2,600,100),panel('b',3,400,60)]));
  const hidden = concave.panels[0].views.plan;
  assert.equal(hidden.bounds.maxX,620);
  assert.ok(hasLine(hidden.visibleLines,{x:600,y:0},{x:620,y:20}));
  assert.ok(hasLine(hidden.hiddenLines,{x:600,y:0},{x:600,y:20}), 'Contracted lower square end is hidden by the outward upper miter.');
  assert.ok(!hasLine(hidden.visibleLines,{x:600,y:0},{x:600,y:20}));
});

test('short-piece transverse sections include end-cut encroachment and unequal-height steps', () => {
  const uniform = D.build(state(shape,[panel('short',0,30),panel('mate',3,600)]));
  assert.equal(uniform.valid,true);
  const section = uniform.panels[0].views.section;
  assert.equal(section.atMm,15);
  assert.equal(section.bounds.width,15, 'A station 15 mm from a 45° start cannot contain 20 mm of material.');
  assert.deepEqual(section.points,[{x:0,y:0},{x:15,y:15},{x:15,y:80},{x:0,y:80}]);
  const stepped = D.build(state(shape,[panel('short',0,30,100),panel('mate',3,600,60)]));
  assert.equal(stepped.valid,true);
  assert.deepEqual(stepped.panels[0].views.section.points,[{x:0,y:0},{x:15,y:15},{x:15,y:60},{x:20,y:60},{x:20,y:100},{x:0,y:100}]);
});

test('oblique free trims and rotated world geometry retain their real local projection angles', () => {
  const project = state(trapezoid,[panel('a',0,1000)]),original = D.build(project);
  const end = original.panels[0].views.plan.outline.find(p=>p.y===20&&p.x>500);
  close(end.x,1000-20/3);
  close(Math.atan2(20,1000-end.x)*180/Math.PI,original.panels[0].endCut.cutDeg);
  const angle=.437,cos=Math.cos(angle),sin=Math.sin(angle);
  const rotated = D.build({...project,points:trapezoid.map(p=>({x:250+p.x*cos-p.y*sin,y:-80+p.x*sin+p.y*cos}))});
  assert.equal(rotated.valid,true);
  for (const view of ['plan','section']) {
    const a=original.panels[0].views[view][view==='plan'?'outline':'points'];
    const b=rotated.panels[0].views[view][view==='plan'?'outline':'points'];
    assert.equal(a.length,b.length);
    a.forEach((point,i)=>{close(b[i].x,point.x);close(b[i].y,point.y);});
  }
});
