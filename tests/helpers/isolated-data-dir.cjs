'use strict';
// Gives a test file its own empty Lattice data folder (state.json, locks) so a
// suite that runs local-proxy.cjs in-process never reads or writes the shared
// default folder (~/.local/share/Lattice or %LOCALAPPDATA%\Lattice). Without
// this, history preferences and runs saved by one suite leak into the next.
// Call it before local-proxy.cjs is required: server/local-storage.cjs reads
// LATTICE_DATA_DIR once, when it loads. The folder is removed on exit.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

module.exports = function isolatedDataDir(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lattice-' + String(name || 'suite').replace(/[^a-z0-9-]/gi, '') + '-'));
  process.env.LATTICE_DATA_DIR = dir;
  process.once('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (_) {} });
  return dir;
};
