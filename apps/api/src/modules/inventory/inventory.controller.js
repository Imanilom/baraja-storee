const inventoryService = require('./inventory.service');
const stockOpnameService = require('./stock-opname.service');
const stockVarianceService = require('./stock-variance.service');
const stockVariancePdfService = require('./stock-variance-pdf.service');
const standaloneStockService = require('./standalone-stock.service');

class InventoryController {
  async getDailyReconciliation(req, res, next) {
    try {
      const data = await inventoryService.getDailyReconciliation(req.query);
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async listStandaloneStock(req, res, next) {
    try {
      const data = await standaloneStockService.listItems();
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async updateStandaloneStockItem(req, res, next) {
    try {
      const data = await standaloneStockService.updateItem(req.params.id, req.body || {});
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async listStandaloneStockOpnames(req, res, next) {
    try {
      const data = await standaloneStockService.listOpnames();
      res.status(200).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async exportStandaloneStockReport(req, res, next) {
    try {
      const file = await standaloneStockService.generateStandaloneStockReport(req.body || {});
      const date = String(req.body?.reportDate || new Date().toISOString().slice(0, 10));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="laporan-stok-mandiri-${date}.xlsx"`);
      res.send(file);
    } catch (error) {
      next(error);
    }
  }

  async recordStandaloneStockOpname(req, res, next) {
    try {
      const data = await standaloneStockService.recordOpname({
        ...(req.body || {}),
        recordedBy: req.user?.email || req.user?.name || 'Pengguna'
      });
      res.status(201).json({ success: true, data });
    } catch (error) {
      next(error);
    }
  }

  async importStockOpname(req, res, next) {
    try {
      const data = await stockOpnameService.importStockOpname({
        ...(req.body || {}),
        handledBy: req.user?.email || req.user?.name || 'Baraja Store'
      });
      res.status(200).json({ success: data.errors.length === 0, data });
    } catch (error) {
      next(error);
    }
  }

  async exportStockOpname(req, res, next) {
    try {
      const file = await stockOpnameService.generateStockOpnameExcel(req.body || {});
      const date = String(req.body?.reportDate || new Date().toISOString().slice(0, 10));
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="stock-opname-${date}.xlsx"`);
      res.send(file);
    } catch (error) {
      next(error);
    }
  }

  calculateStockVariance(req, res, next) {
    try {
      const report = stockVarianceService.calculateStockVariance(req.body || {});
      res.status(200).json({ success: true, data: report });
    } catch (error) {
      next(error);
    }
  }

  async exportStockVariancePdf(req, res, next) {
    try {
      const report = stockVarianceService.calculateStockVariance(req.body || {});
      if (report.confirmationRequired) {
        return res.status(409).json({
          success: false,
          message: 'Konfirmasi setiap harga outlier sebelum mengunduh PDF.',
          data: { confirmationRequired: true, outliers: report.outliers }
        });
    }
      const file = await stockVariancePdfService.generate(report);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="rekonsiliasi-stok-${report.period.startDate}-${report.period.endDate}.pdf"`
      );
      return res.send(file);
    } catch (error) {
      return next(error);
    }
  }
}

module.exports = new InventoryController();
