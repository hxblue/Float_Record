'use strict';

window.ServiceSettingsView = class ServiceSettingsView {
  constructor(api, refresh, notice) {
    this.api = api;
    this.refresh = refresh;
    this.notice = notice;
    this.$ = (id) => document.getElementById(id);
  }

  message(text, isError = false) {
    const status = this.$('serviceSettingsStatus');
    status.textContent = text;
    status.classList.toggle('error', isError);
  }

  render(settings) {
    this.settings = settings;
    this.$('serviceProvider').value = settings.provider;
    this.$('serviceBaseUrl').value = settings.baseUrl;
    this.$('serviceModel').value = settings.model;
    for (const name of ['Dashscope', 'Model']) {
      const input = this.$('service' + name + 'Key');
      input.value = '';
      input.placeholder = settings['has' + name + 'Key']
        ? '已保存；留空保留原 Key'
        : '粘贴 API Key';
      this.$('clear' + name + 'Key').checked = false;
      this.$('clear' + name + 'Key').disabled = !settings['has' + name + 'Key'];
    }
    this.$('serviceBaseUrl').readOnly = settings.provider === 'deepseek';
    this.$('saveServiceSettings').disabled = !!settings.warning;
    this.message(
      settings.warning || '密钥仅保存在此电脑，保存后新任务立即使用。',
      !!settings.warning,
    );
  }

  open = async (message) => {
    if (this.loading || this.pending) {
      return;
    }
    this.loading = true;
    try {
      const result = await this.api.readServiceSettings();
      if (!result.ok) {
        throw new Error(result.error);
      }
      this.render(result.settings);
      if (typeof message === 'string' && message) {
        this.message(message, true);
      }
      if (!this.$('serviceSettingsDialog').open) {
        this.$('serviceSettingsDialog').showModal();
      }
    } catch (error) {
      this.notice(error.message || '无法读取服务配置，请重试。');
    } finally {
      this.loading = false;
    }
  };

  async save(event) {
    event.preventDefault();
    if (this.pending) {
      return;
    }
    this.pending = true;
    this.$('saveServiceSettings').disabled = true;
    this.$('closeServiceSettings').disabled = true;
    try {
      const result = await this.api.saveServiceSettings({
        revision: this.settings.revision,
        provider: this.$('serviceProvider').value,
        baseUrl: this.$('serviceBaseUrl').value,
        model: this.$('serviceModel').value,
        dashscopeKey: this.$('serviceDashscopeKey').value,
        modelKey: this.$('serviceModelKey').value,
        clearDashscopeKey: this.$('clearDashscopeKey').checked,
        clearModelKey: this.$('clearModelKey').checked,
      });
      if (!result.ok) {
        throw new Error(result.error);
      }
      this.render(result.settings);
      this.message('已保存。新任务使用此配置，无需重启；服务连接将在使用时验证。');
      await this.refresh();
    } catch (error) {
      this.message(error.message || '保存未完成，请重试。', true);
    } finally {
      this.pending = false;
      this.$('saveServiceSettings').disabled = !!this.settings?.warning;
      this.$('closeServiceSettings').disabled = false;
    }
  }

  install() {
    const dialog = this.$('serviceSettingsDialog');
    this.$('configureServices').addEventListener('click', this.open);
    this.$('serviceSettingsForm').addEventListener('submit', (event) => this.save(event));
    this.$('closeServiceSettings').addEventListener('click', () => dialog.close());
    dialog.addEventListener('cancel', (event) => {
      if (this.pending) {
        event.preventDefault();
      }
    });
    dialog.addEventListener('close', () => {
      this.$('serviceDashscopeKey').value = this.$('serviceModelKey').value = '';
    });
    this.$('serviceProvider').addEventListener('change', (event) => {
      const direct = event.target.value === 'deepseek';
      this.$('serviceBaseUrl').readOnly = direct;
      this.$('serviceBaseUrl').value = direct ? 'https://api.deepseek.com' : '';
      this.$('serviceModel').value = direct ? 'deepseek-flash' : '';
      this.$('serviceModelKey').value = '';
      this.$('serviceModelKey').placeholder = '填写所选服务的 API Key';
      this.message('请填写所选服务的地址、模型和 Key。');
    });
    const unsubscribe = this.api.onServiceSettings(this.open);
    window.addEventListener('beforeunload', unsubscribe, { once: true });
  }
};
