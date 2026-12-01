const invoiceService = require('./invoice.service');
const invoicePdfService = require('./invoice-pdf.service');
const invoiceExcelService = require('./invoice-excel.service');
const invoicePeriodCreditService = require('./invoice-period-credit.service');
const overheadService = require('../overheads/overhead.service');
const purchaseService = require('../purchases/purchase.service');
const { sendSuccess, sendError, sendPaginated } = require('../../utils/response');

const getWeeklyBillingData = async (startDate, endDate) => {
  const [invoices, overheadSummary, purchaseSummary] = await Promise.all([
    invoiceService.getInvoicesForWeek(startDate, endDate),
    overheadService.getOverheadSummary({ startDate, endDate }),
    purchaseService.getPurchases({ startDate, endDate, limit: 1 })
  ]);
  const purchaseTotal = Number(purchaseSummary.total_amount) || 0;
  const overheadTotal = Number(overheadSummary.total_expense) || 0;
  const grossTotal = purchaseTotal + overheadTotal;
  const creditApplication = await invoicePeriodCreditService.applyCreditsToWeek(
    startDate,
    endDate,
    grossTotal
  );
  const sourceCredit = await invoicePeriodCreditService.getSourceCredit(startDate, endDate);

  return {
    invoices,
    purchaseTotal,
    overheadTotal,
    grossTotal,
    creditApplied: creditApplication.applied_amount,
    creditBalance: creditApplication.remaining_balance,
    sourceCredit
  };
};

class InvoiceController {
  async list(req, res) {
    try {
      const { items, total, page, limit } = await invoiceService.getAllInvoices(req.query);
      return sendPaginated(res, 'Invoices retrieved', items, total, page, limit);
    } catch (error) {
      return sendError(res, 'Failed to fetch invoices', error.message, 500);
    }
  }

  async getById(req, res) {
    try {
      const invoice = await invoiceService.getInvoiceById(req.params.id);
      if (!invoice) {
        return sendError(res, 'Invoice not found', null, 404);
      }
      return sendSuccess(res, 'Invoice details', invoice);
    } catch (error) {
      return sendError(res, 'Failed to fetch invoice', error.message, 500);
    }
  }

  async generate(req, res) {
    try {
      const invoices = await invoiceService.generateInvoicesFromMarketlist(req.params.marketlistId, req.body, req.user);
      return sendSuccess(res, 'Invoices generated successfully', invoices, 201);
    } catch (error) {
      return sendError(res, 'Failed to generate invoice', error.message, 400);
    }
  }

  async regenerateAll(req, res) {
    try {
      const invoices = await invoiceService.regenerateAllInvoices(req.user);
      return sendSuccess(res, 'All eligible invoices generated or refreshed', invoices);
    } catch (error) {
      return sendError(res, 'Failed to generate all invoices', error.message, 400);
    }
  }

  async verify(req, res) {
    try {
      const invoice = await invoiceService.verifyInvoice(req.params.id, req.user);
      return sendSuccess(res, 'Invoice verified successfully', invoice);
    } catch (error) {
      return sendError(res, 'Failed to verify invoice', error.message, 400);
    }
  }

  async updateItems(req, res) {
    try {
      const invoice = await invoiceService.updateInvoiceItems(req.params.id, req.body, req.user);
      return sendSuccess(res, 'Invoice items updated successfully', invoice);
    } catch (error) {
      return sendError(res, 'Failed to update invoice items', error.message, 400);
    }
  }

  async refreshPrices(req, res) {
    try {
      const invoice = await invoiceService.refreshInvoicePrices(req.params.id, req.user);
      return sendSuccess(res, 'Invoice prices refreshed successfully', invoice);
    } catch (error) {
      return sendError(res, 'Failed to refresh invoice prices', error.message, 400);
    }
  }

