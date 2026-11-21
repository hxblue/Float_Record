'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.PreferencesController = class PreferencesController {
  constructor({ $, audioCodec, desktop, labels, notify, state }) {
    this.$ = $;
    this.audioCodec = audioCodec;
    this.desktop = desktop;
    this.labels = labels;
    this.notify = notify;
    this.state = state;
  }

  setSource = (source) => {
    if (this.state.phase !== 'idle') {
      return;
    }
    this.state.source = Object.hasOwn(this.labels, source) ? source : 'mic';
    document.querySelectorAll('[data-source]').forEach((button) => {
      button.setAttribute('aria-pressed', String(button.dataset.source === this.state.source));
    });
    this.$('permissionNote').textContent = {
      mic: '开始录音时将请求麦克风权限。',
      system: '选择共享源时请勾选“共享音频”。捕获范围取决于浏览器与系统授权。',
      all: '需要分别授权共享音频和麦克风；两种音源将混合为一个录音文件。',
    }[this.state.source];
    if (this.desktop) {
      this.$('permissionNote').textContent = {
        mic: '使用系统麦克风许可。',
        system: '录制电脑播放的系统音频。',
        all: '混合麦克风和系统播放声音。',
      }[this.state.source];
    }
  };

  saveSettings = (showFeedback = false) => {
    this.state.autoOpen = this.$('autoOpen').checked;
    if (this.desktop) {
      this.desktop
        .savePreferences({
          source: this.state.source,
          autoOpen: this.state.autoOpen,
          outputFormat: this.state.outputFormat,
        })
        .then((saved) => {
          this.$('saveHint').textContent = saved
            ? '配置已保存在应用配置文件'
            : '配置保存失败，请结束录音后重试';
          if (showFeedback) {
            this.notify(saved ? '配置已保存。' : '配置保存失败。');
          }
        })
        .catch(() => this.notify('无法保存桌面配置。'));
      return;
    }
    try {
      localStorage.setItem(
        'float-record.settings.v1',
        JSON.stringify({
          source: this.state.source,
          autoOpen: this.state.autoOpen,
          outputFormat: this.state.outputFormat,
        }),
      );
      this.$('saveHint').textContent = '配置已保存在本机浏览器';
      if (showFeedback) {
        this.notify('配置已保存。');
      }
    } catch {
      this.$('saveHint').textContent = '配置仅在本次页面中生效';
      if (showFeedback) {
        this.notify('浏览器未允许保存配置。');
      }
    }
  };

  loadSettings = () => {
    try {
      const stored = localStorage.getItem('float-record.settings.v1');
      const legacy = JSON.parse(localStorage.getItem('frprefs') || '{}');
      const prefs = stored
        ? JSON.parse(stored)
        : { source: legacy.src || localStorage.getItem('src'), autoOpen: legacy.auto };
      this.state.autoOpen = typeof prefs.autoOpen === 'boolean' ? prefs.autoOpen : true;
      this.state.outputFormat = this.audioCodec.mimeFor(prefs.outputFormat, MediaRecorder)
        ? prefs.outputFormat
        : 'webm';
      this.$('outputFormat').value = this.state.outputFormat;
      this.setSource(prefs.source);
    } catch {
      this.setSource('mic');
    }
    this.$('autoOpen').checked = this.state.autoOpen;
  };

  configureDirectory = async (key, browse = false) => {
    if (!this.desktop) {
      return;
    }
    const input = this.$(key);
    input.disabled = true;
    try {
      const result = await this.desktop.directory({ key, browse, path: input.value });
      if (result.cancelled) {
        return false;
      }
      input.setAttribute('aria-invalid', String(!result.ok));
      this.$('directoryHint').textContent = result.ok
        ? '地址已校验并保存；仅后续录音使用新的存储地址。'
        : `地址未保存：${result.error}`;
      if (key === 'outboxPath') {
        this.$('handoffHint').textContent = result.ok
          ? this.state.handoffEnabled
            ? '交接目录已更新，交接保持启用，仅影响后续录音。'
            : '交接目录已保存；请显式启用外部文件交接。'
          : `交接目录未保存：${result.error}`;
      }
      if (result.ok) {
        this.state[key] = result.path;
        input.value = result.path;
      }
      return result.ok;
    } catch {
      input.setAttribute('aria-invalid', 'true');
      this.$('directoryHint').textContent = '目录操作失败，请重试。';
    } finally {
      input.disabled = false;
    }
  };

  applyDesktopPreferences = (value) => {
    this.setSource(value.source);
    this.state.autoOpen = value.autoOpen;
    this.$('autoOpen').checked = this.state.autoOpen;
    if (this.audioCodec.mimeFor(value.outputFormat, MediaRecorder)) {
      this.state.outputFormat = value.outputFormat;
    }
    this.$('outputFormat').value = this.state.outputFormat;
    for (const key of ['storagePath', 'downloadPath', 'outboxPath']) {
      if (typeof value[key] === 'string') {
        this.state[key] = value[key];
        this.$(key).value = value[key];
      }
    }
    this.state.handoffEnabled = value.handoffEnabled === true;
    this.$('handoffEnabled').checked = this.state.handoffEnabled;
    this.$('handoffEnabled').disabled = this.state.phase !== 'idle';
    this.$('handoffHint').textContent = this.state.handoffEnabled
      ? '交接已启用。outbox 是完成通知；仅 PCM WAV 供首轮消费者处理。'
      : '交接关闭。首轮消费者只接 PCM WAV；先选择 outbox，再显式启用。';
    this.$('saveHint').textContent = '配置保存在应用配置文件';
  };

  installHandoffToggle = () => {
    this.$('handoffEnabled').addEventListener('change', async () => {
      if (!this.desktop) {
        return;
      }
      const toggle = this.$('handoffEnabled'),
        desired = toggle.checked;
      toggle.disabled = true;
      try {
        if (
          desired &&
          this.$('outboxPath').value !== this.state.outboxPath &&
          !(await this.configureDirectory('outboxPath'))
        ) {
          toggle.checked = this.state.handoffEnabled;
          return;
        }
        const result = await this.desktop.configureHandoff({ enabled: desired });
        if (result.ok) {
          this.state.handoffEnabled = result.enabled;
        }
        toggle.checked = this.state.handoffEnabled;
        this.$('handoffHint').textContent = result.ok
          ? result.enabled
            ? '交接已启用。保存后发布本地清单；DSH 未联调，不能视为已转写。'
            : '交接已关闭；独立录音正常，已有清单和音频不删除。'
          : `交接配置未生效：${result.error}`;
      } catch {
        toggle.checked = this.state.handoffEnabled;
        this.$('handoffHint').textContent = '交接配置保存失败，请检查日志。';
      } finally {
        toggle.disabled = this.state.phase !== 'idle';
      }
    });
  };

  install = () => {
    this.$('saveSettings').addEventListener('click', async () => {
      if (this.desktop) {
        for (const key of ['storagePath', 'downloadPath', 'outboxPath']) {
          if (this.$(key).value !== this.state[key] && !(await this.configureDirectory(key))) {
            return;
          }
        }
      }
      this.saveSettings(true);
    });
    this.$('autoOpen').addEventListener('change', () => this.saveSettings());
    document.querySelectorAll('[data-source]').forEach((button) => {
      button.addEventListener('click', () => {
        this.setSource(button.dataset.source);
        this.saveSettings();
      });
    });
    this.$('outputFormat').addEventListener('change', () => {
      if (this.state.phase !== 'idle') {
        this.$('outputFormat').value = this.state.outputFormat;
        return;
      }
      this.state.outputFormat = this.$('outputFormat').value;
      this.saveSettings();
    });
    document
      .querySelectorAll('[data-browse]')
      .forEach((button) =>
        button.addEventListener('click', () =>
          this.configureDirectory(button.dataset.browse, true),
        ),
      );
    ['storagePath', 'downloadPath', 'outboxPath'].forEach((key) =>
      this.$(key).addEventListener('change', () => this.configureDirectory(key)),
    );
    this.installHandoffToggle();
    document.querySelectorAll('[data-open-folder]').forEach((button) =>
      button.addEventListener('click', async () => {
        try {
          const result = await this.desktop.openFolder(button.dataset.openFolder);
          if (!result.ok) {
            this.notify(`无法打开文件夹：${result.error}`);
          }
        } catch {
          this.notify('无法打开文件夹。');
        }
      }),
    );
  };
};
