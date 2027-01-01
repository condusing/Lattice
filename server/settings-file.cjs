'use strict';
/*
 * Shared pieces of the server's on-disk settings modules (anonymity.cjs,
 * local-ai.cjs): an atomic owner-only JSON write, and the lazily created
 * process-wide instance each module exposes as shared()/setShared(). No
 * network.
 */
const fs = require('node:fs');
const path = require('node:path');

/* Writes `value` as JSON to `file` through a temp file and rename (0600, dir 0700). */
function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = file + '.' + process.pid + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(value, null, 1), { mode: 0o600 });
  fs.renameSync(tmp, file);
}

/* { shared, setShared }: shared() builds create({ dataDir }) on first use, in the local data directory when there is one. */
function lazyShared(create) {
  let shared = null;
  return {
    shared() {
      if (!shared) {
        let dir = null;
        try { dir = require('./local-storage.cjs').dataDir; } catch {}
        shared = create({ dataDir: dir });
      }
      return shared;
    },
    setShared(inst) { shared = inst; },
  };
}

module.exports = { writeJsonAtomic, lazyShared };
