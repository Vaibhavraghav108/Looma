'use strict';
// Where user data lives: the project folder when run from source, the OS app-data
// folder when installed (installed apps can't write inside their own bundle).
const path = require('path');

const ROOT = path.join(__dirname, '..');

function electronApp() {
  try { const e = require('electron'); return typeof e === 'object' ? e.app : null; } catch { return null; }
}

function homeDir() {
  if (process.env.LOOMA_HOME) return process.env.LOOMA_HOME;
  const app = electronApp();
  if (app && app.isPackaged) return app.getPath('userData');
  return ROOT;
}

function modelsDir() { return path.join(homeDir(), 'models'); }

module.exports = { ROOT, homeDir, modelsDir };
