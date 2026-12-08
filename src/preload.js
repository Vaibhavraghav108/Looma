'use strict';
const { contextBridge, ipcRenderer } = require('electron');

const EVENTS = ['state', 'notice', 'answer:start', 'answer:delta', 'answer:done', 'answer:error',
  'transcript:interim', 'transcript:final', 'capture:start', 'capture:stop', 'scroll', 'clear'];

contextBridge.exposeInMainWorld('looma', {
  on: (channel, cb) => { if (EVENTS.includes(channel)) ipcRenderer.on(channel, (_e, data) => cb(data)); },
  getState: () => ipcRenderer.invoke('get-state'),
  ask: (text) => ipcRenderer.send('ask', text),
  answerNow: () => ipcRenderer.send('answer-now'),
  toggleListen: () => ipcRenderer.send('toggle-listen'),
  toggleAuto: () => ipcRenderer.send('toggle-auto'),
  setProvider: (name) => ipcRenderer.send('set-provider', name),
  stopAnswer: () => ipcRenderer.send('stop-answer'),
  hide: () => ipcRenderer.send('hide'),
  sendAudio: (speaker, buf) => ipcRenderer.send('audio', speaker, buf),
  captureError: (msg) => ipcRenderer.send('capture-error', msg)
});
