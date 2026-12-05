'use strict';

const { ipcMain } = require('electron');

const { CHANNELS } = require('../shared/contracts.js');

function registerIPC({
  windowHandlers,
  preferenceHandlers,
  recordingHandlers,
  tasks,
  dictation,
  input,
  presales,
  guidance,
  guidanceWindow,
}) {
  ipcMain.handle(CHANNELS.startGuidance, guidance.open);
  ipcMain.on(CHANNELS.guidanceAudio, guidance.pcm);
  ipcMain.handle(CHANNELS.endGuidance, guidance.end);
  ipcMain.handle(CHANNELS.guidanceState, guidanceWindow.read);
  ipcMain.handle(CHANNELS.openProjects, presales.open);
  ipcMain.handle(CHANNELS.openServiceSettings, presales.openServices);
  registerProjectIPC(presales);
  ipcMain.handle(CHANNELS.inputShortcut, (event, mode) =>
    input.transport.trusted(event, 'settings')
      ? typeof mode === 'object' && mode !== null
        ? input.setEnding(mode.ending)
        : input.configure(mode)
      : { ok: false, error: '仅设置窗口可更改绑定' },
  );
  ipcMain.handle(CHANNELS.inputAction, input.popover.handle);
  ipcMain.handle(CHANNELS.startDictation, dictation.open);
  ipcMain.on(CHANNELS.dictationAudio, dictation.pcm);
  ipcMain.handle(CHANNELS.endDictation, dictation.finish);
  ipcMain.handle(CHANNELS.saveDictation, dictation.save);
  ipcMain.handle(CHANNELS.openTasks, tasks.open);
  ipcMain.handle(CHANNELS.hideTasks, tasks.handle(tasks.hide));
  ipcMain.handle(CHANNELS.taskLibrary, tasks.handle(tasks.library));
  ipcMain.handle(CHANNELS.taskWorkspace, tasks.handle(tasks.directory));
  ipcMain.handle(CHANNELS.taskThreads, tasks.handle(tasks.threads));
  ipcMain.handle(CHANNELS.focusTask, tasks.handle(tasks.focusTask));
  ipcMain.handle(CHANNELS.organizeTask, tasks.handle(tasks.organizeTask));
  ipcMain.handle(CHANNELS.publishTask, tasks.handle(tasks.publishTask));
  ipcMain.handle(CHANNELS.saveTask, tasks.handle(tasks.save));
  ipcMain.handle(CHANNELS.deleteTask, tasks.handle(tasks.deleteTask));
  ipcMain.handle(CHANNELS.ready, windowHandlers.onReady);
  ipcMain.on(CHANNELS.state, windowHandlers.onState);
  ipcMain.on(CHANNELS.frame, windowHandlers.onFrame);
  ipcMain.on(CHANNELS.drag, windowHandlers.onDrag);
  ipcMain.handle(CHANNELS.openSettings, windowHandlers.onOpenSettings);
  ipcMain.on(CHANNELS.hideSettings, windowHandlers.onHideSettings);
  ipcMain.on(CHANNELS.close, windowHandlers.onClose);
  ipcMain.handle(CHANNELS.preferences, preferenceHandlers.onPreferences);
  ipcMain.handle(CHANNELS.handoff, preferenceHandlers.onHandoff);
  ipcMain.handle(CHANNELS.directory, preferenceHandlers.onDirectory);
  ipcMain.handle(CHANNELS.openFolder, preferenceHandlers.onOpenFolder);
  ipcMain.on(CHANNELS.fileAction, recordingHandlers.onFileAction);
  ipcMain.handle(CHANNELS.storeRecording, recordingHandlers.onStoreRecording);
  ipcMain.handle(CHANNELS.downloadRecords, recordingHandlers.onDownloadRecords);
}
function registerProjectIPC(presales) {
  for (const [channel, run] of [
    ['readServiceSettings', presales.readServices],
    ['saveServiceSettings', presales.saveServices],
    ['startCompanyResearch', presales.startResearch],
    ['researchProject', presales.research],
    ['openResearchSource', presales.researchSource],
    ['researchDraft', presales.researchDraft],
    ['hideProjects', presales.hide],
    ['openProjectRecording', presales.openRecording],
    ['projectLibrary', presales.library],
    ['createProject', presales.create],
    ['deleteProject', presales.remove],
    ['selectProject', presales.select],
    ['retryProjectRecording', presales.retry],
    ['cancelProjectJob', presales.cancel],
    ['saveProjectDocument', presales.save],
    ['addProjectNote', presales.note],
    ['updateProjectDocument', presales.update],
    ['importProjectRecording', presales.importRecording],
    ['exportProjectDocument', presales.exportDocument],
  ]) {
    ipcMain.handle(CHANNELS[channel], presales.handle(run));
  }
}

module.exports = { registerIPC };
