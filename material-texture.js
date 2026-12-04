(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MaterialTexture = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const fields = Object.freeze({
    widthMm:{min:50,max:100000,label:'Foto kujutatud laius'},
    offsetX:{min:-100000,max:100000,label:'Foto nihe X'},
    offsetY:{min:-100000,max:100000,label:'Foto nihe Y'},
    rotationDeg:{min:-3600,max:3600,label:'Foto pöördenurk'}
  });
  const origins = new Set(['preview','custom-photo','user']);
  function validated(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new RangeError('Foto mõõtkava andmed ei ole kehtivad.');
    const result = {};
    for (const [key,rule] of Object.entries(fields)) {
      const value = raw[key];
      if (typeof value !== 'number' || !Number.isFinite(value) || value < rule.min || value > rule.max) throw new RangeError(rule.label + ' peab olema vahemikus ' + rule.min + ' kuni ' + rule.max + '.');
      result[key] = value;
    }
    if (!origins.has(raw.origin)) throw new RangeError('Foto mõõtkava päritolu ei ole kehtiv.');
    result.origin = raw.origin;
    return result;
  }

  // Catalogue defaults are presentation estimates, never a claim of a measured slab.
  // An uploaded whole-slab photo starts from the entered slab width; it remains
  // independently calibrated after that initial assignment.
  function defaults(material, {customPhoto = false, stockWidthMm = 3200} = {}) {
    return validated({
      widthMm:customPhoto ? stockWidthMm : (material?.previewWidthMm ?? 3200),
      offsetX:0,offsetY:0,rotationDeg:0,
      origin:customPhoto ? 'custom-photo' : 'preview'
    });
  }

  function restore(raw, material, options) {
    if (raw === undefined || raw === null) return defaults(material, options);
    return validated(raw);
  }

  return Object.freeze({defaults,restore});
});
