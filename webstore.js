// Установка расширений из Chrome Web Store без внешних библиотек.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function extractId(input) {
  const m = String(input || '').match(/[a-p]{32}/);
  return m ? m[0] : null;
}

function crxUrl(id) {
  return 'https://clients2.google.com/service/update2/crx?response=redirect' +
    '&prodversion=120.0.0.0&acceptformat=crx2,crx3' +
    '&x=' + encodeURIComponent('id=' + id + '&uc');
}

// Убирает заголовок CRX2/CRX3 и возвращает чистый ZIP.
function crxToZip(buf) {
  if (buf.length > 4 && buf.toString('latin1', 0, 4) === 'PK\x03\x04') return buf;
  if (buf.toString('latin1', 0, 4) !== 'Cr24') throw new Error('Это не файл расширения (CRX)');
  const ver = buf.readUInt32LE(4);
  if (ver === 3) return buf.subarray(12 + buf.readUInt32LE(8));
  if (ver === 2) return buf.subarray(16 + buf.readUInt32LE(8) + buf.readUInt32LE(12));
  throw new Error('Неизвестная версия CRX: ' + ver);
}

// Распаковка ZIP (stored и deflate).
function unzip(buf, destDir) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Повреждённый архив');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const root = path.resolve(destDir);
  fs.mkdirSync(root, { recursive: true });

  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('Повреждённый архив');
    const method = buf.readUInt16LE(p + 10);
    const csize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commLen = buf.readUInt16LE(p + 32);
    const localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commLen;

    const target = path.resolve(root, name);
    if (target !== root && !target.startsWith(root + path.sep)) continue; // защита от ../
    if (name.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); continue; }

    const lNameLen = buf.readUInt16LE(localOff + 26);
    const lExtraLen = buf.readUInt16LE(localOff + 28);
    const start = localOff + 30 + lNameLen + lExtraLen;
    const raw = buf.subarray(start, start + csize);
    let data;
    if (method === 0) data = raw;
    else if (method === 8) data = zlib.inflateRawSync(raw);
    else throw new Error('Неподдерживаемое сжатие в архиве: ' + method);

    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
  }
}

// Скачивает расширение по ссылке из магазина или по ID и распаковывает.
// Возвращает путь к папке с manifest.json.
async function installFromStore(input, extensionsDir) {
  const id = extractId(input);
  if (!id) throw new Error('Не нашёл ID расширения. Вставь ссылку из Chrome Web Store.');
  const res = await fetch(crxUrl(id), { redirect: 'follow' });
  if (!res.ok) throw new Error('Магазин ответил ошибкой ' + res.status);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 100) throw new Error('Магазин не отдал файл (расширение недоступно?)');
  const zip = crxToZip(buf);
  const dir = path.join(extensionsDir, id);
  fs.rmSync(dir, { recursive: true, force: true });
  unzip(zip, dir);
  if (!fs.existsSync(path.join(dir, 'manifest.json'))) throw new Error('В архиве нет manifest.json');
  return dir;
}

module.exports = { extractId, crxToZip, unzip, installFromStore };
