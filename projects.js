const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { validateRegions } = require('./export');

function createProjectStore(directory) {
  fs.mkdirSync(directory, { recursive: true });
  const file = path.join(directory, 'projects.json');
  let projects = [];
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (data.version !== 1 || !Array.isArray(data.projects)) throw new Error('Unknown project file format.');
    projects = data.projects;
  } catch (error) { if (error.code !== 'ENOENT') throw new Error(`Could not read saved projects. Your saved file has been kept at ${file}. ${error.message}`); }
  function write() {
    fs.writeFileSync(`${file}.tmp`, JSON.stringify({ version: 1, projects }), { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }
  function get(id) { const project = projects.find(p => p.id === id); if (!project) throw new Error('This saved project was not found.'); return structuredClone(project); }
  return {
    list: () => projects.map(p => ({ id: p.id, name: p.name, duration: p.duration, updatedAt: p.updatedAt, areaCount: p.areas.length })).sort((a, b) => b.updatedAt - a.updatedAt),
    get,
    create: info => {
      const project = { ...info, id: randomUUID(), areas: [], position: 0, zoom: 1, updatedAt: Date.now() };
      projects.push(project);
      try { write(); } catch (error) { projects.pop(); throw error; }
      return structuredClone(project);
    },
    save: (id, state) => {
      const previous = get(id);
      if (!Array.isArray(state?.areas) || state.areas.length > 50) throw new Error('Invalid project areas.');
      if (state.areas.length) validateRegions(state.areas, previous.duration);
      const areas = state.areas.map(a => {
        if (!Number.isSafeInteger(a.id) || a.id < 1 || typeof a.name !== 'string' || a.name.length > 80) throw new Error('Invalid blur area name.');
        return { ...a };
      });
      if (new Set(areas.map(a => a.id)).size !== areas.length) throw new Error('Duplicate blur area.');
      if (!Number.isFinite(state.position) || state.position < 0 || state.position > previous.duration + .1 || !Number.isFinite(state.zoom) || state.zoom < 1 || state.zoom > 128) throw new Error('Invalid saved playback position or zoom.');
      const index = projects.findIndex(p => p.id === id);
      projects[index] = { ...previous, areas, position: state.position, zoom: state.zoom, updatedAt: Date.now() };
      try { write(); } catch (error) { projects[index] = previous; throw error; }
      return true;
    },
    remove: id => {
      const previous = projects;
      get(id);
      projects = projects.filter(p => p.id !== id);
      try { write(); } catch (error) { projects = previous; throw error; }
      return true;
    }
  };
}
module.exports = { createProjectStore };
