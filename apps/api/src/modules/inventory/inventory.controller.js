const inventoryService = require('./inventory.service');
const stockOpnameService = require('./stock-opname.service');

class InventoryController {
  async getDailyReconciliation(req, res, next) {
    try {
      const data = await inventoryService.getDailyReconciliation(req.query);
      res.status(200).json({ success: true, data });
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
}

module.exports = new InventoryController();
