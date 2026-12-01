const financialStatements = require('./financial-statements.service');

class FinancialStatementsController {
  async getStatements(req, res, next) {
    try {
      const data = await financialStatements.service.getStatements(req.query);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  }

  async getOpeningBalance(req, res, next) {
    try {
      const openingBalance = await financialStatements.service.getOpeningBalance();
      return res.status(200).json({
        success: true,
        data: {
          standard: 'SAK EMKM',
          accounts: financialStatements.accounts,
          opening_accounts: financialStatements.accounts.filter((account) => account.opening),
          opening_balance: openingBalance
        }
      });
    } catch (error) {
      return next(error);
    }
  }

  async saveOpeningBalance(req, res, next) {
    try {
      const data = await financialStatements.service.saveOpeningBalance(req.body, req.user);
      return res.status(200).json({
        success: true,
        message: 'Saldo awal pembukuan berhasil disimpan.',
        data
      });
    } catch (error) {
      return next(error);
    }
  }

  async createManualJournal(req, res, next) {
    try {
      const data = await financialStatements.service.createManualJournal(req.body, req.user);
      return res.status(201).json({
        success: true,
        message: 'Jurnal penyesuaian berhasil dicatat.',
        data
      });
    } catch (error) {
      return next(error);
    }
  }

  async listManualJournals(req, res, next) {
    try {
      const data = await financialStatements.service.listManualJournals(req.query);
      return res.status(200).json({ success: true, data });
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new FinancialStatementsController();
