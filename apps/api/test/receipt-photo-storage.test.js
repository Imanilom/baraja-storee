const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const temporaryDirectory = path.join(os.tmpdir(), `receipt-photo-${randomUUID()}`);
process.env.RECEIPT_UPLOAD_DIR = temporaryDirectory;

const storage = require('../src/modules/receiving/receipt-photo.storage');

async function run() {
  const marketlistId = '65a123456789012345678901';
  const pngBuffer = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const saved = await storage.savePhoto(marketlistId, { buffer: pngBuffer });
  assert.equal(saved.type, 'photo');
  assert.match(saved.url, new RegExp(`^/receipts/photos/${marketlistId}/[a-f\\d-]{36}\\.png$`));

  const filename = saved.url.split('/').pop();
  const downloaded = await storage.readPhoto(marketlistId, filename);
  assert.equal(downloaded.mimeType, 'image/png');
  assert.deepEqual(downloaded.buffer, pngBuffer);

  await assert.rejects(
    storage.savePhoto(marketlistId, { buffer: Buffer.from('not an image') }),
    /JPEG, PNG, atau WebP/
  );
  await assert.rejects(
    storage.readPhoto(marketlistId, '../outside.png'),
    /Nama file foto tidak valid/
  );

  await storage.deletePhoto(marketlistId, filename);
  await assert.rejects(storage.readPhoto(marketlistId, filename), /tidak ditemukan/);
}

run()
  .then(() => fs.rm(temporaryDirectory, { recursive: true, force: true }))
  .then(() => console.log('Receipt photo storage checks passed'))
  .catch(async (error) => {
    await fs.rm(temporaryDirectory, { recursive: true, force: true });
    console.error(error);
    process.exitCode = 1;
  });
