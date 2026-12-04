const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('./geometry.js');
const points = pairs => pairs.map(([x, y]) => ({ x, y }));
const near = (a, b, tolerance = 1e-8) => assert.ok(Math.abs(a - b) <= tolerance, `${a} ≠ ${b}`);

test('rectangle and L-shape quantities retain millimetres', () => {
  const r = G.rectanglePoints(2200, 800);
  assert.equal(G.validatePolygon(r).valid, true);
  assert.equal(G.area(r), 1760000);
  assert.equal(G.perimeter(r), 6000);
  const l = G.lShapePoints(2200, 1600, 600, 600);
  assert.equal(G.area(l), 1920000);
  assert.equal(G.validatePolygon(l).valid, true);
  assert.throws(() => G.rectanglePoints(0, 100));
  assert.throws(() => G.lShapePoints(100, 100, 100, 10));
});
test('self-crossing, repeated vertices, collinear overlap and nonadjacent touches fail', () => {
  const bad = [
    [[0, 0], [100, 100], [0, 100], [100, 0]],
    [[0, 0], [100, 0], [100, 100], [0, 0]],
    [[0, 0], [100, 0], [50, 0], [100, 100], [0, 100]],
    [[0, 0], [100, 0], [100, 100], [50, 0], [0, 100]],
    [[0, 0], [50, 0], [100, 0]],
  ];
  for (const path of bad) assert.equal(G.validatePolygon(points(path)).valid, false, JSON.stringify(path));
  assert.equal(G.validatePolygon(points([[0, 0], [50, 0], [100, 0], [100, 100], [0, 100]])).valid, true);
  assert.equal(G.validatePolygon([{ x: NaN, y: 1 }, { x: 2, y: 1 }, { x: 3, y: 4 }]).valid, false);
});
test('point inclusion has explicit boundary behavior', () => {
  const l = G.lShapePoints(2200, 1600, 600, 600);
  assert.equal(G.pointInPolygon({ x: 200, y: 1200 }, l), true);
  assert.equal(G.pointInPolygon({ x: 1000, y: 1200 }, l), false);
  assert.equal(G.pointInPolygon({ x: 600, y: 1000 }, l), true);
  assert.equal(G.pointInPolygon({ x: 600, y: 1000 }, l, false), false);
});
test('hole must be contained without touching or bridging a concave notch', () => {
  const top = G.rectanglePoints(2200, 800);
  assert.equal(G.validateRectHole(top, { x: 100, y: 100, width: 400, height: 300 }).valid, true);
  assert.equal(G.validateRectHole(top, { x: 0, y: 100, width: 400, height: 300 }).valid, false);
  assert.equal(G.validateRectHole(top, { x: 2000, y: 100, width: 400, height: 300 }).valid, false);
  const notched = points([[0, 0], [1000, 0], [1000, 1000], [600, 1000], [600, 300], [400, 300], [400, 1000], [0, 1000]]);
  assert.equal(G.validateRectHole(notched, { x: 200, y: 100, width: 600, height: 500 }).valid, false);
});
test('rigid rotations preserve size; UV normalisation happens after mm rotation', () => {
  const shape = G.rectanglePoints(2200, 800), placement = { x: 1000, y: 100, angle: 90 };
  const moved = G.transformPoints(shape, placement), b = G.bounds(moved);
  near(b.width, 800); near(b.height, 2200); near(G.area(moved), G.area(shape));
  const uv = G.pointToUV({ x: 1000, y: 500 }, placement, { width: 3200, height: 1600 });
  near(uv.u, 500 / 3200); near(uv.v, 1 - 1100 / 1600);
  const back = G.inverseTransformPoint(G.transformPoint({ x: 612, y: 283 }, placement), placement);
  near(back.x, 612); near(back.y, 283);
});
test('placement enforces physical slab dimensions and edge margin', () => {
  const shape = G.rectanglePoints(2200, 800), slab = { width: 3200, height: 1600, margin: 20 };
  assert.equal(G.validatePlacement(shape, { x: 40, y: 100, angle: 0 }, slab).valid, true);
  assert.equal(G.validatePlacement(shape, { x: 0, y: 100, angle: 0 }, slab).valid, false);
  assert.equal(G.validatePlacement(shape, { x: 1000, y: 100, angle: 90 }, slab).valid, false);
  assert.equal(G.validatePlacement(shape, { x: 0, y: 0, angle: 0 }, { width: 100, height: 100, margin: 60 }).valid, false);
});
test('contact and containment between cut pieces are detected', () => {
  const a = G.rectanglePoints(100, 100);
  assert.equal(G.polygonsOverlap(a, G.transformPoints(a, { x: 100, y: 0, angle: 0 })), true);
  assert.equal(G.polygonsOverlap(a, G.transformPoints(a, { x: 101, y: 0, angle: 0 })), false);
  assert.equal(G.polygonsOverlap(a, G.transformPoints(G.rectanglePoints(10, 10), { x: 5, y: 5, angle: 0 })), true);
});
test('custom bounds scaling returns a normalized millimetre contour', () => {
  const p = points([[50, 100], [150, 100], [150, 300], [50, 300]]);
  const scaled = G.scaleToBounds(p, 2000, 800);
  assert.deepEqual(G.bounds(scaled), { minX: 0, minY: 0, maxX: 2000, maxY: 800, width: 2000, height: 800, empty: false });
});
test('edge strip attachment validates the available edge and folds vertically', () => {
  const r = G.rectanglePoints(2200, 800);
  const strip = { edgeIndex: 2, offset: 100, length: 1800, drop: 80, thickness: 20 };
  assert.equal(G.validatePanel(r, strip).valid, true);
  assert.equal(G.validatePanel(r, { ...strip, length: 2200 }).valid, false);
  assert.equal(G.validatePanel(r, { ...strip, offset: -1 }).valid, false);
  assert.equal(G.validatePanel(r, { ...strip, edgeIndex: 8 }).valid, false);
  assert.deepEqual(G.panelAssemblyPoint(r, strip, { x: 300, y: 80 }), { x: 1800, y: 800, z: -80 });
  assert.equal(G.validatePanel(r, strip).areaM2, 0.144);
});
test('drop/span strip cut axes unfold all four edges without UV reflection', () => {
  const outer = G.rectanglePoints(2200, 800), gap = 8;
  const topPlacement = { x: 900, y: 1200, angle: 31 };
  for (let edgeIndex = 0; edgeIndex < 4; edgeIndex++) {
    const a = outer[edgeIndex], b = outer[(edgeIndex + 1) % outer.length];
    const len = G.edgeLength(outer, edgeIndex);
    const t = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const n = { x: t.y, y: -t.x };
    near(n.x * t.y - n.y * t.x, 1);
    const strip = { edgeIndex, offset: 75, length: 500, drop: 80 };
    const localOrigin = { x: a.x + t.x * strip.offset + n.x * gap, y: a.y + t.y * strip.offset + n.y * gap };
    const stockOrigin = G.transformPoint(localOrigin, topPlacement);
    const stripPlacement = { ...stockOrigin, angle: topPlacement.angle + Math.atan2(n.y, n.x) * 180 / Math.PI };
    for (const cut of [{ x: 0, y: 0 }, { x: 0, y: 200 }, { x: 80, y: 500 }]) {
      const actualStock = G.transformPoint(cut, stripPlacement);
      const expectedStock = G.transformPoint({ x: a.x + t.x * (strip.offset + cut.y) + n.x * (gap + cut.x), y: a.y + t.y * (strip.offset + cut.y) + n.y * (gap + cut.x) }, topPlacement);
      near(actualStock.x, expectedStock.x); near(actualStock.y, expectedStock.y);
      const assembled = G.panelAssemblyPoint(outer, strip, { x: cut.y, y: cut.x });
      near(assembled.x, a.x + t.x * (strip.offset + cut.y));
      near(assembled.y, a.y + t.y * (strip.offset + cut.y));
      near(assembled.z, -cut.x);
    }
  }
});
test('whole-slab cost is separate from theoretical area allocation', () => {
  const c = G.calculateCost({ slabWidth: 3200, slabHeight: 1600, slabPrice: 640, priceMode: 'slab', quantity: 1, netAreaM2: 1.76 });
  assert.equal(c.valid, true); near(c.slabArea, 5.12); near(c.costPerM2, 125);
  near(c.materialCost, 640); near(c.allocatedCost, 220); near(c.utilization, 0.34375);
  assert.equal(c.fitVerified, false); assert.equal(c.needsMoreArea, false);
  const sqm = G.calculateCost({ slabWidth: 3200, slabHeight: 1600, slabPrice: 125, priceMode: 'm2', quantity: 2, netAreaM2: 1.76 });
  near(sqm.materialCost, 1280); near(sqm.allocatedCost, 220);
});
test('cutouts, edge finishing, mitering, other costs and entered tax are explicit', () => {
  const c = G.calculateCost({ slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 1.76, finishedEdgeM: 2.2, edgeRate: 10, cutoutCount: 1, cutoutUnitCost: 40, miterLengthM: 3, miterRate: 20, otherCost: 50, vatRate: 10 });
  near(c.edgeCost, 22); near(c.miterCost, 60); near(c.totalExVat, 812); near(c.vatAmount, 81.2); near(c.totalIncVat, 893.2);
});
test('profit margin is a share of the selling price and VAT is added afterwards', () => {
  const c = G.calculateCost({ slabWidth: 1000, slabHeight: 1000, slabPrice: 100, netAreaM2: .5, profitMargin: 20, vatRate: 24 });
  assert.equal(c.valid, true);
  near(c.costExVat, 100); near(c.profitAmount, 25); near(c.profitMargin, 20);
  near(c.totalExVat, 125); near(c.profitAmount / c.totalExVat, .2);
  near(c.vatAmount, 30); near(c.totalIncVat, 155); near(c.total, 155);
});
test('omitted and zero profit margins preserve the existing cost calculation', () => {
  const base = { slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 1.76, otherCost: 60, vatRate: 24 };
  const omitted = G.calculateCost(base), zero = G.calculateCost({ ...base, profitMargin: 0 });
  assert.deepEqual(omitted, zero);
  near(omitted.costExVat, 700); near(omitted.profitAmount, 0); near(omitted.totalExVat, 700); near(omitted.total, 868);
});
test('remnant credit reduces cost before the margin and VAT are calculated', () => {
  const c = G.calculateCost({ slabWidth: 1000, slabHeight: 1000, slabPrice: 200, netAreaM2: .4, remnantEnabled: true, remnantAreaM2: .2, remnantRate: 250, finishedEdgeM: 1, edgeRate: 10, otherCost: 40, profitMargin: 20, vatRate: 24 });
  assert.equal(c.valid, true);
  near(c.grossMaterialCost, 200); near(c.remnantCredit, 50); near(c.netMaterialCost, 150);
  near(c.costExVat, 200); near(c.profitAmount, 50); near(c.totalExVat, 250); near(c.vatAmount, 60); near(c.total, 310);
});
test('invalid margins and margin overflow return errors instead of a total', () => {
  const base = { slabWidth: 1000, slabHeight: 1000, slabPrice: 100, netAreaM2: .5 };
  for (const profitMargin of [-1, 100, 101, NaN, Infinity, '20']) {
    const c = G.calculateCost({ ...base, profitMargin });
    assert.equal(c.valid, false); assert.equal(c.total, null); assert.equal(c.totalExVat, null); assert.equal(c.totalIncVat, null);
    assert.ok(c.errors.some(error => error.field === 'profitMargin'));
  }
  const large = { ...base, slabPrice: 1e308 };
  assert.equal(G.calculateCost(large).valid, true);
  const overflow = G.calculateCost({ ...large, profitMargin: 99 });
  assert.equal(overflow.valid, false); assert.equal(overflow.total, null);
  assert.ok(overflow.errors.some(error => error.code === 'NUMERIC_OVERFLOW'));
});
test('invalid inputs never yield a misleading calculated total', () => {
  const base = { slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 6 };
  assert.equal(G.calculateCost(base).needsMoreArea, true);
  for (const change of [{ slabWidth: 0 }, { slabPrice: -1 }, { quantity: 1.5 }, { quantity: 0 }, { netAreaM2: NaN }, { slabHeight: Infinity }, { priceMode: 'guess' }, { cutoutCount: 0.5 }, { vatRate: 101 }, { slabWidth: 1e308 }]) {
    const c = G.calculateCost({ ...base, ...change });
    assert.equal(c.valid, false); assert.equal(c.total, null);
    assert.equal(JSON.stringify(c).includes('NaN'), false);
  }
});
test('circle holes use analytic dimensions and 64 points only for display', () => {
  const outer = G.rectanglePoints(2200, 800);
  const circle = { id: 'circle-1', type: 'circle', x: 1200, y: 400, diameter: 100 };
  assert.equal(G.holePoints(circle).length, 64);
  near(G.holeArea(circle), Math.PI * 2500);
  near(G.holePerimeter(circle), Math.PI * 100);
  assert.ok(G.area(G.holePoints(circle)) < G.holeArea(circle));
  const c = G.validateHole(outer, circle);
  assert.equal(c.valid, true); near(c.areaM2, Math.PI * .0025);
  assert.equal(G.validateHole(outer, { ...circle, y: 50 }).valid, false);
  assert.equal(G.validateHole(outer, { ...circle, y: 50.00001 }).valid, true);
  assert.equal(G.validateHole(outer, { ...circle, diameter: 0 }).valid, false);
  assert.equal(G.validateHole(outer, { ...circle, diameter: Infinity }).valid, false);
});
test('analytic circle containment catches a crossing between tessellated vertices', () => {
  const placement = { x: 200, y: 200, angle: 13 };
  const outer = G.transformPoints(G.rectanglePoints(1000, 1000), placement);
  const center = G.transformPoint({ x: 500, y: 49.999 }, placement);
  const circle = { type: 'circle', ...center, diameter: 100 };
  assert.equal(G.holePoints(circle).every(p => G.pointInPolygon(p, outer, false)), true);
  assert.equal(G.validateHole(outer, circle).valid, false);
  const l = G.lShapePoints(2200, 1600, 600, 600);
  assert.equal(G.validateHole(l, { type: 'circle', x: 550, y: 550, diameter: 140 }).valid, true);
  assert.equal(G.validateHole(l, { type: 'circle', x: 550, y: 550, diameter: 150 }).valid, false);
});
test('mixed holes reject overlap, containment and exact contact', () => {
  const outer = G.rectanglePoints(2000, 1200);
  const rect = { type: 'rect', x: 200, y: 200, width: 100, height: 100 };
  const circle = { type: 'circle', x: 600, y: 500, diameter: 100 };
  const valid = G.validateHoles(outer, [rect, circle]);
  assert.equal(valid.valid, true); assert.equal(valid.cutoutCount, 2);
  near(valid.areaMm2, 10000 + Math.PI * 2500); near(valid.perimeterMm, 400 + Math.PI * 100);
  assert.equal(G.validateHoles(outer, [rect, { ...rect, x: 300 }]).valid, false);
  assert.equal(G.validateHoles(outer, [rect, { type: 'circle', x: 400, y: 250, diameter: 200 }]).valid, false);
  assert.equal(G.validateHoles(outer, [rect, { type: 'circle', x: 400, y: 400, diameter: 2 * Math.hypot(100, 100) }]).valid, false);
  assert.equal(G.validateHoles(outer, [circle, { ...circle, x: 700 }]).valid, false);
  assert.equal(G.validateHoles(outer, [circle, { ...circle, x: 700.00001 }]).valid, true);
  assert.equal(G.validateHoles(outer, [circle, { ...circle, diameter: 40 }]).valid, false);
  assert.equal(G.validateHoles(outer, []).valid, true);
  assert.equal(G.validateHoles(outer, null).valid, false);
});
test('miters replace ordinary contour cutting on BOTH mating parts', () => {
  const outer = G.rectanglePoints(2200, 800);
  const strips = [{ edgeIndex: 0, offset: 0, length: 2200, drop: 80 }, { edgeIndex: 1, offset: 0, length: 800, drop: 80 }];
  const q = G.fabricationQuantities(outer, strips, []);
  assert.equal(q.valid, true);
  near(q.outerCutM, 6); near(q.stripCutM, 6.32); near(q.totalContourM, 12.32);
  near(q.topMiterJointM, 3); near(q.sideMiterJointM, .08); near(q.miterJointM, 3.08); near(q.miterCutM, 6.16); near(q.glueLengthM, 3.08); near(q.straightCutM, 6.16);
  near(q.straightCutM + q.miterCutM, q.totalContourM);
  assert.equal(q.autoCutCount, 12); assert.equal(q.miterCutCount, 6); assert.equal(q.straightCutCount, 6); assert.equal(q.sideJointCount,1);
  near(q.topAreaM2, 1.76); near(q.stripAreaM2, .24); near(q.netAreaM2, 2);
  assert.equal(q.includesStripCornerJoints, true);
});
test('holes add their actual cutting lengths; circle is one path', () => {
  const outer = G.rectanglePoints(2200, 800);
  const strips = [{ edgeIndex: 0, offset: 0, length: 2200, drop: 80 }, { edgeIndex: 1, offset: 0, length: 800, drop: 80 }];
  const holes = [{ type: 'rect', x: 600, y: 250, width: 500, height: 300 }, { type: 'circle', x: 1600, y: 400, diameter: 100 }];
  const q = G.fabricationQuantities(outer, strips, holes);
  assert.equal(q.valid, true); assert.equal(q.cutoutCount, 2); assert.equal(q.cutoutCutCount, 5); assert.equal(q.autoCutCount, 17);
  near(q.cutoutCutM, 1.6 + Math.PI * .1);
  near(q.straightCutM, 6.16 + 1.6 + Math.PI * .1);
  near(q.topAreaM2, 1.76 - .15 - Math.PI * .0025);
  near(q.netAreaM2, 2 - .15 - Math.PI * .0025);
});
test('partial miters split passes while redundant collinear vertices do not', () => {
  const outer = G.rectanglePoints(1000, 600);
  const strip = { edgeIndex: 0, offset: 100, length: 300, drop: 80 };
  assert.equal(G.fabricationQuantities(outer, [strip], []).autoCutCount, 10);
  assert.equal(G.fabricationQuantities(outer, [{ ...strip, offset: 0 }], []).autoCutCount, 9);
  assert.equal(G.fabricationQuantities(outer, [{ ...strip, offset: 0, length: 1000 }], []).autoCutCount, 8);
  const redundant = points([[0, 0], [500, 0], [1000, 0], [1000, 600], [0, 600]]);
  assert.equal(G.fabricationQuantities(redundant, [], []).autoCutCount, 4);
  const wrap = points([[500, 0], [1000, 0], [1000, 600], [0, 600], [0, 0]]);
  assert.equal(G.fabricationQuantities(wrap, [], []).autoCutCount, 4);
  const adjacent = [{ ...strip, offset: 0 }, { ...strip, offset: 300, length: 200 }];
  assert.equal(G.fabricationQuantities(outer, adjacent, []).autoCutCount, 13);
});
test('fabrication refuses overlapping attachments or invalid holes', () => {
  const outer = G.rectanglePoints(1000, 600);
  const strips = [{ edgeIndex: 0, offset: 0, length: 300, drop: 80 }, { edgeIndex: 0, offset: 250, length: 200, drop: 80 }];
  const q = G.fabricationQuantities(outer, strips, []);
  assert.equal(q.valid, false); assert.equal(q.totalContourM, null);
  assert.ok(q.errors.some(e => e.code === 'PANELS_OVERLAP'));
  assert.equal(G.fabricationQuantities(outer, [], [{ type: 'circle', x: 0, y: 200, diameter: 100 }]).valid, false);
});
test('cut lengths, setups and glue produce separate costs without recharging miters', () => {
  const q = G.fabricationQuantities(G.rectanglePoints(2200, 800), [{ edgeIndex: 0, offset: 0, length: 2200, drop: 80 }, { edgeIndex: 1, offset: 0, length: 800, drop: 80 }], []);
  const c = G.calculateCost({ slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: q.netAreaM2, straightCutM: q.straightCutM, cutRate: 10, cutCount: q.autoCutCount, cutSetupRate: 2, miterCutM: q.miterCutM, miterCutRate: 20, glueLengthM: q.glueLengthM, glueRate: 15 });
  assert.equal(c.valid, true); near(c.cutCost, 61.6); near(c.cutSetupCost, 24); near(c.miterCutCost, 123.2); near(c.glueCost, 46.2); near(c.totalExVat, 895);
  near(c.materialCost, 640); near(c.grossMaterialCost, 640); near(c.netMaterialCost, 640);
  assert.equal(c.cutoutLengthCost, 0);
});
test('remnant credit is opt-in and never replaces gross purchase cost', () => {
  const base = { slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 1.76, remnantAreaM2: 1, remnantRate: 50 };
  const off = G.calculateCost(base), on = G.calculateCost({ ...base, remnantEnabled: true });
  assert.equal(off.valid, true); near(off.remnantCredit, 0); near(off.total, 640); assert.equal(off.remnantCapped, false);
  near(on.materialCost, 640); near(on.grossMaterialCost, 640); near(on.netMaterialCost, 590); near(on.remnantCredit, 50); near(on.total, 590); near(on.creditedRemnantAreaM2, 1);
});
test('remnant area is capped by unused stock and a stricter caller-supplied limit', () => {
  const base = { slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 1.76, remnantEnabled: true, remnantAreaM2: 10, remnantRate: 50 };
  const c = G.calculateCost(base);
  near(c.unusedAreaM2, 3.36); near(c.maxCreditableRemnantAreaM2, 3.36); near(c.creditedRemnantAreaM2, 3.36); near(c.remnantCredit, 168);
  assert.equal(c.remnantAreaCapped, true); assert.equal(c.remnantValueCapped, false); assert.equal(c.remnantCapped, true);
  const limited = G.calculateCost({ ...base, remnantMaxAreaM2: 3.21 });
  near(limited.maxCreditableRemnantAreaM2, 3.21); near(limited.remnantCredit, 160.5);
  const over = G.calculateCost({ ...base, netAreaM2: 6 });
  near(over.remnantCredit, 0); near(over.creditedRemnantAreaM2, 0); assert.equal(over.needsMoreArea, true);
});
test('remnant monetary credit cannot exceed material purchase cost', () => {
  const c = G.calculateCost({ slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 1.76, remnantEnabled: true, remnantAreaM2: 1, remnantRate: 1000, otherCost: 50, vatRate: 10 });
  near(c.requestedRemnantCredit, 1000); near(c.acceptedRemnantAreaM2, 1); near(c.creditedRemnantAreaM2, .64); near(c.remnantCredit, 640); near(c.netMaterialCost, 0);
  near(c.totalExVat, 50); near(c.totalIncVat, 55);
  assert.equal(c.remnantAreaCapped, false); assert.equal(c.remnantValueCapped, true); assert.equal(c.remnantCapped, true);
});
test('invalid new cut and remnant inputs return explicit errors and no total', () => {
  const base = { slabWidth: 3200, slabHeight: 1600, slabPrice: 640, netAreaM2: 1.76 };
  for (const change of [{ cutCount: 1.5 }, { straightCutM: -1 }, { glueLengthM: Infinity }, { miterCutRate: NaN }, { remnantEnabled: 'yes' }, { remnantAreaM2: -1 }, { remnantRate: -1 }, { remnantMaxAreaM2: -1 }, { remnantMaxAreaM2: Infinity }, { remnantEnabled: true, remnantAreaM2: 1e308, remnantRate: 1e308 }]) {
    const c = G.calculateCost({ ...base, ...change });
    assert.equal(c.valid, false); assert.equal(c.total, null); assert.ok(c.errors.length);
  }
});

