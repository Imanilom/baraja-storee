const cashFlowService = require('./cash-flow.service');
const cashFlowPdfService = require('./cash-flow-pdf.service');
const { reconcilePurchaseMutations } = require('./purchase-reconciliation.service');
const { savePurchaseReconciliations } = require('./purchase-reconciliation-persistence.service');
const {
  reconcileCashWithdrawals,
  getCashOverheadOptions,
  saveCashWithdrawalReconciliations
} = require('./cash-withdrawal-reconciliation.service');

class CashFlowController {
  async getSummary(req, res, next) {
    try {
      const summary = await cashFlowService.getSummary(req.query);
      return res.status(200).json({
        success: true,
        data: summary
      });
    } catch (error) {
      next(error);
    }
  }

  async getMutations(req, res, next) {
    try {
      const result = await cashFlowService.getMutations(req.query);
      return res.status(200).json({
        success: true,
        data: result.data,
        total: result.total,
        page: result.page,
        limit: result.limit,
        totalPages: result.totalPages
      });
    } catch (error) {
      next(error);
    }
  }

  async exportPdf(req, res, next) {
    try {
      const pdf = await cashFlowPdfService.generate(req.body);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="laporan-arus-kas.pdf"');
      res.setHeader('Content-Length', pdf.length);
      return res.status(200).send(pdf);
    } catch (error) {
      next(error);
    }
  }

  async reconcilePurchases(req, res, next) {
    try {
      const result = await reconcilePurchaseMutations(req.body);
      return res.status(200).json({
        success: true,
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async savePurchaseReconciliations(req, res, next) {
    try {
      const result = await savePurchaseReconciliations({
        ...req.body,
        user: req.user
      });
      return res.status(200).json({
        success: true,
        message: 'Hasil rekonsiliasi berhasil disimpan.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async reconcileCashWithdrawals(req, res, next) {
    try {
      const result = await reconcileCashWithdrawals(req.body);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async getCashOverheadOptions(req, res, next) {
    try {
      const result = await getCashOverheadOptions(req.params.withdrawalId);
      return res.status(200).json({ success: true, data: result });
    } catch (error) {
      next(error);
    }
  }

  async saveCashWithdrawalReconciliations(req, res, next) {
    try {
      const result = await saveCashWithdrawalReconciliations({
        ...req.body,
        user: req.user
      });
      return res.status(200).json({
        success: true,
        message: 'Rekonsiliasi tarik tunai dan overhead berhasil disimpan.',
        data: result
      });
    } catch (error) {
      next(error);
    }
  }

  async recordIn(req, res, next) {
    try {
      const trx = await cashFlowService.recordCashIn(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Uang masuk berhasil dicatat.',
        data: trx
      });
    } catch (error) {
      next(error);
    }
  }

  async recordWithdrawal(req, res, next) {
    try {
      const trx = await cashFlowService.recordWithdrawal(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Tarik tunai berhasil dicatat. Saldo rekening berkurang dan saldo kas bertambah.',
        data: trx
      });
    } catch (error) {
      next(error);
    }
  }

  async recordCashDeposit(req, res, next) {
    try {
      const trx = await cashFlowService.recordCashDeposit(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Setor tunai berhasil dicatat. Saldo kas berkurang dan saldo rekening bertambah.',
        data: trx
      });
    } catch (error) {
      next(error);
    }
  }

  async recordOut(req, res, next) {
    try {
      const trx = await cashFlowService.recordCashOut(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Pengeluaran kas manual berhasil dicatat.',
        data: trx
      });
    } catch (error) {
      next(error);
    }
  }

  async recordPettyCashFund(req, res, next) {
    try {
      const trx = await cashFlowService.recordPettyCashTransfer(req.body, req.user, 'fund');
      return res.status(201).json({
        success: true,
        message: 'Dana kas kecil berhasil dicatat dari kas besar.',
        data: trx
      });
    } catch (error) {
      next(error);
    }
  }

  async recordPettyCashReturn(req, res, next) {
    try {
      const trx = await cashFlowService.recordPettyCashTransfer(req.body, req.user, 'return');
      return res.status(201).json({
        success: true,
        message: 'Sisa kas kecil berhasil dikembalikan ke kas besar.',
        data: trx
      });
    } catch (error) {
      next(error);
    }
  }

  async delete(req, res, next) {
    try {
      const result = await cashFlowService.deleteTransaction(req.params.id, req.user);
      return res.status(200).json({
        success: true,
        message: result.message,
        warning: result.warning
      });
    } catch (error) {
      next(error);
    }
  }
}

module.exports = new CashFlowController();
