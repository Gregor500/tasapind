const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const G = require('./geometry.js');
const D = require('./drawing-spec.js');
const Sheet = require('./drawing-sheet.js');

const state = (points = G.rectanglePoints(2200, 800), strips = [], holes = []) => ({
  points, strips, holes, material: 'nero', slabs: { nero: { thickness: 20 } }, finish: 'chamfer'
});
const panel = (id, edgeIndex, length, drop = 80, offset = 0) => ({ id, edgeIndex, length, drop, offset });
const tags = (svg, prefix) => [...svg.matchAll(new RegExp('<g ' + prefix + '[^>]*>', 'g'))].map(m => m[0]);

test('a plain top exports all four edge cuts and stays a compact self-contained SVG', () => {
  const result = Sheet.render(state(), { name: 'Köögisaar', materialName: 'Nero Marquina' });
  assert.equal(result.valid, true);
  assert.equal(result.width, 1000);
  assert.ok(result.height > 700 && result.height < 1300);
  assert.match(result.svg, /^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" class="drawing-sheet-export"/);
  assert.match(result.svg, /viewBox="0 0 1000 \d+"/);
  assert.match(result.svg, /<title[^>]*>Köögisaar — mõõtjoonis<\/title>/);
  assert.equal(tags(result.svg, 'data-cut-edge=').length, 4);
  for (const tag of tags(result.svg, 'data-cut-edge=')) assert.match(tag, /data-cut-angle="90"/);
  for (const id of ['S1', 'S2', 'S3', 'S4']) assert.match(result.svg, new RegExp('data-edge-id="' + id + '"'));
  assert.ok(!result.svg.includes('joint-section'));
  assert.ok(!result.svg.includes('<image'));
  assert.ok(!result.svg.includes('href='));
  assert.ok(!/\b(?:NaN|Infinity|undefined)\b/.test(result.svg));
});

test('partial sides render every attached and free interval with correct side properties', () => {
  const result = Sheet.render(state(undefined, [panel('a', 0, 800, 80, 200)]));
  assert.equal(result.valid, true);
  const cuts = tags(result.svg, 'data-cut-edge="S1"');
  assert.equal(cuts.length, 3);
  assert.match(cuts[0], /data-from="0" data-to="200" data-cut-angle="90"/);
  assert.match(cuts[1], /data-from="200" data-to="1000" data-cut-angle="45"/);
  assert.match(cuts[2], /data-from="1000" data-to="2200" data-cut-angle="90"/);
  assert.match(result.svg, /Asukoht S1: 200–1000 mm/);
  assert.match(result.svg, /L 800 × H 80 × t 20/);
  assert.match(result.svg, /Ülemine lõige 45° · alumine 90°/);
  assert.match(result.svg, /Toorik 800 × 80 mm/);
  assert.match(result.svg, /data-view="elevation"/);
});

test('unequal side depth exports both end cuts rather than reducing the end to one angle', () => {
  const project = state(undefined, [panel('tall', 0, 2200, 100), panel('short', 1, 800, 60)]);
  const result = Sheet.render(project);
  assert.equal(result.valid, true);
  const ends = tags(result.svg, 'data-end="end"');
  assert.ok(ends.some(s => s.includes('data-cut-angle="45" data-from-depth="0" data-to-depth="60"')));
  assert.ok(ends.some(s => s.includes('data-cut-angle="90" data-from-depth="60" data-to-depth="100"')));
  assert.match(result.svg, /sügavus 60–100/);
  assert.match(result.svg, /Liide S2/);
  assert.match(result.svg, /Vaba ots/);
  assert.match(result.svg, /Eri sügavusega servade otsaliide ulatub väiksema sügavuseni/);
});

test('oblique cut labels use actual cut-plane angles and concave pieces retain stock allowances', () => {
  const points = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 800, y: 600 }, { x: 0, y: 600 }];
  const result = Sheet.render(state(points, [panel('a', 0, 1000), panel('b', 1, G.edgeLength(points, 1))]));
  assert.equal(result.valid, true);
  assert.match(result.svg, /35,783° · sügavus 0–80/);
  assert.ok(!result.svg.includes('54,217° · sügavus'));
  const free = Sheet.render(state(points, [panel('a', 0, 1000)]));
  assert.match(free.svg, /71,565° · sügavus 0–80/);
  assert.match(free.svg, /kontuuri järgi · tagakülg [−-]6,667/);
  const concave = Sheet.render(state(G.lShapePoints(1000, 800, 400, 400), [panel('a', 2, 600), panel('b', 3, 400)]));
  assert.match(concave.svg, /data-panel-label="S3" data-stock-length="620"/);
  assert.match(concave.svg, /sisenurk 270°/);
  assert.match(concave.svg, /Toorik 620 × 80 mm/);
  assert.match(concave.svg, /Lisapikkus: alguses 0 · lõpus 20 mm/);
});