test('all four side corners include the wraparound joint exactly once', () => {
  const outer=G.rectanglePoints(2200,800);
  const panels=outer.map((_,edgeIndex)=>({edgeIndex,offset:0,length:G.edgeLength(outer,edgeIndex),drop:80}));
  const joints=G.panelJoints(outer,panels),q=G.fabricationQuantities(outer,panels,[]);
  assert.equal(joints.length,4);assert.equal(q.sideJointCount,4);
  assert.deepEqual(joints.find(j=>j.aIndex===0&&j.bIndex===3),{aIndex:0,bIndex:3,aEnd:'start',bEnd:'end',point:{x:0,y:0},heightMm:80,turnDeg:90,angleDeg:90,bevelDeg:45,kind:'corner'});
  near(q.topMiterJointM,6);near(q.sideMiterJointM,.32);near(q.miterJointM,6.32);near(q.miterCutM,12.64);near(q.glueLengthM,6.32);
  near(q.straightCutM,6);near(q.totalContourM,18.64);
  assert.equal(q.miterCutCount,16);assert.equal(q.straightCutCount,4);assert.equal(q.autoCutCount,20);assert.equal(q.stripCutCount,16);
});
test('separate strip ends must actually touch before a side joint is charged', () => {
  const outer=G.rectanglePoints(1000,600);
  const full={edgeIndex:0,offset:0,length:1000,drop:80},next={edgeIndex:1,offset:0,length:600,drop:80};
  assert.equal(G.panelJoints(outer,[full,next]).length,1);
  for(const panels of [[{...full,length:999.9},next],[full,{...next,offset:.1,length:599.9}],[{...full,length:400},{...full,offset:400.0001,length:500}]]) {
    assert.deepEqual(G.panelJoints(outer,panels),[]);
    const q=G.fabricationQuantities(outer,panels,[]);
    assert.equal(q.valid,true);near(q.sideMiterJointM,0);assert.equal(q.sideJointCount,0);
  }
});
test('concave and non-right corners retain their signed turns and true bevel angle', () => {
  const l=G.lShapePoints(2200,1600,600,700);
  const inner=[{edgeIndex:2,offset:0,length:G.edgeLength(l,2),drop:80},{edgeIndex:3,offset:0,length:G.edgeLength(l,3),drop:100}];
  const concave=G.panelJoints(l,inner)[0];
  assert.deepEqual(concave.point,{x:600,y:700});near(concave.turnDeg,-90);near(concave.angleDeg,90);near(concave.bevelDeg,45);assert.equal(concave.heightMm,80);
  const polygon=points([[0,0],[1000,0],[1400,400],[0,600]]);
  const angled=[{edgeIndex:0,offset:0,length:1000,drop:90},{edgeIndex:1,offset:0,length:G.edgeLength(polygon,1),drop:90}];
  const joint=G.panelJoints(polygon,angled)[0];
  near(joint.turnDeg,45);near(joint.angleDeg,135);near(joint.bevelDeg,22.5);assert.equal(joint.kind,'corner');
  const q=G.fabricationQuantities(polygon,angled,[]);
  assert.equal(q.valid,true);near(q.sideMiterJointM,.09);near(q.miterCutM,2*(q.topMiterJointM+.09));
  near(q.straightCutM+q.miterCutM,q.totalContourM);
  const reverse=G.panelJoints(polygon,[angled[1],angled[0]])[0];
  near(reverse.turnDeg,45);near(reverse.bevelDeg,22.5);assert.equal(reverse.aEnd,'start');assert.equal(reverse.bEnd,'end');
});
test('collinear touching strips receive complementary 45 degree scarf seams', () => {
  const outer=G.rectanglePoints(1000,600);
  const panels=[{edgeIndex:0,offset:0,length:400,drop:80},{edgeIndex:0,offset:400,length:300,drop:80},{edgeIndex:0,offset:700,length:300,drop:80}];
  const joints=G.panelJoints(outer,panels),q=G.fabricationQuantities(outer,panels,[]);
  assert.equal(joints.length,2);
  for(const joint of joints){assert.equal(joint.kind,'seam');near(joint.turnDeg,0);near(joint.angleDeg,180);near(joint.bevelDeg,45);}
  near(q.topMiterJointM,1);near(q.sideMiterJointM,.16);near(q.miterCutM,2.32);near(q.glueLengthM,1.16);near(q.straightCutM,3.36);
  assert.equal(q.autoCutCount,16);assert.equal(q.miterCutCount,8);assert.equal(q.straightCutCount,8);
  const redundant=points([[0,0],[500,0],[1000,0],[1000,600],[0,600]]);
  const seam=G.panelJoints(redundant,[{edgeIndex:0,offset:0,length:500,drop:80},{edgeIndex:1,offset:0,length:500,drop:80}])[0];
  assert.equal(seam.kind,'seam');near(seam.bevelDeg,45);
});
test('unequal strip heights split the longer end into miter and straight passes', () => {
  const outer=G.rectanglePoints(2200,800);
  const panels=[{edgeIndex:0,offset:0,length:2200,drop:80},{edgeIndex:1,offset:0,length:800,drop:120}];
  const q=G.fabricationQuantities(outer,panels,[]);
  assert.equal(q.valid,true);assert.equal(q.sideJoints[0].heightMm,80);
  near(q.topMiterJointM,3);near(q.sideMiterJointM,.08);near(q.miterCutM,6.16);near(q.glueLengthM,3.08);near(q.straightCutM,6.24);near(q.totalContourM,12.4);
  assert.equal(q.stripCutCount,9);assert.equal(q.autoCutCount,13);assert.equal(q.miterCutCount,6);assert.equal(q.straightCutCount,7);
});
test('joint errors never become guessed connections or misleading fabrication totals', () => {
  const outer=G.rectanglePoints(1000,600),panel={edgeIndex:0,offset:0,length:400,drop:80};
  assert.throws(()=>G.panelJoints(outer,null),error=>error.code==='INVALID_PANELS');
  assert.throws(()=>G.panelJoints(outer,[panel,{...panel,offset:200}]),error=>error.code==='PANELS_OVERLAP');
  const ambiguous=[panel,{...panel,offset:400,length:G.EPS/2}];
  assert.throws(()=>G.panelJoints(outer,ambiguous),error=>error.code==='AMBIGUOUS_PANEL_JOINT');
  const q=G.fabricationQuantities(outer,ambiguous,[]);
  assert.equal(q.valid,false);assert.equal(q.totalContourM,null);assert.equal(q.topMiterJointM,null);assert.equal(q.sideMiterJointM,null);
  assert.ok(q.errors.some(error=>error.code==='AMBIGUOUS_PANEL_JOINT'));
});
