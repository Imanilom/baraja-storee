const express = require('express');
const router = express.Router();
const receivingController = require('./receiving.controller');
const authenticate = require('../../middleware/auth');
const authorize = require('../../middleware/rbac');
const validate = require('../../middleware/validate');
const { createGoodsReceiptSchema, updateGoodsReceiptSchema } = require('@purchasing/validation');
const { ROLES } = require('@purchasing/constants');
const multer = require('multer');
const { sendError } = require('../../utils/response');

const uploadPhoto = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024, files: 1 }
}).single('photo');

const receivePhotoFile = (req, res, next) => {
  uploadPhoto(req, res, (error) => {
    if (error) {
      const statusCode = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      return sendError(res, 'Invalid receipt photo upload', error.message, statusCode);
    }
    if (!req.file) {
      return sendError(res, 'Receipt photo is required', null, 400);
    }
    return next();
  });
};

router.use(authenticate);

// Receipt endpoints
router.get('/photos/:marketlistId/:filename', receivingController.getPhoto);
router.get('/:id', receivingController.getById);

// Support direct /receiving/receipts/:marketlistId or /receipts/marketlist/:marketlistId
router.get('/receipts/:marketlistId', receivingController.getByMarketlist);
router.post(
  '/receipts/:marketlistId',
  authorize(ROLES.ADMIN, ROLES.RECEIVER, ROLES.LEADER, ROLES.STAFF),
  validate(createGoodsReceiptSchema),
  receivingController.create
);
router.patch(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.RECEIVER, ROLES.LEADER, ROLES.STAFF, ROLES.PURCHASING),
  validate(updateGoodsReceiptSchema),
  receivingController.update
);

// Mounted under /api/v1/marketlists/:marketlistId/receipts in app.js
const marketlistReceiptRouter = express.Router({ mergeParams: true });
marketlistReceiptRouter.use(authenticate);

marketlistReceiptRouter.get('/', receivingController.getByMarketlist);
marketlistReceiptRouter.post(
  '/photos',
  authorize(ROLES.ADMIN, ROLES.RECEIVER, ROLES.LEADER, ROLES.STAFF),
  receivePhotoFile,
  receivingController.uploadPhoto
);
marketlistReceiptRouter.delete(
  '/photos/:filename',
  authorize(ROLES.ADMIN, ROLES.RECEIVER, ROLES.LEADER, ROLES.STAFF),
  receivingController.deletePhoto
);
marketlistReceiptRouter.post(
  '/',
  authorize(ROLES.ADMIN, ROLES.RECEIVER, ROLES.LEADER, ROLES.STAFF),
  validate(createGoodsReceiptSchema),
  receivingController.create
);
marketlistReceiptRouter.patch(
  '/:receiptId',
  authorize(ROLES.ADMIN, ROLES.RECEIVER, ROLES.LEADER, ROLES.STAFF, ROLES.PURCHASING),
  validate(updateGoodsReceiptSchema),
  receivingController.update
);

module.exports = {
  receivingRouter: router,
  marketlistReceiptRouter
};
