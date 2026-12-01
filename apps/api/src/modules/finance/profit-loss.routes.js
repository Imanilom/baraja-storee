const express = require('express');
const router = express.Router();
const profitLossController = require('./profit-loss.controller');
const financialStatementsController = require('./financial-statements.controller');
const authenticate = require('../../middleware/auth');
const authorize = require('../../middleware/rbac');
const { ROLES } = require('@purchasing/constants');

router.use(authenticate);

// Available to Admin, Accounting, and Management roles
router.get(
  '/profit-loss',
  authorize(ROLES.ADMIN, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  profitLossController.getReport
);

router.get(
  '/statements',
  authorize(ROLES.ADMIN, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  financialStatementsController.getStatements
);
router.get(
  '/opening-balances',
  authorize(ROLES.ADMIN, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  financialStatementsController.getOpeningBalance
);
router.put(
  '/opening-balances',
  authorize(ROLES.ADMIN, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  financialStatementsController.saveOpeningBalance
);
router.get(
  '/journals',
  authorize(ROLES.ADMIN, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  financialStatementsController.listManualJournals
);
router.post(
  '/journals',
  authorize(ROLES.ADMIN, ROLES.ACCOUNTING, ROLES.MANAGEMENT),
  financialStatementsController.createManualJournal
);

module.exports = router;