test('hole IDs, dimensions and positions agree between drawing and hole table', () => {
  const points = G.rectanglePoints(2200, 800).map(p => ({ x: p.x + 200, y: p.y + 300 }));
  const holes = [{ type: 'rect', x: 400, y: 500, width: 500, height: 400 },
    { type: 'circle', x: 1500, y: 600, diameter: 35 }];
  const result = Sheet.render(state(points, [], holes));
  assert.equal(result.valid, true);
  assert.match(result.svg, /data-hole-id="A1"/);
  assert.match(result.svg, /data-hole-id="A2"/);
  assert.match(result.svg, /data-hole-row="A1" data-position-x="200" data-position-y="200"/);
  assert.match(result.svg, /data-hole-row="A2" data-position-x="1300" data-position-y="300"/);
  assert.match(result.svg, />500 × 400<\/text>/);
  assert.match(result.svg, />Ø 35<\/text>/);
  assert.match(result.svg, />Vasak ülanurk<\/text>/);
  assert.match(result.svg, />Keskpunkt<\/text>/);
});

test('the 45° section uses equal scale in both axes and the actual material thickness', () => {
  const project = state(undefined, [panel('a', 0, 2200, 100)]);
  project.slabs.nero.thickness = 30;
  const result = Sheet.render(project);
  assert.match(result.svg, /data-view="joint-section" data-thickness="30" data-drop="100"/);
  const section = result.svg.slice(result.svg.indexOf('data-view="joint-section"'));
  const top = section.match(/<polygon points="([^"]+)"/)[1].split(' ').map(pair => pair.split(',').map(Number));
  const [outside, , , inside] = top;
  assert.ok(Math.abs((inside[0] - outside[0]) - (inside[1] - outside[1])) < 1e-6,
    'A 45° contact plane must not be distorted by separate X/Y scaling.');
  assert.match(result.svg, /Plaadi paksus 30 mm/);
  assert.match(result.svg, /Serva sügavus 100 mm/);
});

test('hidden end profiles change slope at material thickness, then stay vertical below the top bevel', () => {
  const project = state(undefined, [panel('a', 0, 2200), panel('b', 1, 800)]);
  const result = Sheet.render(project);
  const match = result.svg.match(/<polyline points="([^"]+)" class="ds-hidden" data-end-profile="end"/);
  const points = match[1].split(' ').map(pair => pair.split(',').map(Number));
  assert.equal(points.length, 3);
  assert.notEqual(points[0][0], points[1][0], 'The back outline must slope across the 45° upper contact.');
  assert.equal(points[1][0], points[2][0], 'Below the plate thickness the back outline must remain vertical.');
  const upperHeight = points[1][1] - points[0][1], lowerHeight = points[2][1] - points[1][1];
  assert.ok(Math.abs(lowerHeight / upperHeight - 3) < 0.0001, '20 mm top bevel and 60 mm vertical remainder.');
});

