(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.SurfaceProject = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SCHEMA = 'tasapind-v3';
  const MAX_SURFACES = 30;
  const MAX_NAME_LENGTH = 40;
  const ID_PATTERN = /^[a-z0-9-]{1,60}$/;
  let sequence = 0;
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  function copy(value) {
    try { return JSON.parse(JSON.stringify(value)); }
    catch (error) { throw new Error('Projekti andmeid ei saanud kopeerida.'); }
  }
  function copyState(value) {
    if (!isObject(value) || !['tasapind-v1', 'tasapind-v2'].includes(value.schema)) throw new Error('Vigased tasapinna andmed.');
    return copy(value);
  }
  function projectSurfaces(project) {
    if (!isObject(project) || project.schema !== SCHEMA || !Array.isArray(project.surfaces) || project.surfaces.length > MAX_SURFACES) throw new Error('Vigased projekti tasapinnad.');
    if (!project.surfaces.length && project.activeSurfaceId !== null) throw new Error('Tühjal projektil ei saa olla aktiivset tasapinda.');
    return project.surfaces;
  }
  function find(project, id) {
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) throw new Error('Tasapinda ei leitud.');
    const surface = projectSurfaces(project).find(item => item.id === id);
    if (!surface) throw new Error('Tasapinda ei leitud.');
    return surface;
  }
  function active(project) {
    return projectSurfaces(project).length ? find(project, project.activeSurfaceId) : null;
  }
  function normalizeName(value) {
    if (typeof value !== 'string') throw new Error('Sisesta tasapinna nimi.');
    const name = value.trim().replace(/\s+/g, ' ');
    if (!name || name.length > MAX_NAME_LENGTH || /[\u0000-\u001f\u007f]/.test(name)) throw new Error('Tasapinna nimi peab olema 1–40 märki.');
    return name;
  }
  function nextId(surfaces) {
    const ids = new Set(surfaces.map(item => item.id));
    let id;
    do { id = 'surface-' + Date.now().toString(36) + '-' + (++sequence).toString(36); } while (ids.has(id));
    return id;
  }
  function nextName(surfaces) {
    const names = new Set(surfaces.map(item => item.name.toLowerCase()));
    let number = 1;
    for (const item of surfaces) {
      const match = /^tasapind ([1-9][0-9]*)$/i.exec(item.name);
      if (match && Number.isSafeInteger(Number(match[1])) && Number(match[1]) <= Number.MAX_SAFE_INTEGER - MAX_SURFACES - 1) number = Math.max(number, Number(match[1]) + 1);
    }
    while (names.has('tasapind ' + number)) number++;
    return 'Tasapind ' + number;
  }
  function duplicateName(surfaces, name) {
    const names = new Set(surfaces.map(item => item.name.toLowerCase()));
    let number = 1, candidate;
    do {
      const suffix = ' koopia' + (number === 1 ? '' : ' ' + number);
      candidate = name.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
      number++;
    } while (names.has(candidate.toLowerCase()));
    return candidate;
  }
  function create(surfaceState) {
    const state = copyState(surfaceState), id = nextId([]);
    return {schema:SCHEMA, activeSurfaceId:id, surfaces:[{id, name:'Tasapind 1', state}]};
  }
  function assertCapacity(project) {
    const surfaces = projectSurfaces(project);
    if (surfaces.length >= MAX_SURFACES) throw new Error('Ühes projektis saab olla kuni 30 tasapinda.');
    return surfaces;
  }
  function add(project, surfaceState) {
    const surfaces = assertCapacity(project), state = copyState(surfaceState);
    const surface = {id:nextId(surfaces), name:nextName(surfaces), state};
    surfaces.push(surface); project.activeSurfaceId = surface.id;
    return surface;
  }
  function duplicate(project, id = project && project.activeSurfaceId) {
    const surfaces = assertCapacity(project), source = find(project, id);
    const surface = {id:nextId(surfaces), name:duplicateName(surfaces, source.name), state:copyState(source.state)};
    surfaces.push(surface); project.activeSurfaceId = surface.id;
    return surface;
  }
  function rename(project, id, value) {
    const surface = find(project, id), name = normalizeName(value);
    surface.name = name;
    return surface;
  }
  function activate(project, id) {
    const surface = find(project, id);
    project.activeSurfaceId = surface.id;
    return surface;
  }
  function remove(project, id) {
    const surface = find(project, id), surfaces = projectSurfaces(project);
    const index = surfaces.indexOf(surface);
    surfaces.splice(index, 1);
    if (!surfaces.length) project.activeSurfaceId = null;
    else if (project.activeSurfaceId === id) project.activeSurfaceId = surfaces[Math.min(index, surfaces.length - 1)].id;
    return surface;
  }
  function restore(raw, validateSurface) {
    if (typeof validateSurface !== 'function') throw new Error('Tasapinna kontroll puudub.');
    if (!isObject(raw)) throw new Error('See ei ole Tasapinna projektifail.');
    if (['tasapind-v1', 'tasapind-v2'].includes(raw.schema)) return create(validateSurface(copyState(raw)));
    if (raw.schema !== SCHEMA || !Array.isArray(raw.surfaces) || raw.surfaces.length > MAX_SURFACES) throw new Error('Projektis saab olla kuni 30 tasapinda.');
    const seen = new Set();
    // Build a new project. A failure in any surface leaves the input untouched.
    const surfaces = raw.surfaces.map(item => {
      if (!isObject(item) || typeof item.id !== 'string' || !ID_PATTERN.test(item.id) || seen.has(item.id)) throw new Error('Projektis on vigane või korduv tasapinna tunnus.');
      seen.add(item.id);
      const name = normalizeName(item.name);
      const state = copyState(validateSurface(copyState(item.state)));
      return {id:item.id, name, state};
    });
    if (surfaces.length ? typeof raw.activeSurfaceId !== 'string' || !seen.has(raw.activeSurfaceId) : raw.activeSurfaceId !== null) throw new Error('Projekti aktiivset tasapinda ei leitud.');
    return {schema:SCHEMA, activeSurfaceId:raw.activeSurfaceId, surfaces};
  }
  return Object.freeze({SCHEMA, MAX_SURFACES, MAX_NAME_LENGTH, create, active, add, duplicate, rename, remove, activate, restore});
});
