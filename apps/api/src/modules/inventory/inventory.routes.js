const express = require('express');
const router = express.Router();
const authenticate = require('../../middleware/auth');
const authorize = require('../../middleware/rbac');
const inventoryController = require('./inventory.controller');
const { ROLES } = require('@purchasing/constants');

router.use(authenticate);
const inventoryRoles = [
  ROLES.ADMIN,
  ROLES.MANAGEMENT,
  ROLES.PURCHASING,
  ROLES.ACCOUNTING,
  ROLES.LEADER,
  ROLES.RECEIVER,
  ROLES.STAFF
];
const stockManagementRoles = [
  ROLES.ADMIN,
  ROLES.MANAGEMENT,
  ROLES.PURCHASING,
  ROLES.ACCOUNTING,
  ROLES.LEADER,
  ROLES.RECEIVER
];

router.get('/standalone-stock', authorize(...inventoryRoles), inventoryController.listStandaloneStock);
router.put('/standalone-stock/:id', authorize(...stockManagementRoles), inventoryController.updateStandaloneStockItem);
router.get('/standalone-stock/opnames', authorize(...inventoryRoles), inventoryController.listStandaloneStockOpnames);
router.post('/standalone-stock/report', authorize(...inventoryRoles), inventoryController.exportStandaloneStockReport);
router.post('/standalone-stock/opname', authorize(...stockManagementRoles), inventoryController.recordStandaloneStockOpname);

router.get(
  '/daily',
  authorize(
    ROLES.ADMIN,
    ROLES.MANAGEMENT,
    ROLES.PURCHASING,
    ROLES.ACCOUNTING,
    ROLES.LEADER,
    ROLES.RECEIVER,
    ROLES.STAFF
  ),
  inventoryController.getDailyReconciliation
);
router.post(
  '/stock-opname/import',
  authorize(
    ROLES.ADMIN,
    ROLES.MANAGEMENT,
    ROLES.PURCHASING,
    ROLES.ACCOUNTING,
    ROLES.LEADER,
    ROLES.RECEIVER
  ),
  inventoryController.importStockOpname
);
router.post(
  '/stock-opname/export',
  authorize(
    ROLES.ADMIN,
    ROLES.MANAGEMENT,
    ROLES.PURCHASING,
    ROLES.ACCOUNTING,
    ROLES.LEADER,
    ROLES.RECEIVER
  ),
  inventoryController.exportStockOpname
);
router.post(
  '/stock-variance/calculate',
  authorize(ROLES.ADMIN, ROLES.MANAGEMENT, ROLES.ACCOUNTING, ROLES.LEADER),
  inventoryController.calculateStockVariance
);
router.post(
  '/stock-variance/pdf',
  authorize(ROLES.ADMIN, ROLES.MANAGEMENT, ROLES.ACCOUNTING, ROLES.LEADER),
  inventoryController.exportStockVariancePdf
);

module.exports = router;
