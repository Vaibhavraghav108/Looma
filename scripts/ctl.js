#!/usr/bin/env node
'use strict';
// Send an action to the running app:  node scripts/ctl.js toggle
// Actions: toggle show hide answer listen provider clickthrough up down clear status
const net = require('net');
const { controlSocketPath } = require('../src/config');

const action = process.argv[2];
if (!action) { console.error('usage: ctl.js <toggle|show|hide|answer|listen|provider|clickthrough|up|down|clear|status>'); process.exit(2); }
const c = net.connect(controlSocketPath(), () => c.write(action + '\n'));
c.setEncoding('utf8');
c.on('data', (d) => process.stdout.write(d));
c.on('error', () => { console.error('Looma is not running (start it with npm start).'); process.exit(1); });