test('invalid geometry or holes export a clear error sheet without false fabrication details', () => {
  for (const project of [undefined, state(undefined, [panel('a', 0, 2200, 10)]),
    state(undefined, [], [{ type: 'circle', x: -100, y: -100, diameter: 50 }])]) {
    const result = Sheet.render(project);
    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
    assert.match(result.svg, /Joonise andmed vajavad parandamist/);
    assert.equal(tags(result.svg, 'data-cut-edge=').length, 0);
    assert.equal(tags(result.svg, 'data-panel-id=').length, 0);
    assert.ok(!/\b(?:NaN|Infinity|undefined)\b/.test(result.svg));
  }
});

test('export escapes project labels, scopes its CSS and leaves source data untouched', () => {
  const project = state(undefined, [panel('a', 0, 2200)]),before = JSON.stringify(project);
  const result = Sheet.render(project, { name: '<script>x</script> & "Test"', materialName: 'A < B', sourceLabel: 'Allikas > 1' });
  assert.equal(JSON.stringify(project), before);
  assert.ok(!result.svg.includes('<script>'));
  assert.match(result.svg, /&lt;script&gt;x&lt;\/script&gt; &amp; &quot;Test&quot;/);
  assert.match(result.svg, /A &lt; B/);
  const css = result.svg.match(/<style>([\s\S]*?)<\/style>/)[1];
  for (const match of css.matchAll(/([^{}]+)\{/g)) assert.ok(match[1].trim().startsWith('.drawing-sheet-export '), match[1]);
  assert.match(css, /\.drawing-sheet-export \.ds-body\{font-size:14px/);
});

test('large sheets grow to contain every side and all text rather than clipping the footer', () => {
  const strips = Array.from({ length: 8 }, (_, i) => panel('p' + i, 0, 180, 80, 50 + i * 250));
  const large = Sheet.render(state(undefined, strips), { name: 'Pikem tasapinna nimi '.repeat(8) });
  const small = Sheet.render(state(undefined, [strips[0]]));
  assert.equal(large.valid, true);
  assert.equal(tags(large.svg, 'data-panel-id=').length, 8);
  assert.ok(large.height > small.height + 7 * 250);
  for (const match of large.svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"/g)) {
    assert.ok(Number(match[2]) < large.height, 'Text must stay above the SVG bottom.');
    assert.ok(Number(match[1]) >= 0 && Number(match[1]) <= 1000, 'Text anchor must remain on the sheet.');
  }
});

test('browser UMD export renders without DOM dependencies', () => {
  const browser = { SurfaceGeometry: G, DrawingSpec: D };
  vm.createContext(browser);
  vm.runInContext(fs.readFileSync(require.resolve('./drawing-sheet.js'), 'utf8'), browser);
  assert.equal(typeof browser.DrawingSheet.render, 'function');
  assert.equal(browser.DrawingSheet.render(state()).valid, true);
});

test('mobile screen uses wrapping HTML properties and compact complete figures instead of the wide export', () => {
  const project = state(undefined, [panel('a', 0, 2200, 100), panel('b', 1, 800, 60)],
    [{ type: 'rect', x: 200, y: 200, width: 500, height: 400 }]);
  const result = Sheet.screen(project, { name: 'Köögisaar', materialName: 'Nero Marquina' });
  assert.equal(result.valid, true);
  assert.match(result.html, /^<div class="ds-mobile">/);
  assert.match(result.html, /<h2>Köögisaar<\/h2>/);
  assert.match(result.html, /width="400" height="320" viewBox="0 0 400 320"/);
  assert.match(result.html, /width="310" height="220"/);
  assert.ok(!result.html.includes('width="1000"'));
  assert.ok(!result.html.includes('<table'));
  assert.equal([...result.html.matchAll(/data-mobile-edge="S\d+"/g)].length, 4);
  assert.match(result.html, /data-mobile-hole="A1"/);
  assert.match(result.html, /<dt>Mõõt<\/dt><dd>500 × 400 mm<\/dd>/);
  for (const field of ['Algus', 'Pikkus', 'Sügavus', 'Paksus', 'Ülemine lõige', 'Alumine lõige', 'Toorik', 'Lisapikkus alguses', 'Lisapikkus lõpus']) {
    assert.ok(result.html.includes('<dt>' + field + '</dt>'), field);
  }
  assert.match(result.html, /45° · sügavus 0–60 mm/);
  assert.match(result.html, /90° · sügavus 60–100 mm/);
  assert.match(result.html, /Liide S2 · sisenurk 90°/);
  assert.match(result.html, /Tagakülje nihe/);
});

test('desktop and mobile present panels in contour order without mutating assembly order', () => {
  const project = state(undefined, [panel('last', 3, 800), panel('third', 2, 2200), panel('second-b', 1, 300, 80, 500), panel('first', 0, 2200), panel('second-a', 1, 300, 80, 0)]);
  const before = project.strips.map(p => p.id);
  const desktop = Sheet.render(project), mobile = Sheet.screen(project);
  const expected = ['first', 'second-a', 'second-b', 'third', 'last'];
  assert.equal(desktop.valid, true);
  assert.equal(mobile.valid, true);
  assert.deepEqual([...desktop.svg.matchAll(/data-panel-id="([^"]+)"/g)].map(m => m[1]), expected);
  assert.deepEqual([...mobile.html.matchAll(/data-mobile-panel="([^"]+)"/g)].map(m => m[1]), expected);
  assert.deepEqual(project.strips.map(p => p.id), before);
  assert.deepEqual(D.build(project).panels.map(p => p.id), before);
});

test('a hole inside the top outline but crossing the 45° underside is rejected in every drawing view', () => {
  const hole = { type: 'circle', x: 500, y: 15, diameter: 10 };
  const project = state(undefined, [panel('a', 0, 2200)], [hole]);
  assert.equal(G.validateHoles(project.points, project.holes).valid, true);
  const spec = D.build(project);
  assert.equal(Math.min(...spec.undersidePoints.map(p => p.y)), 20);
  for (const result of [Sheet.render(project), Sheet.screen(project)]) {
    assert.equal(result.valid, false);
    assert.ok(result.errors.some(e => e.code === 'HOLE_INTERSECTS_MITER'));
    assert.match(result.svg || result.html, /Ava ulatub kaldliite sisse/);
  }
  assert.equal(Sheet.render(state(undefined, [], [hole])).valid, true, 'The same hole is valid without the bevel.');
});

test('mobile text labels are escaped and its plan fits without a wide clipped SVG', () => {
  const result = Sheet.screen(state(), { name: '<img src=x onerror=alert(1)>', sourceLabel: '<script>test</script>' });
  assert.equal(result.valid, true);
  assert.ok(!result.html.includes('<img'));
  assert.ok(!result.html.includes('<script>'));
  assert.match(result.html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  const compact = result.html.match(/<svg[\s\S]*?<\/svg>/)[0];
  for (const match of compact.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"/g)) {
    assert.ok(Number(match[1]) >= 0 && Number(match[1]) <= 400);
    assert.ok(Number(match[2]) >= 0 && Number(match[2]) <= 320);
  }
});

const polygonPoints = (svg, attribute) => {
  const polygon = [...svg.matchAll(/<polygon[^>]+>/g)].find(match => match[0].includes(attribute))[0];
  return polygon.match(/points="([^"]+)"/)[1].split(' ').map(pair => pair.split(',').map(Number));
};
const near = (a,b) => assert.ok(Math.abs(a-b)<0.0002, `${a} should equal ${b}`);

test('every side has its own plan and transverse section in desktop, mobile and export figures', () => {
  const project = state(undefined, [panel('a',0,2200),panel('b',1,800,60),panel('c',2,800,100,100)]);
  const exported=Sheet.render(project),mobile=Sheet.screen(project);
  assert.equal(exported.valid,true);
  for (const view of ['elevation','piece-plan','piece-section']) {
    assert.equal(tags(exported.svg,`data-view="${view}"`).length,3);
    assert.equal(tags(mobile.html,`data-view="${view}"`).length,3);
  }
  for (const [id,figures] of Object.entries(exported.figures.panels)) {
    assert.deepEqual(Object.keys(figures),['elevation','plan','section']);
    for (const svg of Object.values(figures)) {
      assert.match(svg,/width="300"/,'Mobile figures use a narrow viewport to preserve type size.');
      assert.ok(svg.includes(`data-piece="${id}"`));
      assert.ok(!/\b(?:NaN|Infinity|undefined)\b/.test(svg));
      for (const match of svg.matchAll(/<text x="([\d.-]+)" y="([\d.-]+)"/g)) {
        assert.ok(Number(match[1])>=0&&Number(match[1])<=300);
        assert.ok(Number(match[2])>=0&&Number(match[2])<=250);
      }
    }
  }
});

test('long piece plans preserve true miter angles with a labelled break and nominal length dimension', () => {
  const project=state(undefined,[panel('a',0,2200),panel('b',1,800)]);
  const svg=Sheet.render(project).figures.panels.a.plan;
  assert.match(svg,/data-longitudinal-break="true"/);
  assert.match(svg,/Keskmine osa katkestatud/);
  assert.match(svg,/>2200<\/text>/);
  assert.match(svg,/>t 20<\/text>/);
  const lines=[...svg.matchAll(/<line x1="([\d.-]+)" y1="([\d.-]+)" x2="([\d.-]+)" y2="([\d.-]+)" class="ds-free"/g)].map(m=>m.slice(1).map(Number));
  const diagonal=lines.find(([x1,y1,x2,y2])=>Math.abs(x2-x1)>1&&Math.abs(y2-y1)>1);
  assert.ok(diagonal);
  near(Math.abs(diagonal[2]-diagonal[0]),Math.abs(diagonal[3]-diagonal[1]));
  assert.match(Sheet.render(project).figures.panels.a.elevation,/data-section-at="1100"/,'A–A station remains on the unbroken elevation.');
});

test('individual sections use actual thickness, clipped widths and stepped geometry without distortion', () => {
  const project=state(undefined,[panel('a',0,2200,100)]);project.slabs.nero.thickness=30;
  const ordinary=Sheet.render(project).figures.panels.a.section,points=polygonPoints(ordinary,'data-section-outline');
  near(points[1][0]-points[0][0],points[1][1]-points[0][1]);
  assert.match(ordinary,/data-section-width="30"/);
  const short=state(undefined,[panel('short',0,30),panel('mate',3,800)]);
  const clipped=Sheet.render(short).figures.panels.short.section;
  assert.match(clipped,/data-section-at="15" data-section-width="15"/);
  assert.match(clipped,/Lõike laius 15 · plaadi t 20/);
  const stepped=state(undefined,[panel('short',0,30,100),panel('mate',3,800,60)]);
  const stepPoints=polygonPoints(Sheet.render(stepped).figures.panels.short.section,'data-section-outline');
  assert.equal(stepPoints.length,6);
  assert.equal(stepPoints[2][1],stepPoints[3][1]);
  assert.ok(stepPoints[3][0]>stepPoints[2][0]);
  const triangle=state(undefined,[panel('triangle',0,2200,20)]);
  assert.equal(polygonPoints(Sheet.render(triangle).figures.panels.triangle.section,'data-section-outline').length,3);
});

test('front and top projections both retain outward concave and scarf stock extensions', () => {
  for (const project of [state(G.lShapePoints(1000,800,400,400),[panel('a',2,600),panel('b',3,400)]),
    state(undefined,[panel('a',0,400),panel('b',0,600,80,400)])]) {
    const figures=Sheet.render(project).figures.panels.a;
    const points=polygonPoints(figures.elevation,'data-elevation-outline');
    const top=points.filter(p=>Math.abs(p[1]-Math.min(...points.map(p=>p[1])))<.0002);
    const overallWidth=Math.max(...points.map(p=>p[0]))-Math.min(...points.map(p=>p[0]));
    const nominalWidth=Math.max(...top.map(p=>p[0]))-Math.min(...top.map(p=>p[0]));
    assert.ok(overallWidth>nominalWidth,'Outward end material is visible beyond the nominal front face.');
    assert.match(figures.plan,/45°/);
  }
});
