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
  const invoiceCreditApplications =
    await invoicePeriodCreditService.getInvoiceCreditApplications(startDate, endDate);
  const invoiceCreditAvailable =
    await invoicePeriodCreditService.getAvailableBalanceForWeek(startDate, endDate);
  const invoiceCreditsById = new Map(
    invoiceCreditApplications.map((application) => [
      application.invoice_id,
      application.amount
    ])
  );
  const invoiceCreditApplied = invoiceCreditApplications.reduce(
    (total, application) => total + application.amount,
    0
  );
  const invoicesWithCredits = invoices.map((invoice) => {
    const data = typeof invoice.toObject === 'function' ? invoice.toObject() : invoice;
    return {
      ...data,
      period_credit_discount: invoiceCreditsById.get(invoice._id?.toString()) || 0
    };
  });

  return {
    invoices: invoicesWithCredits,
    purchaseTotal,
    overheadTotal,
    grossTotal,
    creditApplied: creditApplication.applied_amount,
    creditBalance: creditApplication.remaining_balance,
    sourceCredit,
    invoiceCreditApplied,
    invoiceCreditApplications,
    invoiceCreditAvailable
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

      const creditApplication = await invoicePeriodCreditService.getInvoiceCreditApplication(
        invoice._id
      );
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `inline; filename="${invoice.invoice_number.replace(/\//g, '-')}.pdf"`);
      invoicePdfService.generateInvoicePdf({
        ...invoice.toObject(),
        period_credit_discount: creditApplication?.amount || 0
      }, res);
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
          remaining_balance: weekly.creditBalance,
          invoice_applied_amount: weekly.invoiceCreditApplied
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
        invoice_credit_available: weekly.invoiceCreditAvailable,
        invoice_credit_applied: weekly.invoiceCreditApplied,
        invoice_options: weekly.invoices.map((invoice) => ({
          invoice_id: invoice._id?.toString() || '',
          invoice_number: invoice.invoice_number,
          invoice_date: invoice.invoice_date,
          supplier_name: invoice.supplier_id?.name || 'Supplier Rekanan',
          amount: Number(invoice.grand_total) || 0,
          credit_applied: invoice.period_credit_discount
        })),
        source_credit: weekly.sourceCredit,
        total_amount: Math.max(
          0,
          weekly.grossTotal - weekly.creditApplied - weekly.invoiceCreditApplied
        )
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

  async downloadWeeklyPdfWithInvoiceCredits(req, res) {
    try {
      const { startDate, endDate, allocations } = req.body || {};
      const weekly = await getWeeklyBillingData(startDate, endDate);
      if (weekly.invoices.length === 0) {
        return sendError(res, 'Tidak ada invoice pada periode yang dipilih.', null, 404);
      }

      const invoiceById = new Map(
        weekly.invoices.map((invoice) => [invoice._id.toString(), invoice])
      );
      if (!Array.isArray(allocations)) {
        return sendError(res, 'Daftar potongan invoice tidak valid.', null, 400);
      }
      const verifiedAllocations = allocations.map((allocation) => {
        const invoice = invoiceById.get(String(allocation?.invoice_id || ''));
        if (!invoice) {
          const error = new Error('Invoice yang dipilih tidak termasuk dalam periode ini.');
          error.statusCode = 400;
          throw error;
        }
        return {
          invoice_id: invoice._id,
          invoice_total: Number(invoice.grand_total) || 0,
          amount: allocation.amount
        };
      });
      await invoicePeriodCreditService.applyCreditsToInvoices(
        startDate,
        endDate,
        verifiedAllocations,
        req.user
      );

      const updatedWeekly = await getWeeklyBillingData(startDate, endDate);
      if (updatedWeekly.invoices.length === 0) {
        return sendError(res, 'Tidak ada invoice pada periode yang dipilih.', null, 404);
      }
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader(
        'Content-Disposition',
        `attachment; filename="invoice-mingguan-${startDate}-${endDate}.pdf"`
      );
      invoicePdfService.generateInvoicesPdf(
        updatedWeekly.invoices,
        res,
        { startDate, endDate },
        updatedWeekly.overheadTotal,
        updatedWeekly.purchaseTotal,
        {
          applied_amount: updatedWeekly.creditApplied,
          remaining_balance: updatedWeekly.creditBalance,
          invoice_applied_amount: updatedWeekly.invoiceCreditApplied
        }
      );
    } catch (error) {
      return sendError(
        res,
        'Gagal menerapkan potongan kredit pada invoice',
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
