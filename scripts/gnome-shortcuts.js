#!/usr/bin/env node
'use strict';
// Registers Looma's hotkeys as GNOME custom shortcuts. Needed on Wayland,
// where apps cannot grab keys while another app is focused.
//   node scripts/gnome-shortcuts.js install     (re-run after changing hotkeys in config.json)
//   node scripts/gnome-shortcuts.js uninstall
const { execFileSync } = require('child_process');
const path = require('path');
const { loadConfig } = require('../src/config');

const SCHEMA = 'org.gnome.settings-daemon.plugins.media-keys';
const BASE = '/org/gnome/settings-daemon/plugins/media-keys/custom-keybindings/';
const PREFIX = 'looma-';
const ACTION_FOR = {
  toggleWindow: 'toggle', answerNow: 'answer', toggleListen: 'listen', cycleProvider: 'provider',
  toggleClickThrough: 'clickthrough', scrollUp: 'up', scrollDown: 'down', clear: 'clear'
};

const gs = (...a) => execFileSync('gsettings', a, { encoding: 'utf8' }).trim();
// gsettings parses values as GVariant text, so strings need quoting.
const gv = (str) => `'${str.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

function readList() {
  const raw = gs('get', SCHEMA, 'custom-keybindings').replace(/^@as\s*/, '');
  return JSON.parse(raw.replace(/'/g, '"'));
}
function writeList(list) { gs('set', SCHEMA, 'custom-keybindings', `[${list.map((p) => `'${p}'`).join(', ')}]`); }

// Electron accelerator ("CommandOrControl+Shift+Space") -> GNOME ("<Control><Shift>space")
function toGnome(acc) {
  const keys = { space: 'space', enter: 'Return', return: 'Return', up: 'Up', down: 'Down', left: 'Left', right: 'Right',
    backspace: 'BackSpace', pageup: 'Page_Up', pagedown: 'Page_Down', delete: 'Delete', tab: 'Tab', escape: 'Escape', esc: 'Escape' };
  const mods = { commandorcontrol: '<Control>', cmdorctrl: '<Control>', control: '<Control>', ctrl: '<Control>',
    shift: '<Shift>', alt: '<Alt>', option: '<Alt>', super: '<Super>', meta: '<Super>' };
  let out = '';
  for (const part of acc.split('+')) {
    const k = part.trim().toLowerCase();
    if (mods[k]) out += mods[k];
    else out += keys[k] || (k.length === 1 ? k : part);
  }
  return out;
}

function uninstall() {
  const list = readList();
  for (const p of list.filter((x) => x.includes(`/${PREFIX}`))) {
    execFileSync('dconf', ['reset', '-f', p]);
  }
  writeList(list.filter((x) => !x.includes(`/${PREFIX}`)));
}

function install() {
  uninstall();
  const cfg = loadConfig();
  const ctl = path.join(__dirname, 'ctl.js');
  const list = readList();
  for (const [key, action] of Object.entries(ACTION_FOR)) {
    const acc = cfg.hotkeys[key];
    if (!acc) continue;
    const p = `${BASE}${PREFIX}${action}/`;
    const s = `${SCHEMA}.custom-keybinding:${p}`;
    gs('set', s, 'name', gv(`Looma: ${action}`));
    gs('set', s, 'command', gv(`"${process.execPath}" "${ctl}" ${action}`));
    gs('set', s, 'binding', gv(toGnome(acc)));
    list.push(p);
    console.log(`${toGnome(acc).padEnd(28)} ${action}`);
  }
  writeList(list);
  console.log('\nInstalled. Manage them in Settings → Keyboard → Keyboard Shortcuts → Custom Shortcuts.');
}

const cmd = process.argv[2];
if (cmd === 'install') install();
else if (cmd === 'uninstall') { uninstall(); console.log('Removed Looma shortcuts.'); }
else { console.error('usage: gnome-shortcuts.js install|uninstall'); process.exit(2); }
