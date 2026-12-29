import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createReadStream } from 'node:fs';
import { promises as fs } from 'node:fs';
import { randomUUID, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { extractPhotoGps } from './gps_foto.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const pendingRoot = path.resolve(root, '..', 'tmp', 'uploads-pendentes-portal-publico');
const authFile = path.resolve(root, '..', 'tmp', 'portal-admin-auth.json');
const deriveKey = promisify(scrypt);
let authConfig = await fs.readFile(authFile, 'utf8').then(JSON.parse).catch(error => {
  if (error.code === 'ENOENT') return null;
  throw error;
});
const sessions = new Map();
const failedLogins = new Map();
const sessionMs = 8 * 60 * 60 * 1000;
const maxFileBytes = 50 * 1024 * 1024;
const maxBodyBytes = 100 * 1024 * 1024;
const maxFiles = 8;
const mimeTypes = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.svg': 'image/svg+xml'
};
const html = await fs.readFile(path.join(root, 'index.html'), 'utf8');
const match = html.match(/<script id="map-data" type="application\/json">([^<]+)<\/script>/);
if (!match) throw new Error('Catálogo de escolas não encontrado.');
const schools = new Map(JSON.parse(match[1]).map(school => [school.id, school.name]));

function json(res, status, value) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store'
  });
  res.end(body);
}

function originAllowed(req, port) {
  return req.headers.origin === `http://127.0.0.1:${port}`;
}

async function readJson(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) throw Object.assign(new Error('Envie dados JSON.'), { status: 415 });
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) throw Object.assign(new Error('Dados muito longos.'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw Object.assign(new Error('Dados inválidos.'), { status: 400 }); }
}

function currentSession(req) {
  const token = /(?:^|;\s*)portal_admin=([^;]+)/.exec(req.headers.cookie || '')?.[1];
  if (!token) return null;
  const session = sessions.get(token);
  if (!session) return null;
  if (session.expiresAt < Date.now()) { sessions.delete(token); return null; }
  return session;
}

function issueSession(res, username) {
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, { username, expiresAt: Date.now() + sessionMs });
  res.setHeader('Set-Cookie', `portal_admin=${token}; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=28800`);
}

function requireAdmin(req, res) {
  const session = currentSession(req);
  if (!session) json(res, 401, { error: 'Entre na área administrativa.' });
  return session;
}

