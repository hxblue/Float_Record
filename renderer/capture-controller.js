'use strict';

// Dependencies are injected by app.js; methods stay bound for DOM/media callbacks.
window.FloatRecord.CaptureController = class CaptureController {
  constructor({
    $,
    dictation,
    guidance,
    animateWaveform,
    audioCodec,
    bars,
    finishRecording,
    freezeTimer,
    labels,
    notify,
    setPhase,
    startTimer,
    state,
  }) {
    this.$ = $;
    this.dictation = dictation;
    this.guidance = guidance;
    this.animateWaveform = animateWaveform;
    this.audioCodec = audioCodec;
    this.bars = bars;
    this.finishRecording = finishRecording;
    this.freezeTimer = freezeTimer;
    this.labels = labels;
    this.notify = notify;
    this.setPhase = setPhase;
    this.startTimer = startTimer;
    this.state = state;
  }

  cleanupCapture = () => {
    this.guidance?.seal();
    cancelAnimationFrame(this.state.animation);
    this.state.animation = null;
    this.state.streams.forEach((stream) => stream.getTracks().forEach((track) => track.stop()));
    this.state.streams = [];
    if (this.state.context) {
      this.state.context.close().catch((error) => {
        if (error.code !== 'ENOENT') {
          console.error('RESOURCE_CLEANUP_FAILED:', error.message);
        }
      });
    }
    this.state.context = null;
    this.state.analyser = null;
    this.bars.forEach((bar) => {
      bar.style.height = '3px';
    });
  };

  captureAudio = async (request) => {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      throw new Error('当前浏览器不支持录音。请在支持录音的浏览器中打开。');
    }
    const acquire = async (promise) => {
      const stream = await promise;
      if (request !== this.state.request || this.state.closed) {
        stream.getTracks().forEach((track) => track.stop());
        throw new DOMException('录音已取消', 'AbortError');
      }
      this.state.streams.push(stream);
      return stream;
    };
    const inputs = [];
    if (this.state.recordingSource !== 'mic') {
      if (!navigator.mediaDevices.getDisplayMedia) {
        throw new Error('此环境不支持共享音频。');
      }
      const display = await acquire(
        navigator.mediaDevices.getDisplayMedia({ video: true, audio: true }),
      );
      if (!display.getAudioTracks().length) {
        throw new Error('未获取共享音频。请选择支持音频的共享源并勾选“共享音频”。');
      }
      inputs.push(new MediaStream(display.getAudioTracks()));
      display.getTracks().forEach((track) =>
        track.addEventListener(
          'ended',
          () => {
            if (
              request === this.state.request &&
              ['recording', 'paused'].includes(this.state.phase)
            ) {
              this.notify('共享已结束，录音已停止。');
              this.stopRecording();
            }
          },
          { once: true },
        ),
      );
    }
    if (this.state.recordingSource !== 'system') {
      const mic = await acquire(navigator.mediaDevices.getUserMedia({ audio: true }));
      inputs.push(mic);
      mic.getAudioTracks().forEach((track) =>
        track.addEventListener(
          'ended',
          () => {
            if (['recording', 'paused'].includes(this.state.phase)) {
              this.stopRecording();
            }
          },
          { once: true },
        ),
      );
    }
    return this.mixInputs(inputs);
  };

  mixInputs = async (inputs) => {
    this.state.context =
      this.state.purpose === 'dictation'
        ? new AudioContext({ sampleRate: 16000 })
        : new AudioContext();
    const destination = this.state.context.createMediaStreamDestination();
    this.state.analyser = this.state.context.createAnalyser();
    this.state.analyser.fftSize = 256;
    this.state.analyser.smoothingTimeConstant = 0.75;
    inputs.forEach((input) => {
      const source = this.state.context.createMediaStreamSource(input);
      source.connect(destination);
      source.connect(this.state.analyser);
    });
    await this.state.context.resume();
    // Neither the microphone nor the analyser is connected to speakers.
    return destination.stream;
  };

  createRecorder = (stream) => {
    const mime = this.audioCodec.mimeFor(this.state.recordingFormat, MediaRecorder);
    if (!mime) {
      throw new Error('此浏览器不支持所选录音格式。');
    }
    const recorder = new MediaRecorder(stream, { mimeType: mime });
    this.state.recorder = recorder;
    this.state.chunks = [];
    recorder.addEventListener('dataavailable', (event) => {
      if (this.state.recorder === recorder && event.data.size && !this.state.inputId) {
        this.state.chunks.push(event.data);
      }
    });
    recorder.addEventListener(
      'stop',
      () => {
        if (this.state.recorder === recorder) {
          this.finishRecording();
        }
      },
      { once: true },
    );
    recorder.addEventListener('error', () => {
      if (this.state.recorder !== recorder) {
        return;
      }
      this.notify('录音中断，正在保存已捕获的内容。');
      if (['recording', 'paused'].includes(this.state.phase)) {
        this.stopRecording();
      }
    });
    return recorder;
  };

  async openCapture(request, task, inputId) {
    if (!task && this.guidance?.available) {
      await this.guidance.open();
      if (request !== this.state.request || this.state.closed) {
        throw new DOMException('已取消', 'AbortError');
      }
    }
    if (inputId) {
      // Acquire the mic while ASR connects. The main process buffers these first PCM frames.
      let failure;
      this.dictation.open().catch((error) => {
        failure = error;
        if (this.state.inputId === inputId && this.state.phase === 'recording') {
          this.notify(error.message);
          this.stopRecording();
        }
      });
      const stream = await this.captureAudio(request);
      if (failure) {
        throw failure;
      }
      return stream;
    }
    if (task) {
      await this.dictation.open();
      if (request !== this.state.request) {
        throw new DOMException('已取消', 'AbortError');
      }
    }
    return this.captureAudio(request);
  }

  startRecording = async (purpose = 'recording', inputId = null) => {
    if (this.state.phase !== 'idle' || this.state.closed) {
      return;
    }
    const request = ++this.state.request;
    this.state.purpose = purpose;
    this.state.inputId = inputId;
    const task = purpose === 'dictation';
    if (task) {
      this.dictation.begin(inputId);
    }
    this.state.recordingSource = task ? 'mic' : this.state.source;
    this.state.recordingFormat = this.state.outputFormat;
    this.setPhase('starting');
    try {
      const stream = await this.openCapture(request, task, inputId);
      if (request !== this.state.request || this.state.closed) {
        throw new DOMException('已取消', 'AbortError');
      }
      const recorder = this.createRecorder(stream);
      this.state.elapsed = 0;
      this.state.recordingStarted = new Date();
      this.$('sourceCaption').textContent = this.labels[this.state.recordingSource];
      if (task) {
        this.dictation.attach();
      } else {
        this.guidance?.attach(stream);
      }
      recorder.start(250);
      this.setPhase('recording');
      this.startTimer();
      this.animateWaveform();
    } catch (error) {
      if (task) {
        await this.dictation.seal();
      }
      this.cleanupCapture();
      this.state.recorder = null;
      this.setPhase('idle');
      if (error.name !== 'AbortError') {
        this.notify(
          error.name === 'NotAllowedError'
            ? '未获得录音权限，录音未开始。'
            : `无法录音：${error.message}`,
        );
      }
    }
  };

  toggleRecording = () => {
    if (this.state.phase === 'idle') {
      return this.startRecording();
    }
    if (this.state.phase === 'recording') {
      this.guidance?.seal('paused');
      if (this.state.purpose === 'dictation') {
        this.dictation.seal();
      }
      this.state.recorder.pause();
      this.freezeTimer();
      this.setPhase('paused');
      this.animateWaveform();
    } else if (this.state.phase === 'paused') {
      if (this.state.purpose === 'dictation') {
        if (!this.resuming) {
          this.resuming = this.resumeDictation().finally(() => {
            this.resuming = null;
          });
        }
        return this.resuming;
      }
      this.state.recorder.resume();
      this.guidance?.resume(this.state.recorder.stream);
      this.setPhase('recording');
      this.startTimer();
      this.animateWaveform();
    }
  };

  resumeDictation = async () => {
    try {
      await this.dictation.open();
      if (this.state.phase !== 'paused') {
        await this.dictation.seal();
        return;
      }
      this.dictation.attach();
      this.state.recorder.resume();
      this.setPhase('recording');
      this.startTimer();
      this.animateWaveform();
    } catch (error) {
      await this.dictation.seal();
      this.notify('无法继续口述：' + error.message);
    }
  };

  completeDictation = async () => {
    await this.resuming;
    return this.dictation.complete();
  };

  stopRecording = () => {
    if (this.state.phase === 'starting') {
      ++this.state.request;
      // Keep the start lock until the outstanding permission request settles.
      this.notify('已取消启动，等待授权窗口关闭。');
      return;
    }
    if (!['recording', 'paused'].includes(this.state.phase)) {
      return;
    }
    this.freezeTimer();
    this.guidance?.seal();
    this.setPhase('stopping');
    cancelAnimationFrame(this.state.animation);
    if (this.state.recorder.state !== 'inactive') {
      this.state.recorder.stop();
    }
  };
};
