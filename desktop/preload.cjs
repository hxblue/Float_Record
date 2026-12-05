'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const channelArgument = process.argv.findLast((argument) =>
  argument.startsWith('--float-channels='),
);
if (!channelArgument) {
  throw new Error('Missing trusted desktop channel contract');
}
const CHANNELS = Object.freeze(
  JSON.parse(decodeURIComponent(channelArgument.slice('--float-channels='.length))),
);
if (
  !CHANNELS ||
  !Object.values(CHANNELS).every(
    (value) => typeof value === 'string' && /^float:[a-z-]+$/.test(value),
  )
) {
  throw new Error('Invalid trusted desktop channel contract');
}
const role = process.argv
  .findLast((arg) => arg.startsWith('--float-role='))
  ?.slice('--float-role='.length);
function subscribe(channel, callback) {
  const handler = (_event, value) => callback(value);
  ipcRenderer.on(channel, handler);
  return () => ipcRenderer.removeListener(channel, handler);
}
const api = {
  role,
  openServiceSettings: () => ipcRenderer.invoke(CHANNELS.openServiceSettings),
  readServiceSettings: () => ipcRenderer.invoke(CHANNELS.readServiceSettings),
  saveServiceSettings: (value) => ipcRenderer.invoke(CHANNELS.saveServiceSettings, value),
  onServiceSettings: (callback) => subscribe(CHANNELS.showServiceSettings, callback),
  startCompanyResearch: (value) => ipcRenderer.invoke(CHANNELS.startCompanyResearch, value),
  researchProject: (value) => ipcRenderer.invoke(CHANNELS.researchProject, value),
  openResearchSource: (value) => ipcRenderer.invoke(CHANNELS.openResearchSource, value),
  researchDraft: (value) => ipcRenderer.invoke(CHANNELS.researchDraft, value),
  startGuidance: (id) => ipcRenderer.invoke(CHANNELS.startGuidance, id),
  guidanceAudio: (value) => ipcRenderer.send(CHANNELS.guidanceAudio, value),
  endGuidance: (value) => ipcRenderer.invoke(CHANNELS.endGuidance, value),
  guidanceState: () => ipcRenderer.invoke(CHANNELS.guidanceState),
  onGuidance: (callback) => subscribe(CHANNELS.guidance, callback),
  openProjects: () => ipcRenderer.invoke(CHANNELS.openProjects),
  openProjectRecording: (value) => ipcRenderer.invoke(CHANNELS.openProjectRecording, value),
  hideProjects: () => ipcRenderer.invoke(CHANNELS.hideProjects),
  projectLibrary: () => ipcRenderer.invoke(CHANNELS.projectLibrary),
  createProject: (value) => ipcRenderer.invoke(CHANNELS.createProject, value),
  deleteProject: (value) => ipcRenderer.invoke(CHANNELS.deleteProject, value),
  selectProject: (value) => ipcRenderer.invoke(CHANNELS.selectProject, value),
  retryProjectRecording: (value) => ipcRenderer.invoke(CHANNELS.retryProjectRecording, value),
  cancelProjectJob: (value) => ipcRenderer.invoke(CHANNELS.cancelProjectJob, value),
  saveProjectDocument: (value) => ipcRenderer.invoke(CHANNELS.saveProjectDocument, value),
  addProjectNote: (value) => ipcRenderer.invoke(CHANNELS.addProjectNote, value),
  updateProjectDocument: (value) => ipcRenderer.invoke(CHANNELS.updateProjectDocument, value),
  importProjectRecording: (value) => ipcRenderer.invoke(CHANNELS.importProjectRecording, value),
  exportProjectDocument: (value) => ipcRenderer.invoke(CHANNELS.exportProjectDocument, value),
  onProjectsChanged: (callback) => subscribe(CHANNELS.projectsChanged, callback),
  inputShortcut: (mode) => ipcRenderer.invoke(CHANNELS.inputShortcut, mode),
  inputAction: (value) => ipcRenderer.invoke(CHANNELS.inputAction, value),
  startDictation: (id) => ipcRenderer.invoke(CHANNELS.startDictation, id),
  dictationAudio: (value) => ipcRenderer.send(CHANNELS.dictationAudio, value),
  endDictation: (id) => ipcRenderer.invoke(CHANNELS.endDictation, id),
  saveDictation: (value) => ipcRenderer.invoke(CHANNELS.saveDictation, value),
  onCaption: (callback) => subscribe(CHANNELS.caption, callback),
  ready: () => ipcRenderer.invoke(CHANNELS.ready),
  publish: (value) => ipcRenderer.send(CHANNELS.state, value),
  frame: (value) => ipcRenderer.send(CHANNELS.frame, value),
  drag: (active) => ipcRenderer.send(CHANNELS.drag, active),
  openSettings: (tab) => ipcRenderer.invoke(CHANNELS.openSettings, tab),
  openTasks: (tab) => ipcRenderer.invoke(CHANNELS.openTasks, tab),
  hideTasks: () => ipcRenderer.invoke(CHANNELS.hideTasks),
  taskLibrary: () => ipcRenderer.invoke(CHANNELS.taskLibrary),
  taskWorkspace: (value) => ipcRenderer.invoke(CHANNELS.taskWorkspace, value),
  taskThreads: (value) => ipcRenderer.invoke(CHANNELS.taskThreads, value),
  focusTask: (value) => ipcRenderer.invoke(CHANNELS.focusTask, value),
  organizeTask: (value) => ipcRenderer.invoke(CHANNELS.organizeTask, value),
  publishTask: (value) => ipcRenderer.invoke(CHANNELS.publishTask, value),
  saveTask: (value) => ipcRenderer.invoke(CHANNELS.saveTask, value),
  deleteTask: (value) => ipcRenderer.invoke(CHANNELS.deleteTask, value),
  hideSettings: () => ipcRenderer.send(CHANNELS.hideSettings),
  close: () => ipcRenderer.send(CHANNELS.close),
  savePreferences: (value) => ipcRenderer.invoke(CHANNELS.preferences, value),
  configureHandoff: (value) => ipcRenderer.invoke(CHANNELS.handoff, value),
  directory: (value) => ipcRenderer.invoke(CHANNELS.directory, value),
  openFolder: (key) => ipcRenderer.invoke(CHANNELS.openFolder, key),
  storeRecording: (value) => ipcRenderer.invoke(CHANNELS.storeRecording, value),
  downloadRecords: (value) => ipcRenderer.invoke(CHANNELS.downloadRecords, value),
  fileAction: (value) => ipcRenderer.send(CHANNELS.fileAction, value),
  onSnapshot: (callback) => subscribe(CHANNELS.snapshot, callback),
  onCommand: (callback) => subscribe(CHANNELS.command, callback),
};
// Check required fields before exposing any capability. The actual table has
// one source in shared/contracts.js and is supplied by the sandboxed window.
for (const key of [
  'openServiceSettings',
  'showServiceSettings',
  'readServiceSettings',
  'saveServiceSettings',
  'startCompanyResearch',
  'researchProject',
  'openResearchSource',
  'researchDraft',
  'startGuidance',
  'guidanceAudio',
  'endGuidance',
  'guidanceState',
  'guidance',
  'openProjects',
  'openProjectRecording',
  'hideProjects',
  'projectLibrary',
  'createProject',
  'deleteProject',
  'selectProject',
  'retryProjectRecording',
  'cancelProjectJob',
  'saveProjectDocument',
  'addProjectNote',
  'updateProjectDocument',
  'importProjectRecording',
  'exportProjectDocument',
  'projectsChanged',
  'ready',
  'inputShortcut',
  'inputAction',
  'startDictation',
  'dictationAudio',
  'endDictation',
  'saveDictation',
  'caption',
  'state',
  'frame',
  'drag',
  'openSettings',
  'openTasks',
  'hideTasks',
  'taskLibrary',
  'taskWorkspace',
  'taskThreads',
  'focusTask',
  'organizeTask',
  'publishTask',
  'saveTask',
  'deleteTask',
  'hideSettings',
  'close',
  'preferences',
  'handoff',
  'directory',
  'openFolder',
  'storeRecording',
  'downloadRecords',
  'fileAction',
  'snapshot',
  'command',
]) {
  if (!Object.hasOwn(CHANNELS, key)) {
    throw new Error('Incomplete trusted desktop channel contract');
  }
}
contextBridge.exposeInMainWorld('floatDesktop', api);
window.addEventListener(
  'DOMContentLoaded',
  () => {
    document.documentElement.dataset.host = 'desktop';
    document.documentElement.dataset.window = role;
  },
  { once: true },
);
