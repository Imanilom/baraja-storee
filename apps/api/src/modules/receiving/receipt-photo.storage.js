const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');

const uploadRoot = path.resolve(
  process.env.RECEIPT_UPLOAD_DIR || path.join(__dirname, '../../../uploads/receipts')
);

const getSafeMarketlistId = (marketlistId) => {
  if (!/^[a-f\d]{24}$/i.test(String(marketlistId))) {
    const error = new Error('Marketlist tidak valid.');
    error.statusCode = 400;
    throw error;
  }
  return String(marketlistId).toLowerCase();
};

const getSafeFilename = (filename) => {
  if (!/^[a-f\d-]{36}\.(jpg|png|webp)$/i.test(String(filename))) {
    const error = new Error('Nama file foto tidak valid.');
    error.statusCode = 400;
    throw error;
  }
  return String(filename).toLowerCase();
};

const identifyImage = (buffer) => {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { extension: 'jpg', mimeType: 'image/jpeg' };
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) {
    return { extension: 'png', mimeType: 'image/png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { extension: 'webp', mimeType: 'image/webp' };
  }
  return null;
};

const getPhotoPath = (marketlistId, filename) =>
  path.join(uploadRoot, getSafeMarketlistId(marketlistId), getSafeFilename(filename));

const savePhoto = async (marketlistId, file) => {
  if (!file?.buffer || file.buffer.length > 8 * 1024 * 1024) {
    const error = new Error('Ukuran foto maksimal 8 MB.');
    error.statusCode = 413;
    throw error;
  }
  const image = file?.buffer ? identifyImage(file.buffer) : null;
  if (!image) {
    const error = new Error('File harus berupa foto JPEG, PNG, atau WebP yang valid.');
    error.statusCode = 415;
    throw error;
  }

  const safeMarketlistId = getSafeMarketlistId(marketlistId);
  const filename = `${randomUUID()}.${image.extension}`;
  const filePath = getPhotoPath(safeMarketlistId, filename);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, file.buffer, { flag: 'wx', mode: 0o640 });

  return {
    url: `/receipts/photos/${safeMarketlistId}/${filename}`,
    type: 'photo'
  };
};

const readPhoto = async (marketlistId, filename) => {
  const filePath = getPhotoPath(marketlistId, filename);
  try {
    const buffer = await fs.readFile(filePath);
    const image = identifyImage(buffer);
    if (!image) {
      const error = new Error('File foto tidak valid.');
      error.statusCode = 415;
      throw error;
    }
    return { buffer, mimeType: image.mimeType };
  } catch (error) {
    if (error.code === 'ENOENT') {
      const notFound = new Error('Foto penerimaan tidak ditemukan.');
      notFound.statusCode = 404;
      throw notFound;
    }
    throw error;
  }
};

const deletePhoto = async (marketlistId, filename) => {
  try {
    await fs.unlink(getPhotoPath(marketlistId, filename));
  } catch (error) {
    if (error.code === 'ENOENT') {
      const notFound = new Error('Foto penerimaan tidak ditemukan.');
      notFound.statusCode = 404;
      throw notFound;
    }
    throw error;
  }
};

module.exports = { savePhoto, readPhoto, deletePhoto };
