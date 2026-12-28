'use strict';
/*
 * Lattice desktop preload. Runs sandboxed in an isolated world. It exposes one
 * read-only flag so the page can tell it is inside the desktop app, and no
 * Node, Electron or IPC access at all.
 */
const { contextBridge } = require('electron');
contextBridge.exposeInMainWorld('latticeDesktop', Object.freeze({ desktop: true, platform: process.platform }));
