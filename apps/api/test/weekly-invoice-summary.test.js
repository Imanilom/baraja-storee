const assert = require('node:assert/strict');
const test = require('node:test');
const invoiceService = require('../src/modules/invoices/invoice.service');
const invoicePdfService = require('../src/modules/invoices/invoice-pdf.service');
const invoicePeriodCreditService = require('../src/modules/invoices/invoice-period-credit.service');
const overheadService = require('../src/modules/overheads/overhead.service');
const purchaseService = require('../src/modules/purchases/purchase.service');
const invoiceController = require('../src/modules/invoices/invoice.controller');

test('weekly invoice summary deducts partner credit from purchases plus overhead', async () => {
  const originalGetInvoicesForWeek = invoiceService.getInvoicesForWeek;
  const originalApplyCreditsToWeek = invoicePeriodCreditService.applyCreditsToWeek;
  const originalGetSourceCredit = invoicePeriodCreditService.getSourceCredit;
  const originalGetInvoiceCreditApplications = invoicePeriodCreditService.getInvoiceCreditApplications;
  const originalGetAvailableBalanceForWeek = invoicePeriodCreditService.getAvailableBalanceForWeek;
  const originalGetOverheadSummary = overheadService.getOverheadSummary;
  const originalGetPurchases = purchaseService.getPurchases;
  let response;
  const res = {
    status(statusCode) {
      response = { statusCode };
      return this;
    },
    json(body) {
      response.body = body;
      return this;
    }
  };

  invoiceService.getInvoicesForWeek = async () => [
    {
      _id: { toString: () => 'invoice-1' },
      invoice_number: 'INV-1',
      grand_total: 1200,
      supplier_id: { name: 'Supplier 1' }
    },
    {
      _id: { toString: () => 'invoice-2' },
      invoice_number: 'INV-2',
      grand_total: 800
    }
  ];
  invoicePeriodCreditService.applyCreditsToWeek = async () => ({
    applied_amount: 400,
    remaining_balance: 100
  });
  invoicePeriodCreditService.getSourceCredit = async () => null;
  invoicePeriodCreditService.getInvoiceCreditApplications = async () => [
    { invoice_id: 'invoice-1', amount: 200 }
  ];
  invoicePeriodCreditService.getAvailableBalanceForWeek = async () => 300;
  overheadService.getOverheadSummary = async () => ({ total_expense: 250 });
  purchaseService.getPurchases = async () => ({ total_amount: 2250 });

  try {
    await invoiceController.weeklySummary({
      query: { startDate: '2026-11-14', endDate: '2026-11-20' }
    }, res);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.body.data, {
      invoice_count: 2,
      invoice_total: 2000,
      purchase_total: 2250,
      invoice_difference: 250,
      overhead_total: 250,
      gross_total: 2500,
      credit_applied: 400,
      credit_balance: 100,
      invoice_credit_available: 300,
      invoice_credit_applied: 200,
      invoice_options: [
        {
          invoice_id: 'invoice-1',
          invoice_number: 'INV-1',
          invoice_date: undefined,
          supplier_name: 'Supplier 1',
          amount: 1200,
          credit_applied: 200
        },
        {
          invoice_id: 'invoice-2',
          invoice_number: 'INV-2',
          invoice_date: undefined,
          supplier_name: 'Supplier Rekanan',
          amount: 800,
          credit_applied: 0
        }
      ],
      source_credit: null,
      total_amount: 1900
    });
  } finally {
    invoiceService.getInvoicesForWeek = originalGetInvoicesForWeek;
    invoicePeriodCreditService.applyCreditsToWeek = originalApplyCreditsToWeek;
    invoicePeriodCreditService.getSourceCredit = originalGetSourceCredit;
    invoicePeriodCreditService.getInvoiceCreditApplications = originalGetInvoiceCreditApplications;
    invoicePeriodCreditService.getAvailableBalanceForWeek = originalGetAvailableBalanceForWeek;
    overheadService.getOverheadSummary = originalGetOverheadSummary;
    purchaseService.getPurchases = originalGetPurchases;
  }
});

