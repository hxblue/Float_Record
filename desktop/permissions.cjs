'use strict';
function mediaAllowed({ permission, trusted, phase, mediaTypes, mediaType, systemSource }) {
  if (!trusted || !['starting', 'recording', 'paused'].includes(phase)) {
    return false;
  }
  if (permission === 'display-capture') {
    return phase === 'starting' && systemSource === true;
  }
  if (permission !== 'media') {
    return false;
  }
  if (mediaTypes) {
    return (
      Array.isArray(mediaTypes) &&
      mediaTypes.length > 0 &&
      mediaTypes.every((type) => type === 'audio')
    );
  }
  return mediaType === 'audio';
}
module.exports = { mediaAllowed };
