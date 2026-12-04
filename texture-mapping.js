(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.TextureMapping = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // Canvas affine convention: x' = a*x + c*y + e; y' = b*x + d*y + f.
  // Image coordinates are source pixels; slab and part coordinates are mm.
  const finite = value => typeof value === 'number' && Number.isFinite(value);
  function number(value, label, positive = false) {
    if (!finite(value) || (positive && value <= 0)) throw new RangeError(label + (positive ? ' peab olema positiivne arv.' : ' peab olema lõplik arv.'));
    return value;
  }
  function point(value, label) {
    if (!value || !finite(value.x) || !finite(value.y)) throw new RangeError(label + ' koordinaadid peavad olema lõplikud arvud.');
    return value;
  }
  function affine(value) {
    if (!value || !['a','b','c','d','e','f'].every(key => finite(value[key]))) throw new RangeError('Tekstuuri teisendus peab koosnema lõplikest arvudest.');
    return value;
  }
  function apply(matrix, value) {
    return point({x:matrix.a*value.x + matrix.c*value.y + matrix.e, y:matrix.b*value.x + matrix.d*value.y + matrix.f}, 'Teisendatud punkti');
  }
  function compose(left, right) {
    return affine({
      a:left.a*right.a + left.c*right.b,
      b:left.b*right.a + left.d*right.b,
      c:left.a*right.c + left.c*right.d,
      d:left.b*right.c + left.d*right.d,
      e:left.a*right.e + left.c*right.f + left.e,
      f:left.b*right.e + left.d*right.f + left.f
    });
  }

  /**
   * Calibrate the entire source photograph with one measured width in mm.
   * Height follows the source pixel ratio, preserving feature proportions.
   * Rotation is about the image origin, followed by the world-space offset.
   * Slab bounds never enter this mapping: they only clip the photograph.
   */
  function mapping(imageWidthPx, imageHeightPx, config = {}) {
    number(imageWidthPx, 'Foto pikslilaius', true);
    number(imageHeightPx, 'Foto pikslikõrgus', true);
    if (!config || typeof config !== 'object') throw new RangeError('Sisesta foto mõõtkava.');
    const widthMm = number(config.widthMm, 'Foto kujutatud laius', true);
    const scale = number(widthMm/imageWidthPx, 'Foto mõõtkava', true);
    const heightMm = number(imageHeightPx*scale, 'Foto kujutatud kõrgus', true);
    const offsetX = number(config.offsetX === undefined ? 0 : config.offsetX, 'Foto nihe X');
    const offsetY = number(config.offsetY === undefined ? 0 : config.offsetY, 'Foto nihe Y');
    const rotation = number(config.rotationDeg === undefined ? 0 : config.rotationDeg, 'Foto pöördenurk') % 360 * Math.PI/180;
    const co = Math.cos(rotation), si = Math.sin(rotation);
    return {...affine({a:scale*co,b:scale*si,c:-scale*si,d:scale*co,e:offsetX,f:offsetY}),widthMm,heightMm};
  }

  function worldAtPixel(frame, pixel) {
    return apply(affine(frame),point(pixel,'Piksli'));
  }

  function pixelAtWorld(frame, world) {
    affine(frame);point(world,'Plaadipunkti');
    const determinant = frame.a*frame.d - frame.b*frame.c;
    if (!finite(determinant) || determinant === 0) throw new RangeError('Tekstuuri teisendust ei saa pöörata.');
    const x = world.x - frame.e, y = world.y - frame.f;
    return point({x:(frame.d*x-frame.c*y)/determinant,y:(frame.a*y-frame.b*x)/determinant},'Piksli');
  }

  /**
   * Compose image pixels → slab mm → part-local mm → screen pixels.
   * placement is the part's local-to-slab rigid transform {x,y,angle}.
   * basis.x and basis.y are screen vectors per one part-local millimetre;
   * basis.origin is the projected local origin. Foreshortening is intentional.
   */
  function projectedImageTransform(frame, placement, basis) {
    affine(frame);
    if (!placement || !['x','y','angle'].every(key => finite(placement[key]))) throw new RangeError('Detaili paigutus vajab X-, Y- ja pöördenurga väärtust.');
    if (!basis) throw new RangeError('Puudub detaili projektsioon.');
    point(basis.origin,'Projektsiooni alguspunkti');point(basis.x,'Projektsiooni X-telje');point(basis.y,'Projektsiooni Y-telje');
    const angle = placement.angle % 360 * Math.PI/180, co = Math.cos(angle), si = Math.sin(angle);
    const inversePlacement = {
      a:co,b:-si,c:si,d:co,
      e:-co*placement.x-si*placement.y,
      f:si*placement.x-co*placement.y
    };
    const projection = {a:basis.x.x,b:basis.x.y,c:basis.y.x,d:basis.y.y,e:basis.origin.x,f:basis.origin.y};
    return compose(projection,compose(inversePlacement,frame));
  }

  return Object.freeze({mapping,worldAtPixel,pixelAtWorld,projectedImageTransform});
});
