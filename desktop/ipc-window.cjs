'use strict';

const { CHANNELS, canTransition } = require('../shared/contracts.js');

class WindowHandlers {
  constructor({
    broadcast,
    input,
    tasks,
    presales,
    guidance,
    mouseTick,
    openSettings,
    phases,
    resizeFloating,
    savePreferences,
    scheduleMouseTick,
    send,
    session,
    setIgnoring,
    sources,
    trusted,
  }) {
    this.broadcast = broadcast;
    this.tasks = tasks;
    this.presales = presales;
    this.guidance = guidance;
    this.input = input;
    this.mouseTick = mouseTick;
    this.openSettings = openSettings;
    this.phases = phases;
    this.resizeFloating = resizeFloating;
    this.savePreferences = savePreferences;
    this.scheduleMouseTick = scheduleMouseTick;
    this.send = send;
    this.session = session;
    this.setIgnoring = setIgnoring;
    this.sources = sources;
    this.trusted = trusted;
  }

  onReady = (event) => {
    const role = this.trusted(event, 'float')
      ? 'float'
      : this.trusted(event, 'settings')
        ? 'settings'
        : null;
    if (!role) {
      throw new Error('Untrusted desktop frame');
    }
    this.session.ready.add(role);
    this.session.pendingReady.get(event.sender.id)?.();
    this.session.pendingReady.delete(event.sender.id);
    return { role, snapshot: this.session.snapshot, hasPreferences: this.session.savedPreferences };
  };

  onState = (event, value) => {
    if (!this.trusted(event, 'float') || !value || !this.phases.has(value.phase)) {
      return;
    }
    if (!canTransition(this.session.snapshot.phase, value.phase)) {
      console.error('INVALID_RECORDING_TRANSITION:', this.session.snapshot.phase, value.phase);
      return;
    }
    const previousPhase = this.session.snapshot.phase;
    if (previousPhase === 'idle' && value.phase === 'starting') {
      this.session.snapshot.purpose = value.purpose === 'dictation' ? 'dictation' : 'recording';
      this.presales?.capture(this.session.snapshot.purpose);
      this.guidance?.capture(this.session.snapshot.purpose);
      this.session.snapshot.dictationId = value.dictationId;
      this.session.snapshot.inputAttached = Boolean(this.input?.owns(value.dictationId));
      if (value.purpose === 'dictation' && !this.session.snapshot.inputAttached) {
        this.tasks.beginSpeech(value.dictationId);
      }
    }
    if (value.phase === 'idle') {
      if (this.presales) {
        this.presales.captureBinding = null;
      }
      if (this.session.snapshot.purpose === 'dictation') {
        this.tasks.endSpeech();
      }
      this.session.snapshot.purpose = 'recording';
      this.session.snapshot.dictationId = null;
      this.session.snapshot.inputAttached = false;
    }
    this.session.snapshot.phase = value.phase;
    if (this.sources.has(value.source)) {
      this.session.snapshot.source = value.source;
    }
    if (typeof value.autoOpen === 'boolean') {
      this.session.snapshot.autoOpen = value.autoOpen;
    }
    if (Array.isArray(value.records)) {
      this.session.snapshot.records = value.records
        .filter(
          (record) =>
            record &&
            typeof record.id === 'string' &&
            typeof record.name === 'string' &&
            typeof record.url === 'string' &&
            record.url.startsWith('blob:') &&
            Number.isFinite(record.size),
        )
        .map(({ id, name, url, duration, source, size }) => ({
          id,
          name,
          url,
          duration,
          source,
          size,
        }));
    }
    if (this.session.snapshot.phase !== 'idle' && this.session.settings) {
      this.session.settings.hide();
      this.send(this.session.settings, CHANNELS.command, { kind: 'reset-player' });
    }
    if (previousPhase !== this.session.snapshot.phase) {
      this.guidance?.phase(value.phase);
      this.presales?.notify();
      this.input?.state(value.phase, value.dictationId);
      this.resizeFloating(this.session.snapshot.phase);
    }
    this.broadcast();
  };

  onFrame = (event, value) => {
    if (!this.trusted(event, 'float')) {
      return;
    }
    this.session.frame = { upper: value?.upper === true, lower: value?.lower === true };
    this.mouseTick();
  };

  onDrag = (event, active) => {
    if (!this.trusted(event, 'float')) {
      return;
    }
    if (active === true) {
      this.session.drag.begin();
      this.scheduleMouseTick();
      this.setIgnoring(false);
    } else {
      this.session.drag.end();
      this.mouseTick();
      this.scheduleMouseTick();
    }
  };

  onOpenSettings = (event, tab) => (this.trusted(event, 'float') ? this.openSettings(tab) : false);

  onHideSettings = (event) => {
    if (this.trusted(event, 'settings')) {
      this.session.settings.hide();
      this.send(this.session.settings, CHANNELS.command, { kind: 'reset-player' });
    }
  };

  onClose = (event) => {
    if (this.trusted(event, 'float') && this.session.snapshot.phase === 'idle') {
      try {
        this.savePreferences();
      } catch (error) {
        console.error('Cannot save window position:', error.message);
      }
      this.session.floating.close();
    }
  };
}

module.exports = { WindowHandlers };
