import assert from 'node:assert/strict';
import { extractPhotoGps } from './gps_foto.mjs';

const tiff = Buffer.alloc(152);
tiff.write('II', 0, 'ascii');
tiff.writeUInt16LE(42, 2);
tiff.writeUInt32LE(8, 4);
tiff.writeUInt16LE(1, 8);
tiff.writeUInt16LE(0x8825, 10);
tiff.writeUInt16LE(4, 12);
tiff.writeUInt32LE(1, 14);
tiff.writeUInt32LE(26, 18);
tiff.writeUInt16LE(4, 26);
function tag(at, id, type, count, value) {
  tiff.writeUInt16LE(id, at);
  tiff.writeUInt16LE(type, at + 2);
  tiff.writeUInt32LE(count, at + 4);
  tiff.writeUInt32LE(value, at + 8);
}
tag(28, 1, 2, 2, 'S'.charCodeAt(0));
tag(40, 2, 5, 3, 80);
tag(52, 3, 2, 2, 'W'.charCodeAt(0));
tag(64, 4, 5, 3, 104);
for (const [offset, values] of [[80, [3, 2, 30]], [104, [60, 12, 0]]]) {
  values.forEach((value, index) => {
    tiff.writeUInt32LE(value, offset + index * 8);
    tiff.writeUInt32LE(1, offset + index * 8 + 4);
  });
}

const exif = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
const jpegLength = Buffer.alloc(2);
jpegLength.writeUInt16BE(exif.length + 2);
const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1]), jpegLength, exif, Buffer.from([0xff, 0xd9])]);
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const pngLength = Buffer.alloc(4);
pngLength.writeUInt32BE(tiff.length);
const png = Buffer.concat([pngHeader, pngLength, Buffer.from('eXIf'), tiff, Buffer.alloc(4)]);
const webpLength = Buffer.alloc(4);
webpLength.writeUInt32LE(tiff.length);
const riffLength = Buffer.alloc(4);
riffLength.writeUInt32LE(tiff.length + 12);
const webp = Buffer.concat([Buffer.from('RIFF'), riffLength, Buffer.from('WEBPEXIF'), webpLength, tiff]);

for (const image of [jpeg, png, webp]) {
  const gps = extractPhotoGps(image);
  assert.ok(gps);
  assert.ok(Math.abs(gps.latitude + 3.0416666667) < 1e-8);
  assert.ok(Math.abs(gps.longitude + 60.2) < 1e-8);
}
assert.equal(extractPhotoGps(Buffer.from([0xff, 0xd8, 0xff, 0xd9])), null);
console.log('GPS EXIF: JPG, PNG, WebP e ausência de metadados OK');
