'use strict';

// Inspect actual bytes. Compressed metadata remains null unless verified.
function inspectAudio(data) {
  const unknown = {
    container: 'unknown',
    codec: null,
    durationMs: null,
    sampleRateHz: null,
    channels: null,
    bitsPerSample: null,
  };
  const text = (offset, length) => data.toString('ascii', offset, offset + length);
  if (data.length >= 12 && text(0, 4) === 'RIFF' && text(8, 4) === 'WAVE') {
    return inspectWave(data, unknown);
  }
  if (data.length >= 4 && data.readUInt32BE(0) === 0x1a45dfa3) {
    return inspectWebm(data, unknown);
  }

  if (data.length >= 27 && text(0, 4) === 'OggS') {
    const packet = 27 + data[26];
    return {
      ...unknown,
      container: 'ogg',
      codec: data.length >= packet + 8 && text(packet, 8) === 'OpusHead' ? 'opus' : null,
    };
  }
  if (data.length >= 12 && text(4, 4) === 'ftyp') {
    return { ...unknown, container: 'mp4' };
  }
  return unknown;
}

function inspectWave(data, unknown) {
  const text = (offset, length) => data.toString('ascii', offset, offset + length);

  const result = { ...unknown, container: 'wav' };
  const end = data.readUInt32LE(4) + 8;
  if (end !== data.length) {
    return result;
  }
  let format = null,
    dataBytes = 0,
    foundData = false;
  let offset = 12;
  for (; offset + 8 <= end;) {
    const tag = text(offset, 4),
      size = data.readUInt32LE(offset + 4),
      start = offset + 8;
    if (start + size > end) {
      return result;
    }
    if (tag === 'fmt ' && size >= 16) {
      if (format) {
        return result;
      }
      format = {
        code: data.readUInt16LE(start),
        channels: data.readUInt16LE(start + 2),
        rate: data.readUInt32LE(start + 4),
        byteRate: data.readUInt32LE(start + 8),
        block: data.readUInt16LE(start + 12),
        bits: data.readUInt16LE(start + 14),
      };
    }
    if (tag === 'data') {
      dataBytes += size;
      foundData = true;
    }
    offset = start + size + (size % 2);
    if (offset > end) {
      return result;
    }
  }

  return waveMetadata({ offset, end, format, foundData, dataBytes, result });
}
function waveMetadata({ offset, end, format, foundData, dataBytes, result }) {
  if (
    offset !== end ||
    !format ||
    !foundData ||
    !dataBytes ||
    format.code !== 1 ||
    ![8, 16, 24, 32].includes(format.bits) ||
    format.channels < 1 ||
    !format.rate
  ) {
    return result;
  }
  if (
    format.block !== (format.channels * format.bits) / 8 ||
    format.byteRate !== format.rate * format.block ||
    dataBytes % format.block
  ) {
    return result;
  }
  return {
    container: 'wav',
    codec: format.bits === 8 ? 'pcm_u8' : `pcm_s${format.bits}le`,
    durationMs: (dataBytes / format.block / format.rate) * 1000,
    sampleRateHz: format.rate,
    channels: format.channels,
    bitsPerSample: format.bits,
  };
}
function inspectWebm(data, unknown) {
  const text = (offset, length) => data.toString('ascii', offset, offset + length);

  // Matroska also starts with EBML. Walk the bounded header's elements rather
  // than searching arbitrary payload bytes for a coincidental 'webm' string.
  const integer = (offset, retainMarker = false) => {
    if (offset >= data.length) {
      return null;
    }
    let length = 1,
      marker = 0x80;
    while (marker && !(data[offset] & marker)) {
      marker >>= 1;
      length++;
    }
    if (!marker || length > (retainMarker ? 4 : 8) || offset + length > data.length) {
      return null;
    }
    let value = retainMarker ? data[offset] : data[offset] & (marker - 1);
    for (let index = 1; index < length; index++) {
      value = value * 256 + data[offset + index];
    }
    return Number.isSafeInteger(value) ? { value, length } : null;
  };
  const size = integer(4);
  if (!size) {
    return unknown;
  }
  const end = 4 + size.length + size.value;
  if (end > data.length || end > 4096) {
    return unknown;
  }
  for (let offset = 4 + size.length; offset < end;) {
    const id = integer(offset, true);
    if (!id) {
      return unknown;
    }
    const length = integer(offset + id.length);
    if (!length) {
      return unknown;
    }
    const start = offset + id.length + length.length;
    if (start + length.value > end) {
      return unknown;
    }
    if (id.value === 0x4282) {
      return length.value === 4 && text(start, 4) === 'webm'
        ? { ...unknown, container: 'webm' }
        : unknown;
    }
    offset = start + length.value;
  }
  return unknown;
}

module.exports = { inspectAudio };
