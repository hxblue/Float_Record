'use strict';

const PROJECT_CHANNELS = Object.freeze({
  openServiceSettings: 'float:open-service-settings',
  showServiceSettings: 'float:show-service-settings',
  readServiceSettings: 'float:read-service-settings',
  saveServiceSettings: 'float:save-service-settings',
  startCompanyResearch: 'float:start-company-research',
  researchProject: 'float:research-project',
  openResearchSource: 'float:open-research-source',
  researchDraft: 'float:research-draft',
  startGuidance: 'float:start-guidance',
  guidanceAudio: 'float:guidance-audio',
  endGuidance: 'float:end-guidance',
  guidanceState: 'float:guidance-state',
  guidance: 'float:guidance',
  openProjects: 'float:open-projects',
  openProjectRecording: 'float:open-project-recording',
  hideProjects: 'float:hide-projects',
  projectLibrary: 'float:project-library',
  createProject: 'float:create-project',
  deleteProject: 'float:delete-project',
  selectProject: 'float:select-project',
  retryProjectRecording: 'float:retry-project-recording',
  cancelProjectJob: 'float:cancel-project-job',
  saveProjectDocument: 'float:save-project-document',
  addProjectNote: 'float:add-project-note',
  updateProjectDocument: 'float:update-project-document',
  importProjectRecording: 'float:import-project-recording',
  exportProjectDocument: 'float:export-project-document',
  projectsChanged: 'float:projects-changed',
});

const PROJECT_PHASES = Object.freeze({
  QUEUED: 'queued',
  PREPARING: 'preparing',
  TRANSCRIBING: 'transcribing',
  UPDATING: 'updating',
  DONE: 'done',
  FAILED: 'failed',
  CANCELLED: 'cancelled',
});

const SOURCE_LABELS = Object.freeze({ mic: '外部音源', system: '内部音源', all: '全部音源' });
const PHASES = Object.freeze(['idle', 'starting', 'recording', 'paused', 'stopping']);
const GUIDANCE_PHASES = Object.freeze({
  CONNECTING: 'connecting',
  LISTENING: 'listening',
  PAUSED: 'paused',
  ENDED: 'ended',
  UNAVAILABLE: 'unavailable',
  WAITING: 'waiting',
  THINKING: 'thinking',
});

const FloatContracts = (() => {
  /**
   * Internal IPC compatibility: ready -> {role,snapshot,hasPreferences};
   * openSettings/preferences -> boolean; directory/handoff/openFolder/store/
   * download -> {ok:boolean,error?:string,...}; send-only methods have no reply.
   * These legacy shapes are retained. See docs/EMBEDDING.md for field meanings.
   * The persistent DSH manifest is a separate versioned public file protocol.
   */
  const SOURCES = Object.freeze(['mic', 'system', 'all']);
  const FORMATS = Object.freeze(['webm', 'wav', 'ogg', 'm4a']);
  const CHANNELS = Object.freeze({
    ...PROJECT_CHANNELS,
    inputShortcut: 'float:input-shortcut',
    inputAction: 'float:input-action',
    startDictation: 'float:start-dictation',
    dictationAudio: 'float:dictation-audio',
    endDictation: 'float:end-dictation',
    saveDictation: 'float:save-dictation',
    caption: 'float:caption',
    ready: 'float:ready',
    state: 'float:state',
    frame: 'float:frame',
    drag: 'float:drag',
    openSettings: 'float:open-settings',
    openTasks: 'float:open-tasks',
    hideTasks: 'float:hide-tasks',
    taskLibrary: 'float:task-library',
    taskWorkspace: 'float:task-workspace',
    taskThreads: 'float:task-threads',
    focusTask: 'float:focus-task',
    organizeTask: 'float:organize-task',
    publishTask: 'float:publish-task',
    saveTask: 'float:save-task',
    deleteTask: 'float:delete-task',
    hideSettings: 'float:hide-settings',
    close: 'float:close',
    preferences: 'float:preferences',
    handoff: 'float:handoff',
    directory: 'float:directory',
    openFolder: 'float:open-folder',
    storeRecording: 'float:store-recording',
    downloadRecords: 'float:download-records',
    fileAction: 'float:file-action',
    snapshot: 'float:snapshot',
    command: 'float:command',
  });
  const TRANSITIONS = Object.freeze({
    idle: Object.freeze(['starting']),
    starting: Object.freeze(['recording', 'idle']),
    // Direct idle is retained for rollback if startup fails after recorder.start.
    recording: Object.freeze(['paused', 'stopping', 'idle']),
    paused: Object.freeze(['recording', 'stopping', 'idle']),
    stopping: Object.freeze(['idle']),
  });

  function canTransition(previous, next) {
    return (
      PHASES.includes(next) && (previous === next || TRANSITIONS[previous]?.includes(next) === true)
    );
  }

  function transition(state, next) {
    if (!canTransition(state.phase, next)) {
      throw new Error('INVALID_RECORDING_TRANSITION: ' + state.phase + ' -> ' + next);
    }
    state.phase = next;
  }

  return Object.freeze({
    GUIDANCE_PHASES,
    PROJECT_PHASES,
    PHASES,
    SOURCES,
    FORMATS,
    SOURCE_LABELS,
    CHANNELS,
    TRANSITIONS,
    canTransition,
    transition,
  });
})();

if (typeof module !== 'undefined' && module.exports) {
  module.exports = FloatContracts;
} else {
  window.FloatContracts = FloatContracts;
  window.FloatRecord = {};
}
