#!/usr/bin/env node
'use strict';
// Offline verifier for Lattice evidence-bundle/1. No network and no payload output.
const fs = require('node:fs');
const crypto = require('node:crypto');
function fail(message) { console.error(message); process.exitCode = 1; }
try {
  if (process.argv.length !== 3) throw new Error('Usage: node tools/verify-evidence.cjs <bundle.json>');
  const file = process.argv[2], size = fs.statSync(file).size;
  if (size > 128 * 1024 * 1024) throw new Error('Bundle exceeds the 128 MiB verifier limit.');
  let bundle;
  try { bundle = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { throw new Error('Bundle could not be read as JSON.'); }
  if (!bundle || bundle.schema !== 'lattice-evidence-bundle/1' || bundle.hashAlgorithm !== 'SHA-256' || typeof bundle.payload !== 'string' || !/^[a-f0-9]{64}$/.test(bundle.payloadSha256 || '')) throw new Error('Unsupported or malformed evidence bundle.');
  try { JSON.parse(bundle.payload); } catch (_) { throw new Error('Payload is not valid JSON.'); }
  const actual = crypto.createHash('sha256').update(bundle.payload, 'utf8').digest('hex');
  if (actual !== bundle.payloadSha256) throw new Error('Payload checksum mismatch.');
  console.log('Payload checksum matches. This is not a signature, trusted timestamp, proof of source, or verification of findings. Compare the checksum with a separately trusted value.');
} catch (err) { fail(err && err.message || 'Could not verify bundle.'); }
