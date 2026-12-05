'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.StatusView = class StatusView {
  constructor({ $, closeSettings, connection, desktop, state }) {
    this.$ = $;
    this.closeSettings = closeSettings;
    this.connection = connection;
    this.desktop = desktop;
    this.state = state;
    this.frameInteractions = {
      upper: { pointer: false, focus: false },
      middle: { pointer: false, focus: false },
      lower: { pointer: false, focus: false },
      leftUpper: { pointer: false, focus: false },
      leftMiddle: { pointer: false, focus: false },
      leftLower: { pointer: false, focus: false },
    };
  }

  notify = (message) => {
    this.$('toast').textContent = message;
    this.$('toast').classList.add('show');
    clearTimeout(this.notify.timer);
    this.notify.timer = setTimeout(() => this.$('toast').classList.remove('show'), 2800);
  };

  formatTime = (seconds) => {
    const total = Math.max(0, Math.floor(seconds));
    return [Math.floor(total / 3600), Math.floor((total % 3600) / 60), total % 60]
      .map((part) => String(part).padStart(2, '0'))
      .join(':');
  };

  setPhase = (phase) => {
    window.FloatContracts.transition(this.state, phase);
    if (phase === 'idle') {
      this.state.purpose = 'recording';
      this.state.inputId = null;
    }
    const task = this.state.purpose === 'dictation';
    this.$('floatModule').dataset.purpose = this.state.purpose;
    this.$('recordingPanel').hidden = Boolean(this.state.inputId);
    if (phase !== 'idle') {
      this.closeSettings(false);
    }
    this.$('floatModule').dataset.state = phase;
    this.updateRingControls();
    this.updateFrameExtensions();
    const expanded = task || ['recording', 'paused', 'stopping'].includes(phase);
    this.$('recordingPanel').setAttribute(
      'aria-hidden',
      String(!expanded || Boolean(this.state.inputId)),
    );
    const text = {
      idle: '准备录音',
      starting: '等待录音授权',
      recording: '正在录音',
      paused: '录音已暂停',
      stopping: '正在保存录音',
    }[phase];
    this.$('recordingLabel').textContent = task
      ? {
          starting: '连接转写',
          recording: this.state.inputId ? '输入框口述' : '实时口述',
          paused: '口述已暂停',
          stopping: this.state.inputId ? '正在整理' : '保存口述稿',
        }[phase]
      : text;
    this.$('recordingPanel').setAttribute('aria-label', task ? '任务口述实时字幕' : '录音状态');
    this.$('liveStatus').textContent = this.$('recordingLabel').textContent;
    this.$('logoControl').setAttribute(
      'aria-label',
      {
        idle: '开始录音；快速双击结束录音',
        starting: '等待录音授权',
        recording: '暂停录音；快速双击结束录音',
        paused: '恢复录音；快速双击结束录音',
        stopping: '正在保存录音',
      }[phase],
    );
    document.querySelectorAll('[data-source]').forEach((button) => {
      button.disabled = phase !== 'idle';
    });
    this.$('outputFormat').disabled = phase !== 'idle';
    this.$('handoffEnabled').disabled = !this.desktop || phase !== 'idle';
    this.publishDesktopState();
  };

  publishDesktopState = () => {
    if (!this.connection.ready || this.desktop?.role !== 'float') {
      return;
    }
    this.desktop.publish({
      phase: this.state.phase,
      purpose: this.state.purpose,
      dictationId: this.state.dictationId,
      source: this.state.source,
      autoOpen: this.state.autoOpen,
      outputFormat: this.state.outputFormat,
      records: this.state.records.map(({ id, name, url, duration, source, blob }) => ({
        id,
        name,
        url,
        duration,
        source,
        size: blob.size,
      })),
    });
  };

  updateRingControls = () => {
    const controls = [
      [
        this.$('taskDictate'),
        this.state.phase === 'idle'
          ? '开始任务口述（实时转写）'
          : this.state.purpose === 'dictation'
            ? '结束任务口述'
            : '会议录音中',
        this.desktop?.role !== 'float' ||
          (this.state.phase !== 'idle' &&
            (this.state.purpose !== 'dictation' || this.state.phase === 'stopping')),
        this.state.phase === 'idle' ? 'dictate' : 'stop',
      ],
      [
        this.$('closeFloat'),
        this.state.phase === 'paused'
          ? '恢复录音'
          : this.state.phase === 'idle'
            ? '关闭悬浮窗'
            : '录音期间不可关闭悬浮窗',
        !['idle', 'paused'].includes(this.state.phase),
        this.state.phase === 'paused' ? 'start' : 'close',
      ],
      [
        this.$('openSettings'),
        this.state.phase === 'recording'
          ? '暂停录音'
          : this.state.phase === 'idle'
            ? '打开设置面板'
            : '录音期间不可打开设置',
        !['idle', 'recording'].includes(this.state.phase),
        this.state.phase === 'recording' ? 'pause' : 'settings',
      ],
    ];
    controls.forEach(([control, label, disabled, action]) => {
      control.setAttribute('aria-label', label);
      control.setAttribute('aria-disabled', String(disabled));
      control.querySelector('title').textContent = label;
      control.dataset.action = action;
    });
    const middleLabel = {
      idle: '开始录音',
      starting: '取消启动录音',
      recording: '结束录音',
      paused: '结束录音',
      stopping: '正在保存录音',
    }[this.state.phase];
    this.$('toggleCapture').setAttribute('aria-label', middleLabel);
    this.$('toggleCapture').dataset.action = this.state.phase === 'idle' ? 'start' : 'stop';
    this.$('toggleCapture').querySelector('title').textContent = middleLabel;
    this.$('toggleCapture').setAttribute('aria-disabled', String(this.state.phase === 'stopping'));
    if (this.state.phase === 'idle') {
      this.$('openSettings').setAttribute('aria-controls', 'settingsPanel');
    } else {
      this.$('openSettings').removeAttribute('aria-controls');
    }
  };

  updateFrameExtensions = () => {
    const phase = this.state.phase;
    const rings = [
      ['middle', 'toggleCapture'],
      ['upper', 'closeFloat'],
      ['lower', 'openSettings'],
      ['leftUpper', 'taskDictate'],
      ['leftMiddle', 'taskDrafts'],
      ['leftLower', 'openProjects'],
    ].filter(([, id]) => this.$(id).getAttribute('aria-disabled') === 'false');
    const pick = (kind) => rings.find(([side]) => this.frameInteractions[side][kind]);
    const [side, id] = pick('pointer') || pick('focus') || ['', null];
    const icon = id ? this.$(id).dataset.action : '';
    const labels = {
      close: '退出应用',
      start: phase === 'paused' ? '恢复录音' : '开始录音',
      stop:
        phase === 'starting'
          ? '取消启动'
          : this.state.purpose === 'dictation'
            ? '结束口述'
            : '结束录音',
      pause: '暂停录音',
      settings: '偏好设置',
      dictate: '任务口述',
      tasks: '任务面板',
      projects: '售前项目',
    };
    this.$('actionLabel').textContent = labels[icon] || '';
    const hub = this.$('floatModule');
    if (hub.dataset.preview !== icon || hub.dataset.previewSide !== side) {
      hub.dataset.preview = icon;
      hub.dataset.previewSide = side;
    }
  };
};
