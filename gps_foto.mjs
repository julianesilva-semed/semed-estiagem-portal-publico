// Leitura local das coordenadas GPS EXIF em JPG, PNG (eXIf) e WebP (EXIF).
function readTiffGps(bytes) {
  if (bytes.length < 8) return null;
  const order = bytes.toString('ascii', 0, 2);
  if (order !== 'II' && order !== 'MM') return null;
  const little = order === 'II';
  const u16 = offset => offset >= 0 && offset + 2 <= bytes.length ?
    (little ? bytes.readUInt16LE(offset) : bytes.readUInt16BE(offset)) : null;
  const u32 = offset => offset >= 0 && offset + 4 <= bytes.length ?
    (little ? bytes.readUInt32LE(offset) : bytes.readUInt32BE(offset)) : null;
  if (u16(2) !== 42) return null;

  function entries(ifdOffset) {
    const count = u16(ifdOffset);
    if (count === null || count > 1024 || ifdOffset + 2 + count * 12 > bytes.length) return null;
    const result = new Map();
    for (let index = 0; index < count; index++) {
      const at = ifdOffset + 2 + index * 12;
      const tag = u16(at), type = u16(at + 2), size = u32(at + 4);
      const unit = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }[type];
      if (!unit || size === null || size > 1024) continue;
      const length = unit * size;
      const position = length <= 4 ? at + 8 : u32(at + 8);
      if (position === null || position + length > bytes.length) continue;
      result.set(tag, { type, size, position });
    }
    return result;
  }

  const main = entries(u32(4));
  const gpsPointer = main?.get(0x8825);
  if (!gpsPointer || gpsPointer.type !== 4) return null;
  const gps = entries(u32(gpsPointer.position));
  if (!gps) return null;
  const ref = tag => {
    const value = gps.get(tag);
    return value?.type === 2 ? bytes.toString('ascii', value.position, value.position + value.size).replace(/\0/g, '').trim().toUpperCase() : null;
  };
  const coordinate = tag => {
    const value = gps.get(tag);
    if (value?.type !== 5 || value.size !== 3) return null;
    const parts = [];
    for (let index = 0; index < 3; index++) {
      const numerator = u32(value.position + index * 8);
      const denominator = u32(value.position + index * 8 + 4);
      if (numerator === null || !denominator) return null;
      parts.push(numerator / denominator);
    }
    return parts[0] + parts[1] / 60 + parts[2] / 3600;
  };
  const latitudeRef = ref(1), longitudeRef = ref(3);
  let latitude = coordinate(2), longitude = coordinate(4);
  if (!['N', 'S'].includes(latitudeRef) || !['E', 'W'].includes(longitudeRef) || latitude === null || longitude === null) return null;
  if (latitudeRef === 'S') latitude = -latitude;
  if (longitudeRef === 'W') longitude = -longitude;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude, longitude, source: 'exif' };
}

export function extractPhotoGps(input) {
  const bytes = Buffer.from(input);
  try {
    if (bytes.length >= 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
      for (let at = 2; at + 4 < bytes.length;) {
        if (bytes[at] !== 0xff) break;
        const marker = bytes[at + 1];
        if (marker === 0xda || marker === 0xd9) break;
        const length = bytes.readUInt16BE(at + 2);
        if (length < 2 || at + 2 + length > bytes.length) break;
        if (marker === 0xe1 && bytes.toString('ascii', at + 4, at + 10) === 'Exif\0\0') {
          return readTiffGps(bytes.subarray(at + 10, at + 2 + length));
        }
        at += 2 + length;
      }
    }
    if (bytes.length >= 12 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
      for (let at = 8; at + 12 <= bytes.length;) {
        const length = bytes.readUInt32BE(at);
        if (at + 12 + length > bytes.length) break;
        if (bytes.toString('ascii', at + 4, at + 8) === 'eXIf') return readTiffGps(bytes.subarray(at + 8, at + 8 + length));
        at += 12 + length;
      }
    }
    if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') {
      for (let at = 12; at + 8 <= bytes.length;) {
        const length = bytes.readUInt32LE(at + 4);
        if (at + 8 + length > bytes.length) break;
        if (bytes.toString('ascii', at, at + 4) === 'EXIF') {
          let tiff = bytes.subarray(at + 8, at + 8 + length);
          if (tiff.toString('ascii', 0, 6) === 'Exif\0\0') tiff = tiff.subarray(6);
          return readTiffGps(tiff);
        }
        at += 8 + length + (length % 2);
      }
    }
  } catch { return null; }
  return null;
}
