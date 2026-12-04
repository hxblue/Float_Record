'use strict';

const assert = require('node:assert/strict');

function createTrack(tracks) {
  return class Track extends EventTarget {
    constructor(kind) {
      super();
      this.kind = kind;
      this.stopped = false;
      tracks.push(this);
    }

    stop() {
      this.stopped = true;
    }

    end() {
      this.dispatchEvent(new Event('ended'));
    }
  };
}

function createStream(Track) {
  return class Stream {
    constructor(items = [new Track('audio')]) {
      this.tracks = items;
    }

    getTracks() {
      return this.tracks;
    }

    getAudioTracks() {
      return this.tracks.filter((track) => track.kind === 'audio');
    }
  };
}

function createRecorder(options, media) {
  return class Recorder extends EventTarget {
    static isTypeSupported(type) {
      return !options.unsupportedMime && type.startsWith('audio/webm');
    }

    constructor(stream, prefs) {
      super();
      this.stream = stream;
      this.mimeType = prefs.mimeType;
      this.state = 'inactive';
      media.recorder = this;
    }

    start() {
      assert.equal(this.state, 'inactive');
      this.state = 'recording';
      media.actions.push('start');
    }

    pause() {
      assert.equal(this.state, 'recording');
      this.state = 'paused';
      media.actions.push('pause');
    }

    resume() {
      assert.equal(this.state, 'paused');
      this.state = 'recording';
      media.actions.push('resume');
    }

    stop() {
      assert.notEqual(this.state, 'inactive');
      this.state = 'inactive';
      media.actions.push('stop');
      const event = new Event('dataavailable');
      event.data = new Blob(['synthetic-test-audio']);
      this.dispatchEvent(event);
      queueMicrotask(() => this.dispatchEvent(new Event('stop')));
    }
  };
}

function createContext(media, Stream) {
  return class Context {
    constructor() {
      this.closed = false;
      this.connections = [];
      this.processors = [];
      this.sampleRate = 48000;
      media.contexts.push(this);
    }

    createMediaStreamDestination() {
      return { stream: new Stream() };
    }

    createAnalyser() {
      return { frequencyBinCount: 128, getByteFrequencyData: (bins) => bins.fill(160) };
    }

    createMediaStreamSource(stream) {
      return { connect: (target) => this.connections.push({ stream, target }), disconnect() {} };
    }

    createScriptProcessor() {
      const processor = { connect() {}, disconnect() {}, onaudioprocess: null };
      this.processors.push(processor);
      return processor;
    }

    createGain() {
      return { gain: { value: 1 }, connect() {}, disconnect() {} };
    }

    async resume() {}

    async close() {
      this.closed = true;
    }
  };
}

function createMedia(options) {
  const media = { actions: [], tracks: [], contexts: [], recorder: null };
  media.Track = createTrack(media.tracks);
  media.Stream = createStream(media.Track);
  media.Recorder = createRecorder(options, media);
  media.Context = createContext(media, media.Stream);
  media.Context.prototype.decodeAudioData = async () => ({
    numberOfChannels: 1,
    length: 4,
    sampleRate: 48000,
    getChannelData: () => new Float32Array([0, -0.5, 0.5, 1]),
  });
  media.navigator = {
    mediaDevices: {
      getUserMedia: async () => {
        media.actions.push('request-mic');
        if (options.micPromise) {
          return options.micPromise;
        }
        if (options.denyMic) {
          throw new DOMException('Denied', 'NotAllowedError');
        }
        return new media.Stream();
      },
      getDisplayMedia: async () => {
        media.actions.push('request-display');
        return new media.Stream(
          options.noSystemAudio
            ? [new media.Track('video')]
            : [new media.Track('video'), new media.Track('audio')],
        );
      },
    },
  };
  return media;
}
module.exports = { createMedia };
