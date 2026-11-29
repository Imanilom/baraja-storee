const express = require('express');
const router = express.Router();
const cashFlowController = require('./cash-flow.controller');
const authenticate = require('../../middleware/auth');
const authorize = require('../../middleware/rbac');
const { ROLES } = require('@purchasing/constants');

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

router.use(authenticate);

// Ringkasan saldo & metrik arus kas
router.get(
  '/summary',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.getSummary
);

// Riwayat mutasi arus kas
router.get(
  '/mutations',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.getMutations
);

router.post(
  '/export/pdf',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.exportPdf
);

router.post(
  '/reconciliation/purchases',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.reconcilePurchases
);

router.post(
  '/reconciliation/purchases/save',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.savePurchaseReconciliations
);

router.post(
  '/reconciliation/cash-withdrawals',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.reconcileCashWithdrawals
);

router.get(
  '/reconciliation/cash-withdrawals/:withdrawalId/overheads',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.getCashOverheadOptions
);

router.post(
  '/reconciliation/cash-withdrawals/save',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.saveCashWithdrawalReconciliations
);

// Catat uang masuk
router.post(
  '/in',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.recordIn
);

// Catat tarik tunai (Bank -> Kas)
router.post(
  '/withdraw',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.recordWithdrawal
);

router.post(
  '/deposit',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.recordCashDeposit
);

// Catat kas keluar manual
router.post(
  '/out',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.recordOut
);

router.post(
  '/petty-cash/fund',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.recordPettyCashFund
);

router.post(
  '/petty-cash/return',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT, ROLES.LEADER),
  cashFlowController.recordPettyCashReturn
);

// Hapus transaksi manual
router.delete(
  '/:id',
  authorize(ROLES.ADMIN, ROLES.PURCHASING, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  cashFlowController.delete
);

module.exports = router;
