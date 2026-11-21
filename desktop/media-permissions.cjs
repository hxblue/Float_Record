'use strict';

const { desktopCapturer, session: electronSession } = require('electron');

const { mediaAllowed } = require('./permissions.cjs');

class MediaPermissions {
  constructor({ session, entryURL }) {
    this.session = session;
    this.entryURL = entryURL;
  }

  localMedia = (webContents, permission, details = {}) => {
    const { floating, snapshot } = this.session;
    return mediaAllowed({
      permission,
      phase: snapshot.phase,
      trusted:
        !!floating &&
        webContents === floating.webContents &&
        webContents.mainFrame.url.split('?')[0] === this.entryURL &&
        details.isMainFrame !== false &&
        (!details.requestingUrl || details.requestingUrl.split('?')[0] === this.entryURL),
      mediaTypes: details.mediaTypes,
      mediaType: details.mediaType,
      systemSource: snapshot.source === 'system' || snapshot.source === 'all',
    });
  };

  canCapture = (request) => {
    const { floating, snapshot } = this.session;
    return (
      !!floating &&
      request.frame === floating.webContents.mainFrame &&
      snapshot.phase === 'starting' &&
      ['system', 'all'].includes(snapshot.source)
    );
  };

  displayMedia = async (request, callback) => {
    if (!this.canCapture(request)) {
      callback({});
      return;
    }
    try {
      // Recheck after async enumeration: cancellation or window closure revokes access.
      const captures = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 0, height: 0 },
      });
      if (!captures.length || !this.canCapture(request)) {
        callback({});
        return;
      }
      callback({ video: captures[0], audio: 'loopback' });
    } catch (error) {
      console.error('SYSTEM_AUDIO_REQUEST_FAILED:', error.message);
      callback({});
    }
  };

  install = () => {
    electronSession.defaultSession.setPermissionCheckHandler(
      (webContents, permission, _origin, details) =>
        this.localMedia(webContents, permission, details),
    );
    electronSession.defaultSession.setPermissionRequestHandler(
      (webContents, permission, callback, details) =>
        callback(this.localMedia(webContents, permission, details)),
    );
    electronSession.defaultSession.setDisplayMediaRequestHandler(this.displayMedia);
  };
}
module.exports = { MediaPermissions };
