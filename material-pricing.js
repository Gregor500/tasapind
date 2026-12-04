(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.MaterialPricing = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const revision = 'stone-photos-2026-12-04';
  const legacyPrices = Object.freeze({ivory:640,sand:580,silver:710,black:920,green:880,rose:730,white:520});
  function reference(material) {
    return {price:material.priceM2,priceMode:'m2',priceOrigin:'reference',priceRevision:revision};
  }
  function restore(material, saved) {
    if (!saved) return reference(material);
    const previous = legacyPrices[material.id];
    const standardSlab = saved.width === 3200 && saved.height === 1600 && saved.thickness === 20;
    const oldPrice = saved.priceMode === 'slab' ? previous : Math.round(previous / 5.12 * 100) / 100;
    const untouchedDemo = !saved.priceRevision && saved.priceOrigin !== 'custom' && !saved.photo && standardSlab && Math.abs(saved.price - oldPrice) < 0.00001;
    if (untouchedDemo) return reference(material);
    return {
      price:saved.price,priceMode:saved.priceMode,
      priceOrigin:saved.priceOrigin === 'reference' ? 'reference' : 'custom',
      priceRevision:saved.priceRevision || revision
    };
  }
  // Photo samples are cropped to the slab aspect ratio; no independent X/Y stretching.
  function coverRect(imageWidth, imageHeight, targetWidth, targetHeight) {
    if (![imageWidth,imageHeight,targetWidth,targetHeight].every(v => Number.isFinite(v) && v > 0)) throw new RangeError('Pildi ja plaadi mõõdud peavad olema positiivsed.');
    const scale = Math.max(targetWidth / imageWidth, targetHeight / imageHeight);
    const width = imageWidth * scale, height = imageHeight * scale;
    return {x:(targetWidth-width)/2,y:(targetHeight-height)/2,width,height};
  }
  return Object.freeze({revision,reference,restore,coverRect});
});