async function readBody(req) {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > maxBodyBytes) {
    throw Object.assign(new Error('O envio ultrapassa 100 MB.'), { status: 413 });
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBodyBytes) throw Object.assign(new Error('O envio ultrapassa 100 MB.'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

function imageExtension(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return '.jpg';
  if (bytes.length >= 8 && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return '.png';
  if (bytes.length >= 12 && bytes.toString('ascii', 0, 4) === 'RIFF' && bytes.toString('ascii', 8, 12) === 'WEBP') return '.webp';
  return null;
}

async function receiveUpload(req, res, port) {
  if (req.headers.origin !== `http://127.0.0.1:${port}`) {
    return json(res, 403, { error: 'Origem não permitida.' });
  }
  if (!/^multipart\/form-data;\s*boundary=/i.test(req.headers['content-type'] || '')) {
    return json(res, 415, { error: 'Envie as fotos pelo formulário do portal.' });
  }
  try {
    const body = await readBody(req);
    const form = await new Response(body, { headers: { 'Content-Type': req.headers['content-type'] } }).formData();
    const schoolId = form.get('schoolId');
    if (!schools.has(schoolId)) return json(res, 400, { error: 'Selecione uma escola válida.' });
    const notes = String(form.get('notes') || '');
    if (notes.length > 500) return json(res, 400, { error: 'As observações devem ter até 500 caracteres.' });
    const files = form.getAll('photos');
    if (!files.length || files.length > maxFiles) return json(res, 400, { error: 'Selecione de 1 a 8 fotos.' });
    const photoTypes = form.getAll('photoTypes');
    if (photoTypes.length !== files.length || photoTypes.some(type => type !== 'normal' && type !== '360')) {
      return json(res, 400, { error: 'Indique se cada imagem é foto comum ou panorama 360°.' });
    }

    const validated = [];
    for (const [index, file] of files.entries()) {
      if (!file || typeof file.arrayBuffer !== 'function' || !file.size || file.size > maxFileBytes) {
        return json(res, 400, { error: 'Cada foto deve ter até 50 MB.' });
      }
      const bytes = Buffer.from(await file.arrayBuffer());
      const extension = imageExtension(bytes);
      if (!extension) return json(res, 400, { error: 'Aceite apenas fotos JPG, PNG ou WebP válidas.' });
      validated.push({ bytes, extension, originalName: path.basename(file.name).slice(0, 200), mediaType: photoTypes[index], gps: extractPhotoGps(bytes) });
    }

    await fs.mkdir(pendingRoot, { recursive: true });
    for (const file of validated) {
      const id = randomUUID();
      await fs.writeFile(path.join(pendingRoot, id + file.extension), file.bytes, { flag: 'wx' });
      await fs.writeFile(path.join(pendingRoot, id + '.json'), JSON.stringify({
        id, status: 'pendente', schoolId, schoolName: schools.get(schoolId),
        originalName: file.originalName, storedName: id + file.extension,
        bytes: file.bytes.length, mediaType: file.mediaType, notes, receivedAt: new Date().toISOString(),
        gpsStatus: file.gps ? 'encontrado' : 'ausente',
        gpsLatitude: file.gps?.latitude ?? null, gpsLongitude: file.gps?.longitude ?? null,
        latitude: file.gps?.latitude ?? null, longitude: file.gps?.longitude ?? null,
        coordinateSource: file.gps ? 'exif' : null
      }, null, 2), { flag: 'wx' });
    }
    return json(res, 201, { count: validated.length, status: 'pendente', schoolId });
  } catch (error) {
    return json(res, error.status || 400, { error: error.status ? error.message : 'Não foi possível receber as fotos.' });
  }
}

async function readUploadRecords() {
  const names = await fs.readdir(pendingRoot).catch(error => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  return (await Promise.all(names.filter(name => /^[a-f0-9-]{36}\.json$/i.test(name)).map(async name => {
    try { return JSON.parse(await fs.readFile(path.join(pendingRoot, name), 'utf8')); }
    catch { return null; }
  }))).filter(Boolean);
}

async function withGpsMetadata(record) {
  if (record.gpsStatus || !['pendente', 'aprovado', 'rejeitado'].includes(record.status)) return record;
  try {
    const bytes = await fs.readFile(path.join(pendingRoot, record.storedName));
    const gps = extractPhotoGps(bytes);
    const updated = { ...record, gpsStatus: gps ? 'encontrado' : 'ausente',
      gpsLatitude: gps?.latitude ?? null, gpsLongitude: gps?.longitude ?? null };
    if (gps && !Number.isFinite(record.latitude) && !Number.isFinite(record.longitude)) {
      updated.latitude = gps.latitude;
      updated.longitude = gps.longitude;
      updated.coordinateSource = 'exif';
    }
    await fs.writeFile(path.join(pendingRoot, record.id + '.json'), JSON.stringify(updated, null, 2));
    return updated;
  } catch { return record; }
}

function publicUpload(record) {
  return {
    id: record.id, schoolId: record.schoolId, schoolName: record.schoolName,
    originalName: record.originalName, mediaType: record.mediaType || null,
    receivedAt: record.receivedAt, status: record.status,
    latitude: record.status === 'aprovado' ? record.latitude ?? null : null,
    longitude: record.status === 'aprovado' ? record.longitude ?? null : null,
    previewUrl: `/api/upload-preview/${record.id}`
  };
}

async function listUploads(res, schoolId) {
  if (!schools.has(schoolId)) return json(res, 400, { error: 'Selecione uma escola válida.' });
  try {
    const records = await readUploadRecords();
    const uploads = records.filter(record => record.schoolId === schoolId && ['pendente', 'aprovado'].includes(record.status))
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .slice(0, 20)
      .map(publicUpload);
    return json(res, 200, { uploads });
  } catch {
    return json(res, 500, { error: 'Não foi possível consultar os envios.' });
  }
}

async function serveUploadPreview(res, id) {
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json(res, 404, { error: 'Foto não encontrada.' });
  try {
    const record = JSON.parse(await fs.readFile(path.join(pendingRoot, id + '.json'), 'utf8'));
    if (record.id !== id || !['pendente', 'aprovado', 'rejeitado'].includes(record.status) || !/^[-a-f0-9]{36}\.(jpg|png|webp)$/i.test(record.storedName)) {
      return json(res, 404, { error: 'Foto não encontrada.' });
    }
    const file = path.join(pendingRoot, record.storedName);
    const stats = await fs.stat(file);
    res.writeHead(200, {
      'Content-Type': mimeTypes[path.extname(file).toLowerCase()],
      'Content-Length': stats.size, 'Cache-Control': 'no-store',
      'Content-Disposition': 'inline'
    });
    createReadStream(file).pipe(res);
  } catch {
    return json(res, 404, { error: 'Foto não encontrada.' });
  }
}

async function withdrawUpload(req, res, id, port) {
  if (req.headers.origin !== `http://127.0.0.1:${port}`) return json(res, 403, { error: 'Origem não permitida.' });
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json(res, 404, { error: 'Foto não encontrada.' });
  const recordFile = path.join(pendingRoot, id + '.json');
  try {
    const record = JSON.parse(await fs.readFile(recordFile, 'utf8'));
    if (record.id !== id || !['pendente', 'aprovado'].includes(record.status) || !/^[-a-f0-9]{36}\.(jpg|png|webp)$/i.test(record.storedName)) {
      return json(res, 404, { error: 'Foto não encontrada.' });
    }
    await fs.writeFile(recordFile, JSON.stringify({ ...record, status: 'retirado', withdrawnAt: new Date().toISOString() }, null, 2));
    await fs.unlink(path.join(pendingRoot, record.storedName)).catch(error => {
      if (error.code !== 'ENOENT') throw error;
    });
    return json(res, 200, { status: 'retirado', id });
  } catch (error) {
    return json(res, error.code === 'ENOENT' ? 404 : 500, { error: error.code === 'ENOENT' ? 'Foto não encontrada.' : 'Não foi possível retirar a foto.' });
  }
}

async function adminSetup(req, res, port) {
  if (!originAllowed(req, port)) return json(res, 403, { error: 'Origem não permitida.' });
  if (authConfig) return json(res, 409, { error: 'O administrador já foi configurado.' });
  try {
    const { username, password } = await readJson(req);
    if (typeof username !== 'string' || !/^[\p{L}\p{N}._@+-]{3,40}$/u.test(username) || typeof password !== 'string' || password.length < 4 || password.length > 8) {
      return json(res, 400, { error: 'Use um login de 3 a 40 caracteres e uma senha de 4 a 8 caracteres.' });
    }
    const salt = randomBytes(16).toString('hex');
    const hash = (await deriveKey(password, salt, 64)).toString('hex');
    const config = { username, salt, hash, createdAt: new Date().toISOString() };
    await fs.mkdir(path.dirname(authFile), { recursive: true });
    await fs.writeFile(authFile, JSON.stringify(config, null, 2), { flag: 'wx', mode: 0o600 });
    authConfig = config;
    issueSession(res, username);
    return json(res, 201, { authenticated: true, username });
  } catch (error) {
    return json(res, error.code === 'EEXIST' ? 409 : error.status || 500, { error: error.code === 'EEXIST' ? 'O administrador já foi configurado.' : error.message || 'Falha na configuração.' });
  }
}

async function adminLogin(req, res, port) {
  if (!originAllowed(req, port)) return json(res, 403, { error: 'Origem não permitida.' });
  if (!authConfig) return json(res, 409, { error: 'Configure o administrador primeiro.' });
  const previous = failedLogins.get('local');
  const attempts = previous?.until > Date.now() ? previous : { count: 0, until: 0 };
  if (attempts.count >= 5 && attempts.until > Date.now()) return json(res, 429, { error: 'Muitas tentativas. Aguarde 15 minutos.' });
  try {
    const { username, password } = await readJson(req);
    const candidate = (await deriveKey(String(password || ''), authConfig.salt, 64));
    const valid = username === authConfig.username && timingSafeEqual(candidate, Buffer.from(authConfig.hash, 'hex'));
    if (!valid) {
      failedLogins.set('local', { count: attempts.count + 1, until: Date.now() + 15 * 60 * 1000 });
      return json(res, 401, { error: 'Login ou senha incorretos.' });
    }
    failedLogins.delete('local');
    issueSession(res, username);
    return json(res, 200, { authenticated: true, username });
  } catch (error) {
    return json(res, error.status || 400, { error: error.message || 'Falha no login.' });
  }
}

async function adminUploads(req, res) {
  if (!requireAdmin(req, res)) return;
  try {
    const uploads = (await Promise.all((await readUploadRecords())
      .filter(record => ['pendente', 'aprovado', 'rejeitado'].includes(record.status))
      .map(withGpsMetadata)))
      .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
      .map(record => ({ ...publicUpload(record), notes: record.notes || '', reviewedAt: record.reviewedAt || null,
        reviewedBy: record.reviewedBy || null, latitude: record.latitude ?? null, longitude: record.longitude ?? null,
        gpsStatus: record.gpsStatus || 'desconhecido', gpsLatitude: record.gpsLatitude ?? null,
        gpsLongitude: record.gpsLongitude ?? null, coordinateSource: record.coordinateSource || null }));
    return json(res, 200, { uploads });
  } catch { return json(res, 500, { error: 'Não foi possível consultar as fotos.' }); }
}

async function approvedPhotoPoints(res) {
  try {
    const points = (await readUploadRecords())
      .filter(record => record.status === 'aprovado' && record.mediaType === '360' && schools.has(record.schoolId) &&
        Number.isFinite(record.latitude) && Number.isFinite(record.longitude))
      .map(record => ({ id: record.id, schoolId: record.schoolId, schoolName: record.schoolName,
        originalName: record.originalName, latitude: record.latitude, longitude: record.longitude }));
    return json(res, 200, { points });
  } catch { return json(res, 500, { error: 'Não foi possível consultar os pontos.' }); }
}

async function adminDecision(req, res, id, port) {
  const session = requireAdmin(req, res);
  if (!session) return;
  if (!originAllowed(req, port)) return json(res, 403, { error: 'Origem não permitida.' });
  if (!/^[a-f0-9-]{36}$/i.test(id)) return json(res, 404, { error: 'Foto não encontrada.' });
  try {
    const data = await readJson(req);
    if (!['aprovar', 'rejeitar'].includes(data.decision)) return json(res, 400, { error: 'Escolha aprovar ou rejeitar.' });
    if (!['normal', '360'].includes(data.mediaType)) return json(res, 400, { error: 'Confirme o tipo da foto.' });
    const latitude = data.latitude === '' || data.latitude == null ? null : Number(data.latitude);
    const longitude = data.longitude === '' || data.longitude == null ? null : Number(data.longitude);
    if ((latitude == null) !== (longitude == null) || (latitude != null && (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180))) {
      return json(res, 400, { error: 'Informe latitude e longitude válidas, ou deixe ambas vazias.' });
    }
    const recordFile = path.join(pendingRoot, id + '.json');
    const record = JSON.parse(await fs.readFile(recordFile, 'utf8'));
    if (record.id !== id || !['pendente', 'aprovado', 'rejeitado'].includes(record.status)) return json(res, 404, { error: 'Foto não encontrada.' });
    const status = data.decision === 'aprovar' ? 'aprovado' : 'rejeitado';
    const reviewedAt = new Date().toISOString();
    const coordinateSource = latitude == null ? null :
      Number.isFinite(record.gpsLatitude) && Number.isFinite(record.gpsLongitude) &&
      Math.abs(latitude - record.gpsLatitude) < 0.000001 && Math.abs(longitude - record.gpsLongitude) < 0.000001 ? 'exif' : 'manual';
    const updated = { ...record, status, mediaType: data.mediaType, latitude, longitude, coordinateSource,
      reviewedAt, reviewedBy: session.username,
      reviewHistory: [...(record.reviewHistory || []), { status, reviewedAt, reviewedBy: session.username }] };
    await fs.writeFile(recordFile, JSON.stringify(updated, null, 2));
    return json(res, 200, { id, status, schoolId: record.schoolId });
  } catch (error) {
    return json(res, error.code === 'ENOENT' ? 404 : error.status || 500, { error: error.code === 'ENOENT' ? 'Foto não encontrada.' : error.message || 'Não foi possível registrar a decisão.' });
  }
}

async function serveFile(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return json(res, 400, { error: 'Caminho inválido.' }); }
  const segments = decoded.split('/').filter(Boolean);
  if (segments.some(segment => segment.startsWith('.'))) return json(res, 404, { error: 'Arquivo não encontrado.' });
  let file = path.resolve(root, '.' + path.sep + segments.join(path.sep));
  if (file !== root && !file.startsWith(root + path.sep)) return json(res, 403, { error: 'Acesso negado.' });
  try {
    let stats = await fs.stat(file);
    if (stats.isDirectory()) {
      file = path.join(file, 'index.html');
      stats = await fs.stat(file);
    }
    const type = mimeTypes[path.extname(file).toLowerCase()];
    if (!stats.isFile() || !type) return json(res, 404, { error: 'Arquivo não encontrado.' });
    res.writeHead(200, { 'Content-Type': type, 'Content-Length': stats.size, 'Cache-Control': 'no-store' });
    if (req.method === 'HEAD') return res.end();
    createReadStream(file).pipe(res);
  } catch {
    return json(res, 404, { error: 'Arquivo não encontrado.' });
  }
}

let port;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = url.pathname;
  if (req.method === 'GET' && pathname === '/api/upload-status') {
    return json(res, 200, { enabled: true, maxFiles, maxFileBytes });
  }
  if (req.method === 'POST' && pathname === '/api/uploads') {
    return void receiveUpload(req, res, port);
  }
  if (req.method === 'GET' && pathname === '/api/uploads') {
    return void listUploads(res, url.searchParams.get('schoolId'));
  }
  if (req.method === 'GET' && pathname === '/api/approved-photo-points') return void approvedPhotoPoints(res);
  if (req.method === 'GET' && pathname.startsWith('/api/upload-preview/')) {
    return void serveUploadPreview(res, pathname.slice('/api/upload-preview/'.length));
  }
  if (req.method === 'DELETE' && pathname.startsWith('/api/uploads/')) {
    return void withdrawUpload(req, res, pathname.slice('/api/uploads/'.length), port);
  }
  if (req.method === 'GET' && pathname === '/api/admin/session') {
    const session = currentSession(req);
    return json(res, 200, { setupRequired: !authConfig, authenticated: Boolean(session), username: session?.username || null });
  }
  if (req.method === 'POST' && pathname === '/api/admin/setup') return void adminSetup(req, res, port);
  if (req.method === 'POST' && pathname === '/api/admin/login') return void adminLogin(req, res, port);
  if (req.method === 'POST' && pathname === '/api/admin/logout') {
    if (!originAllowed(req, port)) return json(res, 403, { error: 'Origem não permitida.' });
    const token = /(?:^|;\s*)portal_admin=([^;]+)/.exec(req.headers.cookie || '')?.[1];
    if (token) sessions.delete(token);
    res.setHeader('Set-Cookie', 'portal_admin=; HttpOnly; SameSite=Strict; Path=/api/admin; Max-Age=0');
    return json(res, 200, { authenticated: false });
  }
  if (req.method === 'GET' && pathname === '/api/admin/uploads') return void adminUploads(req, res);
  const decisionMatch = /^\/api\/admin\/uploads\/([a-f0-9-]{36})\/decision$/i.exec(pathname);
  if (req.method === 'POST' && decisionMatch) return void adminDecision(req, res, decisionMatch[1], port);
  if (req.method === 'GET' || req.method === 'HEAD') return void serveFile(req, res, pathname);
  return json(res, 405, { error: 'Método não permitido.' });
});

for (const candidate of Array.from({ length: 34 }, (_, index) => 8766 + index)) {
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(candidate, '127.0.0.1', () => { server.off('error', reject); resolve(); });
    });
    port = candidate;
    break;
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
  }
}
if (!port) throw new Error('Não há porta livre entre 8766 e 8799.');
console.log(`Prévia do portal com recebimento local: http://127.0.0.1:${port}/`);
console.log(`Fotos pendentes: ${pendingRoot}`);