test('weekly invoice PDF receives transaction purchases and overhead totals', async () => {
  const originalGetInvoicesForWeek = invoiceService.getInvoicesForWeek;
  const originalApplyCreditsToWeek = invoicePeriodCreditService.applyCreditsToWeek;
  const originalGetSourceCredit = invoicePeriodCreditService.getSourceCredit;
  const originalGetInvoiceCreditApplications = invoicePeriodCreditService.getInvoiceCreditApplications;
  const originalGetAvailableBalanceForWeek = invoicePeriodCreditService.getAvailableBalanceForWeek;
  const originalGetOverheadSummary = overheadService.getOverheadSummary;
  const originalGetPurchases = purchaseService.getPurchases;
  const originalGenerateInvoicesPdf = invoicePdfService.generateInvoicesPdf;
  let pdfArguments;

  invoiceService.getInvoicesForWeek = async () => [{
    _id: { toString: () => 'invoice-1' },
    grand_total: 2000
  }];
  invoicePeriodCreditService.applyCreditsToWeek = async () => ({
    applied_amount: 400,
    remaining_balance: 0
  });
  invoicePeriodCreditService.getSourceCredit = async () => null;
  invoicePeriodCreditService.getInvoiceCreditApplications = async () => [
    { invoice_id: 'invoice-1', amount: 250 }
  ];
  invoicePeriodCreditService.getAvailableBalanceForWeek = async () => 0;
  overheadService.getOverheadSummary = async () => ({ total_expense: 250 });
  purchaseService.getPurchases = async () => ({ total_amount: 2250 });
  invoicePdfService.generateInvoicesPdf = (...args) => {
    pdfArguments = args;
  };

  try {
    await invoiceController.downloadWeeklyPdf({
      query: { startDate: '2026-11-14', endDate: '2026-11-20' }
    }, { setHeader() {} });

    assert.equal(pdfArguments[3], 250);
    assert.equal(pdfArguments[4], 2250);
    assert.equal(pdfArguments[0][0].period_credit_discount, 250);
    assert.deepEqual(pdfArguments[5], {
      applied_amount: 400,
      remaining_balance: 0,
      invoice_applied_amount: 250
    });
  } finally {
    invoiceService.getInvoicesForWeek = originalGetInvoicesForWeek;
    invoicePeriodCreditService.applyCreditsToWeek = originalApplyCreditsToWeek;
    invoicePeriodCreditService.getSourceCredit = originalGetSourceCredit;
    invoicePeriodCreditService.getInvoiceCreditApplications = originalGetInvoiceCreditApplications;
    invoicePeriodCreditService.getAvailableBalanceForWeek = originalGetAvailableBalanceForWeek;
    overheadService.getOverheadSummary = originalGetOverheadSummary;
    purchaseService.getPurchases = originalGetPurchases;
    invoicePdfService.generateInvoicesPdf = originalGenerateInvoicesPdf;
  }
});

test('weekly PDF applies manually selected invoice credits once and includes the discount', async () => {
  const originalGetInvoicesForWeek = invoiceService.getInvoicesForWeek;
  const originalApplyCreditsToWeek = invoicePeriodCreditService.applyCreditsToWeek;
  const originalGetSourceCredit = invoicePeriodCreditService.getSourceCredit;
  const originalGetInvoiceCreditApplications = invoicePeriodCreditService.getInvoiceCreditApplications;
  const originalGetAvailableBalanceForWeek = invoicePeriodCreditService.getAvailableBalanceForWeek;
  const originalApplyCreditsToInvoices = invoicePeriodCreditService.applyCreditsToInvoices;
  const originalGetOverheadSummary = overheadService.getOverheadSummary;
  const originalGetPurchases = purchaseService.getPurchases;
  const originalGenerateInvoicesPdf = invoicePdfService.generateInvoicesPdf;
  const invoiceId = '507f1f77bcf86cd799439011';
  let appliedAllocations;
  let pdfArguments;
  const invoice = {
    _id: { toString: () => invoiceId },
    invoice_number: 'INV-1',
    grand_total: 1000
  };
  invoiceService.getInvoicesForWeek = async () => [invoice];
  invoicePeriodCreditService.applyCreditsToWeek = async () => ({
    applied_amount: 0,
    remaining_balance: 500
  });
  invoicePeriodCreditService.getSourceCredit = async () => null;
  invoicePeriodCreditService.getInvoiceCreditApplications = async () =>
    appliedAllocations ? [{ invoice_id: invoiceId, amount: 250 }] : [];
  invoicePeriodCreditService.getAvailableBalanceForWeek = async () => (
    appliedAllocations ? 250 : 500
  );
  invoicePeriodCreditService.applyCreditsToInvoices = async (...args) => {
    appliedAllocations = args;
  };
  overheadService.getOverheadSummary = async () => ({ total_expense: 0 });
  purchaseService.getPurchases = async () => ({ total_amount: 1000 });
  invoicePdfService.generateInvoicesPdf = (...args) => {
    pdfArguments = args;
  };
  const response = {
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value;
    }
  };

  try {
    await invoiceController.downloadWeeklyPdfWithInvoiceCredits({
      body: {
        startDate: '2026-11-14',
        endDate: '2026-11-20',
        allocations: [{ invoice_id: invoiceId, amount: 250 }]
      },
      user: { _id: 'admin-id' }
    }, response);

    assert.deepEqual(appliedAllocations[2], [{
      invoice_id: invoice._id,
      invoice_total: 1000,
      amount: 250
    }]);
    assert.equal(pdfArguments[0][0].period_credit_discount, 250);
    assert.equal(pdfArguments[5].invoice_applied_amount, 250);
    assert.equal(response.headers['Content-Type'], 'application/pdf');
  } finally {
    invoiceService.getInvoicesForWeek = originalGetInvoicesForWeek;
    invoicePeriodCreditService.applyCreditsToWeek = originalApplyCreditsToWeek;
    invoicePeriodCreditService.getSourceCredit = originalGetSourceCredit;
    invoicePeriodCreditService.getInvoiceCreditApplications = originalGetInvoiceCreditApplications;
    invoicePeriodCreditService.getAvailableBalanceForWeek = originalGetAvailableBalanceForWeek;
    invoicePeriodCreditService.applyCreditsToInvoices = originalApplyCreditsToInvoices;
    overheadService.getOverheadSummary = originalGetOverheadSummary;
    purchaseService.getPurchases = originalGetPurchases;
    invoicePdfService.generateInvoicesPdf = originalGenerateInvoicesPdf;
  }
});