  async downloadPdf(req, res) {
    try {
      const invoice = await invoiceService.getInvoiceById(req.params.id);
      if (!invoice) {
        return sendError(res, 'Invoice not found', null, 404);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${invoice.invoice_number.replace(/\//g, '-')}.pdf"`);

      invoicePdfService.generateInvoicePdf(invoice, res);
    } catch (error) {
      return sendError(res, 'Failed to generate PDF', error.message, 500);
    }
  }

  async downloadWeeklyPdf(req, res) {
    try {
      const { startDate, endDate } = req.query;
      const weekly = await getWeeklyBillingData(startDate, endDate);
      if (weekly.invoices.length === 0 && !weekly.purchaseTotal && !weekly.overheadTotal) {
        return sendError(res, 'No invoices found for the selected week', null, 404);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="invoice-mingguan-${startDate}-${endDate}.pdf"`
      );
      invoicePdfService.generateInvoicesPdf(
        weekly.invoices,
        res,
        { startDate, endDate },
        weekly.overheadTotal,
        weekly.purchaseTotal,
        {
          applied_amount: weekly.creditApplied,
          remaining_balance: weekly.creditBalance
        }
      );
    } catch (error) {
      return sendError(
        res,
        'Failed to generate weekly PDF',
        error.message,
        error.statusCode || 500
      );
    }
  }

  async downloadPeriodPdf(req, res) {
    try {
      const { startDate, endDate } = req.query;
      const invoices = await invoiceService.getInvoicesForDateRange(startDate, endDate);
      if (invoices.length === 0) {
        return sendError(res, 'Tidak ada invoice pada rentang tanggal yang dipilih.', null, 404);
      }

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="invoice-${startDate}-${endDate}.pdf"`
      );
      invoicePdfService.generateInvoicePeriodPdf(invoices, res, { startDate, endDate });
    } catch (error) {
      return sendError(
        res,
        'Gagal mengekspor invoice ke PDF',
        error.message,
        error.statusCode || 500
      );
    }
  }

  async downloadPeriodExcel(req, res) {
    try {
      const { startDate, endDate } = req.query;
      const invoices = await invoiceService.getInvoicesForDateRange(startDate, endDate);
      if (invoices.length === 0) {
        return sendError(res, 'Tidak ada invoice pada rentang tanggal yang dipilih.', null, 404);
      }

      const workbook = await invoiceExcelService.generateInvoicesExcel(
        invoices,
        { startDate, endDate }
      );
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="invoice-${startDate}-${endDate}.xlsx"`
      );
      return res.send(workbook);
    } catch (error) {
      return sendError(
        res,
        'Gagal mengekspor invoice ke Excel',
        error.message,
        error.statusCode || 500
      );
    }
  }

  async weeklySummary(req, res) {
    try {
      const { startDate, endDate } = req.query;
      const weekly = await getWeeklyBillingData(startDate, endDate);
      const invoiceTotal = weekly.invoices.reduce(
        (total, invoice) => total + (Number(invoice.grand_total) || 0),
        0
      );
      return sendSuccess(res, 'Weekly invoice summary retrieved', {
        invoice_count: weekly.invoices.length,
        invoice_total: invoiceTotal,
        purchase_total: weekly.purchaseTotal,
        invoice_difference: weekly.purchaseTotal - invoiceTotal,
        overhead_total: weekly.overheadTotal,
        gross_total: weekly.grossTotal,
        credit_applied: weekly.creditApplied,
        credit_balance: weekly.creditBalance,
        source_credit: weekly.sourceCredit,
        total_amount: Math.max(0, weekly.grossTotal - weekly.creditApplied)
      });
    } catch (error) {
      return sendError(
        res,
        'Failed to retrieve weekly invoice summary',
        error.message,
        error.statusCode || 500
      );
    }
  }

  async recordWeeklyCredit(req, res) {
    try {
      const credit = await invoicePeriodCreditService.recordCredit(req.body, req.user);
      return sendSuccess(res, 'Kelebihan bayar mitra berhasil dicatat', credit, 201);
    } catch (error) {
      return sendError(
        res,
        'Gagal mencatat kelebihan bayar mitra',
        error.message,
        error.statusCode || 400
      );
    }
  }
}

module.exports = new InvoiceController();
