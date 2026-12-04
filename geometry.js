(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SurfaceGeometry = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // All geometry is in millimetres. Polygons omit the repeated closing vertex.
  const EPS = 1e-7;
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  const pointOK = p => p && finite(p.x) && finite(p.y);
  const issue = (code, message, detail = {}) => ({ code, message, ...detail });
  const distance = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  function number(value, name, minimum = 0, strict = false) {
    if (!finite(value) || (strict ? value <= minimum : value < minimum)) {
      throw new RangeError(name + (strict ? ' peab olema positiivne arv.' : ' peab olema mittenegatiivne arv.'));
    }
    return value;
  }
  function pointsOK(points) {
    if (!Array.isArray(points) || points.some(p => !pointOK(p))) throw new RangeError('Kontuuri punktid peavad sisaldama lõplikke X- ja Y-arve.');
  }
  function rectanglePoints(width, depth) {
    number(width, 'Laius', 0, true); number(depth, 'Sügavus', 0, true);
    return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: depth }, { x: 0, y: depth }];
  }
  function lShapePoints(width, depth, armX, armY) {
    number(width, 'Laius', 0, true); number(depth, 'Sügavus', 0, true);
    number(armX, 'Püstharu laius', 0, true); number(armY, 'Rõhtharu sügavus', 0, true);
    if (armX >= width || armY >= depth) throw new RangeError('L-kuju haru peab olema vastavast välismõõdust väiksem.');
    return [{ x: 0, y: 0 }, { x: width, y: 0 }, { x: width, y: armY }, { x: armX, y: armY }, { x: armX, y: depth }, { x: 0, y: depth }];
  }
  function bounds(points) {
    pointsOK(points);
    if (!points.length) return { minX: 0, minY: 0, maxX: 0, maxY: 0, width: 0, height: 0, empty: true };
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of points) { minX = Math.min(minX, p.x); minY = Math.min(minY, p.y); maxX = Math.max(maxX, p.x); maxY = Math.max(maxY, p.y); }
    return { minX, minY, maxX, maxY, width: maxX - minX, height: maxY - minY, empty: false };
  }
  function signedArea(points) {
    pointsOK(points);
    if (points.length < 3) return 0;
    // Translation before summation avoids cancellation for large world coordinates.
    const o = points[0]; let sum = 0;
    for (let i = 1; i < points.length - 1; i++) {
      sum += (points[i].x - o.x) * (points[i + 1].y - o.y) - (points[i + 1].x - o.x) * (points[i].y - o.y);
    }
    return sum / 2;
  }
  const area = points => Math.abs(signedArea(points));
  function perimeter(points) {
    pointsOK(points); if (points.length < 2) return 0;
    return points.reduce((sum, p, i) => sum + distance(p, points[(i + 1) % points.length]), 0);
  }
  function edgeLength(points, index) {
    pointsOK(points);
    if (!Number.isInteger(index) || index < 0 || index >= points.length) throw new RangeError('Serva indeks ei ole kehtiv.');
    return distance(points[index], points[(index + 1) % points.length]);
  }
  function orientation(a, b, c) {
    const cross = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    const tolerance = EPS * Math.max(1, distance(a, b), distance(a, c));
    return Math.abs(cross) <= tolerance ? 0 : (cross > 0 ? 1 : -1);
  }
  function pointOnSegment(p, a, b) {
    return orientation(a, b, p) === 0 && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS;
  }
  function segmentsIntersect(a, b, c, d) {
    const o1 = orientation(a, b, c), o2 = orientation(a, b, d), o3 = orientation(c, d, a), o4 = orientation(c, d, b);
    if (o1 * o2 < 0 && o3 * o4 < 0) return true;
    return (o1 === 0 && pointOnSegment(c, a, b)) || (o2 === 0 && pointOnSegment(d, a, b)) || (o3 === 0 && pointOnSegment(a, c, d)) || (o4 === 0 && pointOnSegment(b, c, d));
  }
  function validatePolygon(points) {
    const errors = [];
    if (!Array.isArray(points) || points.length < 3) return { valid: false, errors: [issue('TOO_FEW_POINTS', 'Kontuur vajab vähemalt kolme punkti.')], areaMm2: null, perimeterMm: null, bounds: null };
    if (points.some(p => !pointOK(p))) return { valid: false, errors: [issue('INVALID_POINT', 'Kõik koordinaadid peavad olema lõplikud arvud.')], areaMm2: null, perimeterMm: null, bounds: null };
    const n = points.length;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) if (distance(points[i], points[j]) <= EPS) errors.push(issue('DUPLICATE_POINT', 'Kontuuris on korduv punkt.', { vertices: [i, j] }));
      const a = points[(i + n - 1) % n], b = points[i], c = points[(i + 1) % n];
      if (orientation(a, b, c) === 0 && (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y) > EPS * EPS) errors.push(issue('ADJACENT_OVERLAP', 'Kõrvutised servad kattuvad.', { vertex: i }));
      for (let j = i + 1; j < n; j++) {
        if (j === i + 1 || (i === 0 && j === n - 1)) continue;
        if (segmentsIntersect(points[i], points[(i + 1) % n], points[j], points[(j + 1) % n])) errors.push(issue('SELF_INTERSECTION', 'Kontuuri servad ristuvad või puudutavad üksteist.', { edges: [i, j] }));
      }
    }
    const areaMm2 = area(points), perimeterMm = perimeter(points), b = bounds(points);
    if (!finite(areaMm2) || !finite(perimeterMm) || !finite(b.width) || !finite(b.height)) errors.push(issue('NUMERIC_OVERFLOW', 'Koordinaadid on arvutamiseks liiga suured.'));
    else if (areaMm2 <= EPS * EPS) errors.push(issue('ZERO_AREA', 'Kontuuril puudub pindala.'));
    return { valid: errors.length === 0, errors, areaMm2: finite(areaMm2) ? areaMm2 : null, areaM2: finite(areaMm2) ? areaMm2 / 1e6 : null, perimeterMm: finite(perimeterMm) ? perimeterMm : null, bounds: b };
  }
  function pointInPolygon(p, polygon, includeBoundary = true) {
    if (!pointOK(p) || !Array.isArray(polygon) || polygon.length < 3 || polygon.some(v => !pointOK(v))) return false;
    let inside = false;
    for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
      const a = polygon[j], b = polygon[i];
      if (pointOnSegment(p, a, b)) return includeBoundary;
      if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }
  // Contact counts as intersection, so a zero-width kerf is never silently accepted.
  function polygonsOverlap(a, b) {
    pointsOK(a); pointsOK(b); if (a.length < 3 || b.length < 3) return false;
    for (let i = 0; i < a.length; i++) for (let j = 0; j < b.length; j++) if (segmentsIntersect(a[i], a[(i + 1) % a.length], b[j], b[(j + 1) % b.length])) return true;
    return pointInPolygon(a[0], b) || pointInPolygon(b[0], a);
  }
  function rectHolePoints(hole) {
    if (!hole || !finite(hole.x) || !finite(hole.y)) throw new RangeError('Ava asukoht peab olema arv.');
    const points = rectanglePoints(hole.width, hole.height).map(p => ({ x: p.x + hole.x, y: p.y + hole.y }));
    if (points.some(p => !pointOK(p)) || !finite(hole.width * hole.height)) throw new RangeError('Ava mõõdud on arvutamiseks liiga suured.');
    return points;
  }
  function holeType(hole) {
    const type = hole && (hole.type == null ? 'rect' : hole.type);
    if (type !== 'rect' && type !== 'circle') throw new RangeError('Ava tüüp peab olema ristkülik või ring.');
    return type;
  }
  function circleRadius(hole) {
    if (!hole || !finite(hole.x) || !finite(hole.y)) throw new RangeError('Ava keskpunkt peab sisaldama lõplikke arve.');
    number(hole.diameter, 'Ava läbimõõt', 0, true);
    const r = hole.diameter / 2;
    if (!finite(Math.PI * r * r) || !finite(Math.PI * hole.diameter) || !finite(hole.x + r) || !finite(hole.x - r) || !finite(hole.y + r) || !finite(hole.y - r)) throw new RangeError('Ava mõõdud on arvutamiseks liiga suured.');
    return r;
  }
  function holePoints(hole) {
    if (holeType(hole) === 'rect') return rectHolePoints(hole);
    const r = circleRadius(hole);
    // Tessellation is only for rendering. Measurements and validation stay analytic.
    return Array.from({ length: 64 }, (_, i) => { const a = i * Math.PI * 2 / 64; return { x: hole.x + Math.cos(a) * r, y: hole.y + Math.sin(a) * r }; });
  }
  function holeArea(hole) {
    if (holeType(hole) === 'circle') { const r = circleRadius(hole); return Math.PI * r * r; }
    rectHolePoints(hole); return hole.width * hole.height;
  }
  function holePerimeter(hole) {
    if (holeType(hole) === 'circle') { circleRadius(hole); return Math.PI * hole.diameter; }
    rectHolePoints(hole);
    const length = 2 * (hole.width + hole.height);
    if (!finite(length)) throw new RangeError('Ava mõõdud on arvutamiseks liiga suured.');
    return length;
  }
  function pointSegmentDistance(p, a, b) {
    const length = distance(a, b);
    if (length <= EPS) return distance(p, a);
    const ux = (b.x - a.x) / length, uy = (b.y - a.y) / length;
    const along = Math.max(0, Math.min(length, (p.x - a.x) * ux + (p.y - a.y) * uy));
    return distance(p, { x: a.x + ux * along, y: a.y + uy * along });
  }
  function validateHole(outer, hole) {
    const outerCheck = validatePolygon(outer);
    if (!outerCheck.valid) return { valid: false, errors: [issue('INVALID_OUTER', 'Kõigepealt paranda väliskontuur.')], points: null, areaMm2: null };
    let points, type, areaMm2, perimeterMm;
    try { type = holeType(hole); points = holePoints(hole); areaMm2 = holeArea(hole); perimeterMm = holePerimeter(hole); } catch (e) { return { valid: false, errors: [issue('INVALID_HOLE', e.message)], points: null, areaMm2: null, perimeterMm: null }; }
    const errors = [];
    let contact = false;
    if (type === 'circle') {
      const center = { x: hole.x, y: hole.y }, r = hole.diameter / 2;
      if (!pointInPolygon(center, outer, false)) errors.push(issue('HOLE_OUTSIDE', 'Ava peab jääma täielikult tasapinna sisse.'));
      for (let i = 0; i < outer.length; i++) if (pointSegmentDistance(center, outer[i], outer[(i + 1) % outer.length]) <= r + EPS) contact = true;
    } else {
      if (points.some(p => !pointInPolygon(p, outer, false))) errors.push(issue('HOLE_OUTSIDE', 'Ava peab jääma täielikult tasapinna sisse.'));
      for (let i = 0; i < outer.length; i++) for (let j = 0; j < 4; j++) if (segmentsIntersect(outer[i], outer[(i + 1) % outer.length], points[j], points[(j + 1) % 4])) contact = true;
    }
    if (contact) errors.push(issue('HOLE_CROSSES_EDGE', 'Ava ei tohi puutuda ega ületada välisserva.'));
    return { valid: errors.length === 0, errors, points, areaMm2, areaM2: areaMm2 / 1e6, perimeterMm, type };
  }
  function validateRectHole(outer, hole) { return validateHole(outer, hole ? { ...hole, type: 'rect' } : hole); }
  function holesTouchOrOverlap(a, b) {
    const ta = holeType(a), tb = holeType(b);
    if (ta === 'circle' && tb === 'circle') return distance(a, b) <= (a.diameter + b.diameter) / 2 + EPS;
    if (ta === 'rect' && tb === 'rect') return polygonsOverlap(rectHolePoints(a), rectHolePoints(b));
    const circle = ta === 'circle' ? a : b, rect = ta === 'rect' ? a : b;
    const closest = { x: Math.max(rect.x, Math.min(circle.x, rect.x + rect.width)), y: Math.max(rect.y, Math.min(circle.y, rect.y + rect.height)) };
    return distance(circle, closest) <= circle.diameter / 2 + EPS;
  }
  function validateHoles(outer, holes) {
    if (!Array.isArray(holes)) return { valid: false, errors: [issue('INVALID_HOLES', 'Avad peavad olema loendina.')], holes: [], areaMm2: null, areaM2: null, perimeterMm: null, cutoutCount: null };
    const outerCheck = validatePolygon(outer);
    if (!outerCheck.valid) return { valid: false, errors: [issue('INVALID_OUTER', 'Kõigepealt paranda väliskontuur.')], holes: [], areaMm2: null, areaM2: null, perimeterMm: null, cutoutCount: null };
    const checks = holes.map(h => validateHole(outer, h)), errors = [];
    checks.forEach((c, i) => c.errors.forEach(e => errors.push({ ...e, holeIndex: i, holeId: holes[i] && holes[i].id })));
    for (let i = 0; i < holes.length; i++) for (let j = i + 1; j < holes.length; j++) {
      if (checks[i].valid && checks[j].valid && holesTouchOrOverlap(holes[i], holes[j])) errors.push(issue('HOLES_OVERLAP', 'Avad ei tohi kattuda ega üksteist puudutada.', { holeIndices: [i, j] }));
    }
    const areaMm2 = checks.every(c => finite(c.areaMm2)) ? checks.reduce((sum, c) => sum + c.areaMm2, 0) : null;
    const perimeterMm = checks.every(c => finite(c.perimeterMm)) ? checks.reduce((sum, c) => sum + c.perimeterMm, 0) : null;
    if ((areaMm2 != null && !finite(areaMm2)) || (perimeterMm != null && !finite(perimeterMm))) errors.push(issue('NUMERIC_OVERFLOW', 'Avade kogus on arvutamiseks liiga suur.'));
    return { valid: errors.length === 0, errors, holes: checks, areaMm2: finite(areaMm2) ? areaMm2 : null, areaM2: finite(areaMm2) ? areaMm2 / 1e6 : null, perimeterMm: finite(perimeterMm) ? perimeterMm : null, cutoutCount: holes.length };
  }
  function normalizePoints(points) {
    const b = bounds(points); return points.map(p => ({ x: p.x - b.minX, y: p.y - b.minY }));
  }
  function scaleToBounds(points, width, height) {
    number(width, 'Laius', 0, true); number(height, 'Sügavus', 0, true);
    const b = bounds(points);
    if (b.width <= EPS || b.height <= EPS) throw new RangeError('Kontuur peab ulatuma mõlemas suunas.');
    return points.map(p => ({ x: (p.x - b.minX) * width / b.width, y: (p.y - b.minY) * height / b.height }));
  }
  function placementOK(placement) {
    if (!placement || !finite(placement.x) || !finite(placement.y) || !finite(placement.angle)) throw new RangeError('Paigutuse X, Y ja pöördenurk peavad olema arvud.');
  }
  function transformPoint(p, placement) {
    if (!pointOK(p)) throw new RangeError('Punkti koordinaadid peavad olema arvud.');
    placementOK(placement);
    const a = (placement.angle % 360) * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
    const result = { x: co * p.x - si * p.y + placement.x, y: si * p.x + co * p.y + placement.y };
    if (!pointOK(result)) throw new RangeError('Paigutuse väärtused on arvutamiseks liiga suured.');
    return result;
  }
  function transformPoints(points, placement) { pointsOK(points); placementOK(placement); return points.map(p => transformPoint(p, placement)); }
  function inverseTransformPoint(p, placement) {
    if (!pointOK(p)) throw new RangeError('Punkti koordinaadid peavad olema arvud.');
    placementOK(placement);
    return transformPoint({ x: p.x - placement.x, y: p.y - placement.y }, { x: 0, y: 0, angle: -placement.angle });
  }
  function slabOK(slab) {
    if (!slab) throw new RangeError('Sisesta plaadi mõõdud.');
    number(slab.width, 'Plaadi laius', 0, true); number(slab.height, 'Plaadi kõrgus', 0, true);
    const margin = slab.margin == null ? 0 : number(slab.margin, 'Servavaru');
    if (margin * 2 >= Math.min(slab.width, slab.height)) throw new RangeError('Servavaru jätab plaadile liiga vähe kasutatavat pinda.');
    return margin;
  }
  function validatePlacement(points, placement, slab) {
    const poly = validatePolygon(points);
    if (!poly.valid) return { valid: false, errors: [issue('INVALID_PART', 'Detaili kontuur ei ole kehtiv.')], points: null, bounds: null };
    let transformed, margin;
    try { margin = slabOK(slab); transformed = transformPoints(points, placement); } catch (e) { return { valid: false, errors: [issue('INVALID_PLACEMENT', e.message)], points: null, bounds: null }; }
    const b = bounds(transformed);
    const inside = b.minX >= margin - EPS && b.minY >= margin - EPS && b.maxX <= slab.width - margin + EPS && b.maxY <= slab.height - margin + EPS;
    return { valid: inside, errors: inside ? [] : [issue('OUTSIDE_SLAB', 'Detail ulatub plaadi kasutatavast piirist välja.')], points: transformed, bounds: b, inside };
  }
  function pointToUV(point, placement, slab, flipY = true) {
    slabOK(slab); const p = transformPoint(point, placement);
    return { u: p.x / slab.width, v: flipY ? 1 - p.y / slab.height : p.y / slab.height };
  }
  function validatePanel(outer, panel) {
    const p = validatePolygon(outer), errors = [];
    if (!p.valid) return { valid: false, errors: [issue('INVALID_OUTER', 'Kõigepealt paranda väliskontuur.')], edgeLength: null, areaMm2: null };
    if (!panel || !Number.isInteger(panel.edgeIndex) || panel.edgeIndex < 0 || panel.edgeIndex >= outer.length) return { valid: false, errors: [issue('INVALID_EDGE', 'Vali olemasolev kontuuriserv.')], edgeLength: null, areaMm2: null };
    for (const key of ['offset', 'length', 'drop']) if (!finite(panel[key]) || (key === 'offset' ? panel[key] < 0 : panel[key] <= 0)) errors.push(issue('INVALID_PANEL_DIMENSION', 'Serva pikkus ja sügavus peavad olema positiivsed; alguskaugus vähemalt null.', { field: key }));
    if (panel.thickness != null && (!finite(panel.thickness) || panel.thickness <= 0)) errors.push(issue('INVALID_THICKNESS', 'Paksus peab olema positiivne arv.'));
    const length = edgeLength(outer, panel.edgeIndex);
    if (finite(panel.offset) && finite(panel.length) && panel.offset + panel.length > length + EPS) errors.push(issue('PANEL_TOO_LONG', 'Serva pikkus ja alguskaugus ületavad valitud külje pikkust.'));
    const areaMm2 = finite(panel.length) && finite(panel.drop) && finite(panel.length * panel.drop) ? panel.length * panel.drop : null;
    if (finite(panel.length) && finite(panel.drop) && areaMm2 == null) errors.push(issue('NUMERIC_OVERFLOW', 'Serva mõõdud on arvutamiseks liiga suured.'));
    return { valid: errors.length === 0, errors, edgeLength: length, areaMm2, areaM2: areaMm2 == null ? null : areaMm2 / 1e6 };
  }
  function panelAssemblyPoint(outer, panel, point) {
    const check = validatePanel(outer, panel);
    if (!check.valid) throw new RangeError(check.errors[0].message);
    if (!pointOK(point)) throw new RangeError('Punkti koordinaadid peavad olema arvud.');
    const a = outer[panel.edgeIndex], b = outer[(panel.edgeIndex + 1) % outer.length], t = (panel.offset + point.x) / check.edgeLength;
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: -point.y };
  }
  function panelJoints(outer, panels = []) {
    const fail = (code, message) => { const error = new RangeError(message); error.code = code; throw error; };
    const check = validatePolygon(outer);
    if (!check.valid) fail('INVALID_OUTER', 'Kõigepealt paranda väliskontuur.');
    if (!Array.isArray(panels)) fail('INVALID_PANELS', 'Servad peavad olema loendina.');
    const ends = panels.map((panel, panelIndex) => {
      const valid = validatePanel(outer, panel);
      if (!valid.valid) fail(valid.errors[0].code, valid.errors[0].message);
      const a = outer[panel.edgeIndex], b = outer[(panel.edgeIndex + 1) % outer.length];
      const direction = {x:(b.x-a.x)/valid.edgeLength, y:(b.y-a.y)/valid.edgeLength};
      const at = along => ({x:a.x+direction.x*along, y:a.y+direction.y*along});
      return [
        {panelIndex, end:'start', point:at(panel.offset), direction, ray:direction},
        {panelIndex, end:'end', point:at(panel.offset+panel.length), direction, ray:{x:-direction.x,y:-direction.y}}
      ];
    });
    const joints = [], usedEnds = new Set();
    for (let i=0; i<panels.length; i++) for (let j=i+1; j<panels.length; j++) {
      const a = panels[i], b = panels[j];
      if (a.edgeIndex === b.edgeIndex && Math.min(a.offset+a.length,b.offset+b.length)-Math.max(a.offset,b.offset)>EPS) fail('PANELS_OVERLAP', 'Kaks serva kattuvad samal küljel.');
      const contacts = [];
      for (const ae of ends[i]) for (const be of ends[j]) if (distance(ae.point,be.point)<=EPS) contacts.push([ae,be]);
      if (contacts.length>1) fail('AMBIGUOUS_PANEL_JOINT', 'Servade otste ühendus ei ole üheselt määratav.');
      if (!contacts.length) continue;
      const [ae,be] = contacts[0], aKey = i+':'+ae.end, bKey = j+':'+be.end;
      if (ae.end===be.end || usedEnds.has(aKey) || usedEnds.has(bKey)) fail('AMBIGUOUS_PANEL_JOINT', 'Ühe serva otsaga ei saa ühendada mitut serva.');
      usedEnds.add(aKey); usedEnds.add(bKey);
      const incoming = ae.end==='end'?ae.direction:be.direction, outgoing = ae.end==='start'?ae.direction:be.direction;
      const cross = incoming.x*outgoing.y-incoming.y*outgoing.x, dot = incoming.x*outgoing.x+incoming.y*outgoing.y;
      const seam = Math.abs(cross)<=EPS && dot>0;
      const turnDeg = seam?0:Math.atan2(cross,dot)*180/Math.PI;
      const rayDot = Math.max(-1,Math.min(1,ae.ray.x*be.ray.x+ae.ray.y*be.ray.y));
      // Bevel is measured away from a square cut. Collinear ends use a 45° scarf.
      joints.push({aIndex:i,bIndex:j,aEnd:ae.end,bEnd:be.end,
        point:{x:ae.point.x+(be.point.x-ae.point.x)/2,y:ae.point.y+(be.point.y-ae.point.y)/2},
        heightMm:Math.min(a.drop,b.drop),turnDeg,angleDeg:seam?180:Math.acos(rayDot)*180/Math.PI,
        bevelDeg:seam?45:Math.abs(turnDeg)/2,kind:seam?'seam':'corner'});
    }
    return joints;
  }
  function fabricationQuantities(outer, panels = [], holes = []) {
    const invalid = errors => ({ valid: false, errors, outerCutM: null, cutoutCutM: null, stripCutM: null, totalContourM: null, straightCutM: null, miterCutM: null, miterJointM: null, topMiterJointM: null, sideMiterJointM: null, sideJointCount: null, sideJoints: [], glueLengthM: null, autoCutCount: null, cutoutCount: null, topAreaM2: null, stripAreaM2: null, netAreaM2: null });
    const check = validatePolygon(outer);
    if (!check.valid) return invalid(check.errors);
    if (!Array.isArray(panels)) return invalid([issue('INVALID_PANELS', 'Servad peavad olema loendina.')]);
    const errors = [], holeCheck = validateHoles(outer, holes);
    errors.push(...holeCheck.errors);
    panels.forEach((p, i) => validatePanel(outer, p).errors.forEach(e => errors.push({ ...e, panelIndex: i, panelId: p && p.id })));
    for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) {
      const a = panels[i], b = panels[j];
      if (a && b && a.edgeIndex === b.edgeIndex && Math.min(a.offset + a.length, b.offset + b.length) - Math.max(a.offset, b.offset) > EPS) errors.push(issue('PANELS_OVERLAP', 'Kaks serva kattuvad samal küljel.', { panelIndices: [i, j] }));
    }
    if (errors.length) return invalid(errors);
    let sideJoints;
    try { sideJoints = panelJoints(outer, panels); } catch (error) { return invalid([issue(error.code || 'INVALID_PANEL_JOINT', error.message)]); }
    const segments = [];
    for (let edge = 0; edge < outer.length; edge++) {
      const a = outer[edge], b = outer[(edge + 1) % outer.length], len = distance(a, b), strips = panels.filter(p => p.edgeIndex === edge);
      const positions = [0, len, ...strips.flatMap(p => [p.offset, p.offset + p.length])].map(v => Math.max(0, Math.min(len, v))).sort((a, b) => a - b);
      const split = positions.filter((v, i) => i === 0 || v - positions[i - 1] > EPS);
      const at = v => ({ x: a.x + (b.x - a.x) * v / len, y: a.y + (b.y - a.y) * v / len });
      for (let i = 0; i < split.length - 1; i++) {
        const mid = (split[i] + split[i + 1]) / 2;
        segments.push({ a: at(split[i]), b: at(split[i + 1]), kind: strips.some(p => mid >= p.offset - EPS && mid <= p.offset + p.length + EPS) ? 'miter' : 'straight' });
      }
    }
    const canJoin = (a, b) => a.kind === b.kind && distance(a.b, b.a) <= EPS && orientation(a.a, a.b, b.b) === 0 && (a.b.x - a.a.x) * (b.b.x - b.a.x) + (a.b.y - a.a.y) * (b.b.y - b.a.y) > 0;
    const merged = [];
    for (const segment of segments) {
      const last = merged[merged.length - 1];
      if (last && canJoin(last, segment)) last.b = segment.b;
      else merged.push({ ...segment });
    }
    if (merged.length > 1 && canJoin(merged[merged.length - 1], merged[0])) { merged[0].a = merged[merged.length - 1].a; merged.pop(); }
    const outerCutM = perimeter(outer) / 1000, cutoutCutM = holeCheck.perimeterMm / 1000;
    const stripCutM = panels.reduce((sum, p) => sum + 2 * (p.length + p.drop) / 1000, 0);
    const topMiterJointM = panels.reduce((sum, p) => sum + p.length / 1000, 0);
    const sideMiterJointM = sideJoints.reduce((sum, joint) => sum + joint.heightMm / 1000, 0);
    const miterJointM = topMiterJointM + sideMiterJointM, miterCutM = 2 * miterJointM;
    const totalContourM = outerCutM + cutoutCutM + stripCutM, straightCutM = Math.max(0, totalContourM - miterCutM);
    const cutoutCutCount = holes.reduce((sum, h) => sum + (holeType(h) === 'circle' ? 1 : 4), 0);
    let fullMiterEnds = 0, partialMiterEnds = 0;
    for (const joint of sideJoints) for (const index of [joint.aIndex,joint.bIndex]) {
      if (panels[index].drop-joint.heightMm>EPS) partialMiterEnds++;
      else fullMiterEnds++;
    }
    const miterCutCount = merged.filter(s => s.kind === 'miter').length + panels.length + sideJoints.length * 2;
    const straightCutCount = merged.filter(s => s.kind === 'straight').length + panels.length * 3 - fullMiterEnds + cutoutCutCount;
    const stripCutCount = panels.length * 4 + partialMiterEnds;
    const outerAreaM2 = area(outer) / 1e6, holeAreaM2 = holeCheck.areaM2, topAreaM2 = outerAreaM2 - holeAreaM2;
    const stripAreaM2 = panels.reduce((sum, p) => sum + p.length * p.drop / 1e6, 0);
    const values = { outerCutM, cutoutCutM, stripCutM, totalContourM, straightCutM, miterCutM, miterJointM, topMiterJointM, sideMiterJointM, sideJointCount:sideJoints.length, glueLengthM: miterJointM, autoCutCount: straightCutCount + miterCutCount, outerCutCount: merged.length, stripCutCount, cutoutCutCount, straightCutCount, miterCutCount, cutoutCount: holes.length, outerAreaM2, holeAreaM2, topAreaM2, stripAreaM2, netAreaM2: topAreaM2 + stripAreaM2 };
    if (Object.values(values).some(v => !finite(v))) return invalid([issue('NUMERIC_OVERFLOW', 'Geomeetria kogused on arvutamiseks liiga suured.')]);
    return { valid: true, errors: [], ...values, sideJoints, cutCountIsEstimate: true, includesStripCornerJoints: true };
  }
  function calculateCost(input) {
    const p = input || {}, errors = [];
    const get = (key, fallback, positive = false) => {
      const v = p[key] == null ? fallback : p[key];
      if (!finite(v) || (positive ? v <= 0 : v < 0)) errors.push(issue('INVALID_COST_INPUT', key + ' peab olema ' + (positive ? 'positiivne' : 'mittenegatiivne') + ' arv.', { field: key }));
      return v;
    };
    const slabWidth = get('slabWidth', null, true), slabHeight = get('slabHeight', null, true), slabPrice = get('slabPrice', null);
    const quantity = get('quantity', 1, true);
    if (finite(quantity) && !Number.isInteger(quantity)) errors.push(issue('INVALID_QUANTITY', 'Plaatide arv peab olema täisarv.', { field: 'quantity' }));
    const netAreaM2 = get('netAreaM2', p.netArea == null ? null : p.netArea);
    const finishedEdgeM = get('finishedEdgeM', 0), edgeRate = get('edgeRate', 0), cutoutCount = get('cutoutCount', 0), cutoutUnitCost = get('cutoutUnitCost', 0);
    const miterLengthM = get('miterLengthM', 0), miterRate = get('miterRate', 0), otherCost = get('otherCost', 0), vatRate = get('vatRate', 0);
    const profitMargin = get('profitMargin', 0);
    const straightCutM = get('straightCutM', 0), cutRate = get('cutRate', 0), cutCount = get('cutCount', 0), cutSetupRate = get('cutSetupRate', 0);
    const miterCutM = get('miterCutM', 0), miterCutRate = get('miterCutRate', 0), glueLengthM = get('glueLengthM', 0), glueRate = get('glueRate', 0);
    // Hole contour length is already included in straightCutM. This optional rate
    // is an ADDITIONAL hole-specific operation; do not use it as the basic cut rate.
    const cutoutCutM = get('cutoutCutM', 0), cutoutRate = get('cutoutRate', 0);
    const remnantEnabled = p.remnantEnabled == null ? false : p.remnantEnabled;
    if (typeof remnantEnabled !== 'boolean') errors.push(issue('INVALID_REMNANT_FLAG', 'Jäägi arvestuse valik peab olema tõeväärtus.', { field: 'remnantEnabled' }));
    const remnantAreaM2 = get('remnantAreaM2', 0), remnantRate = get('remnantRate', 0);
    const remnantMaxAreaM2 = p.remnantMaxAreaM2 == null ? null : get('remnantMaxAreaM2', null);
    if (finite(cutoutCount) && !Number.isInteger(cutoutCount)) errors.push(issue('INVALID_CUTOUT_COUNT', 'Avade arv peab olema täisarv.', { field: 'cutoutCount' }));
    if (finite(cutCount) && !Number.isInteger(cutCount)) errors.push(issue('INVALID_CUT_COUNT', 'Lõigete arv peab olema täisarv.', { field: 'cutCount' }));
    if (finite(vatRate) && vatRate > 100) errors.push(issue('INVALID_TAX_RATE', 'Sisestatud maksumäär peab olema vahemikus 0–100%.', { field: 'vatRate' }));
    if (finite(profitMargin) && profitMargin >= 100) errors.push(issue('INVALID_MARGIN_RATE', 'Kasumimarginaal peab olema vähemalt 0% ja alla 100%.', { field: 'profitMargin' }));
    const priceMode = p.priceMode == null ? 'slab' : p.priceMode;
    if (!['slab', 'm2'].includes(priceMode)) errors.push(issue('INVALID_PRICE_MODE', 'Vali plaadi- või ruutmeetrihind.', { field: 'priceMode' }));
    if (errors.length) return { valid: false, errors, total: null, totalExVat: null, totalIncVat: null };
    const slabArea = slabWidth * slabHeight / 1e6;
    const costPerSlab = priceMode === 'slab' ? slabPrice : slabPrice * slabArea;
    const costPerM2 = costPerSlab / slabArea;
    const materialCost = quantity * costPerSlab, grossMaterialCost = materialCost, allocatedCost = netAreaM2 * costPerM2;
    const edgeCost = finishedEdgeM * edgeRate, cutoutCost = cutoutCount * cutoutUnitCost, miterCost = miterLengthM * miterRate;
    const cutCost = straightCutM * cutRate, cutSetupCost = cutCount * cutSetupRate, miterCutCost = miterCutM * miterCutRate, glueCost = glueLengthM * glueRate, cutoutLengthCost = cutoutCutM * cutoutRate;
    const stockArea = slabArea * quantity, utilization = netAreaM2 / stockArea, unusedAreaM2 = Math.max(0, stockArea - netAreaM2);
    const maxCreditableRemnantAreaM2 = Math.min(unusedAreaM2, remnantMaxAreaM2 == null ? unusedAreaM2 : remnantMaxAreaM2);
    const requestedRemnantCredit = remnantAreaM2 * remnantRate;
    const acceptedRemnantAreaM2 = remnantEnabled ? Math.min(remnantAreaM2, maxCreditableRemnantAreaM2) : 0;
    const areaLimitedRemnantCredit = acceptedRemnantAreaM2 * remnantRate;
    const remnantCredit = remnantEnabled ? Math.min(areaLimitedRemnantCredit, grossMaterialCost) : 0;
    const creditedRemnantAreaM2 = remnantEnabled ? (remnantRate > 0 ? remnantCredit / remnantRate : acceptedRemnantAreaM2) : 0;
    const netMaterialCost = grossMaterialCost - remnantCredit;
    const costExVat = netMaterialCost + edgeCost + cutoutCost + miterCost + cutCost + cutSetupCost + miterCutCost + glueCost + cutoutLengthCost + otherCost;
    // Margin is a share of the pre-VAT selling price, applied after remnant credit.
    const totalExVat = costExVat / (1 - profitMargin / 100), profitAmount = totalExVat - costExVat;
    const vatAmount = totalExVat * vatRate / 100, totalIncVat = totalExVat + vatAmount;
    const values = { slabArea, slabAreaM2: slabArea, costPerSlab, costPerM2, materialCost, grossMaterialCost, netMaterialCost, allocatedCost, edgeCost, cutoutCost, miterCost, cutCost, cutSetupCost, miterCutCost, glueCost, cutoutLengthCost, otherCost, costExVat, profitAmount, totalExVat, vatAmount, totalIncVat, total: totalIncVat, stockAreaM2: stockArea, netAreaM2, utilization, unusedAreaM2, overCapacityM2: Math.max(0, netAreaM2 - stockArea), remnantCredit, requestedRemnantAreaM2: remnantAreaM2, requestedRemnantCredit, maxCreditableRemnantAreaM2, acceptedRemnantAreaM2, creditedRemnantAreaM2, uncreditedUnusedAreaM2: Math.max(0, unusedAreaM2 - creditedRemnantAreaM2) };
    if (Object.values(values).some(v => !finite(v))) return { valid: false, errors: [issue('NUMERIC_OVERFLOW', 'Sisestatud väärtused on arvutamiseks liiga suured.')], total: null, totalExVat: null, totalIncVat: null };
    const remnantAreaCapped = remnantEnabled && remnantAreaM2 > acceptedRemnantAreaM2 + EPS;
    const remnantValueCapped = remnantEnabled && areaLimitedRemnantCredit > grossMaterialCost + EPS;
    return { valid: true, errors: [], ...values, quantity, priceMode, vatRate, profitMargin, cutCount, remnantEnabled, remnantAreaCapped, remnantValueCapped, remnantCapped: remnantAreaCapped || remnantValueCapped, needsMoreArea: netAreaM2 > stockArea + EPS, fitVerified: false };
  }

  return Object.freeze({ EPS, rectanglePoints, lShapePoints, bounds, signedArea, area, polygonArea: area, perimeter, polygonPerimeter: perimeter, edgeLength, distance, validatePolygon, pointInPolygon, pointOnSegment, segmentsIntersect, polygonsOverlap, rectHolePoints, validateRectHole, holePoints, holeArea, holePerimeter, validateHole, validateHoles, normalizePoints, scaleToBounds, transformPoint, transformPoints, inverseTransformPoint, validatePlacement, pointToUV, validatePanel, panelAssemblyPoint, panelJoints, fabricationQuantities, calculateCost });
});
