const Overhead = require('../overheads/overhead.model');
const oauth2ClientService = require('./oauth2-client.service');
const invoiceService = require('../invoices/invoice.service');
const coffeeInventoryService = require('../integrations/coffee-inventory.service');
const { calculateProductHpp } = require('./product-hpp.service');

const dateToLocalIso = (date) => [
  date.getFullYear(),
  String(date.getMonth() + 1).padStart(2, '0'),
  String(date.getDate()).padStart(2, '0')
].join('-');

const getPeriodRange = (period, startDate, endDate) => {
  const start = startDate ? new Date(startDate) : new Date();
  const end = endDate ? new Date(endDate) : new Date(start);

  if (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) start.setHours(0, 0, 0, 0);
  if (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)) end.setHours(23, 59, 59, 999);

  if (!startDate || !endDate) {
    if (period === 'daily') {
      start.setHours(0, 0, 0, 0);
      end.setTime(start.getTime());
      end.setHours(23, 59, 59, 999);
    } else if (period === 'weekly') {
      start.setHours(0, 0, 0, 0);
      start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
      end.setTime(start.getTime());
      end.setDate(end.getDate() + 6);
      end.setHours(23, 59, 59, 999);
    } else if (period === 'monthly') {
      start.setDate(1);
      start.setHours(0, 0, 0, 0);
      end.setFullYear(start.getFullYear(), start.getMonth() + 1, 0);
      end.setHours(23, 59, 59, 999);
    } else if (period === 'yearly') {
      start.setMonth(0, 1);
      start.setHours(0, 0, 0, 0);
      end.setMonth(11, 31);
      end.setHours(23, 59, 59, 999);
    }
  }

  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    throw new Error('Rentang tanggal laba rugi tidak valid.');
  }

  return { start, end };
};

class ProfitLossService {
  async calculateProfitLoss(query = {}) {
    const { period = 'monthly', startDate, endDate, operating_expense } = query;
    const range = getPeriodRange(period, startDate, endDate);
    const dateFilter = { $gte: range.start, $lte: range.end };

    // 1. Fetch sales & revenue from external API via OAuth 2
    const reportStartDate = dateToLocalIso(range.start);
    const reportEndDate = dateToLocalIso(range.end);
    const [salesReport, invoices, productSales, recipesData] = await Promise.all([
      oauth2ClientService.fetchExternalSalesData(
        period,
        reportStartDate,
        reportEndDate
      ),
      invoiceService.getInvoicesForDateRange(
        reportStartDate,
        reportEndDate
      ),
      oauth2ClientService.fetchProductSales(reportStartDate, reportEndDate),
      coffeeInventoryService.getCoffeeRecipes()
    ]);
    const totalRevenue = salesReport.total_sales;
    const productHpp = await calculateProductHpp({
      sales: productSales.products,
      recipesData,
      end: range.end
    });
    const totalCogs = productHpp.total_cogs;
    const knownCogs = productHpp.known_cogs;
    const purchaseInvoiceTotal = Math.round(invoices.reduce(
      (total, invoice) => total + (Number(invoice.grand_total) || 0), 0
    ) * 100) / 100;
    const purchaseInvoiceBreakdown = invoices.map((invoice) => ({
      invoice_number: invoice.invoice_number,
      invoice_date: invoice.invoice_date,
      marketlist_number: invoice.marketlist_id?.marketlist_number || '',
      supplier_name: invoice.supplier_id?.name || '',
      grand_total: Number(invoice.grand_total) || 0,
      status: invoice.status
    }));

    // 3. Fetch Real Overhead Expenses from database
    const overheadFilter = { expense_date: dateFilter };

    const recordedOverheads = await Overhead.find(overheadFilter);
    let totalRealOverhead = 0;
    const overheadByCategory = {};

    recordedOverheads.forEach((item) => {
      totalRealOverhead += item.amount || 0;
      const cat = item.category || 'lain_lain';
      overheadByCategory[cat] = (overheadByCategory[cat] || 0) + item.amount;
    });

    // Use the adjustable expense when sent; otherwise use recorded overhead.
    let opExpenses = totalRealOverhead;
    let isRealData = true;
    if (operating_expense !== undefined && operating_expense !== null && operating_expense !== '') {
      opExpenses = Number(operating_expense);
      isRealData = false;
    }

    // 4. Profit Calculations
    const grossProfit = productHpp.complete ? totalRevenue - totalCogs : null;
    const grossMarginPercent = productHpp.complete && totalRevenue > 0
      ? Number(((grossProfit / totalRevenue) * 100).toFixed(2))
      : null;

    const netProfit = productHpp.complete ? grossProfit - opExpenses : null;
    const netMarginPercent = productHpp.complete && totalRevenue > 0
      ? Number(((netProfit / totalRevenue) * 100).toFixed(2))
      : null;

    return {
      period,
      currency: 'IDR',
      oauth2_info: {
        source: salesReport.source || 'External Sales API via OAuth 2',
        authenticated_via: 'OAuth 2.0 Bearer Token'
      },
      summary: {
        total_revenue: totalRevenue,
        total_cogs: totalCogs,
        cogs_complete: productHpp.complete,
        known_cogs: knownCogs,
        cogs_product_count: productHpp.product_breakdown.length,
        cogs_sales_product_count: productSales.products.length,
        cogs_missing_products: productHpp.missing_products,
        purchase_invoice_total: purchaseInvoiceTotal,
        purchase_invoice_count: invoices.length,
        // Legacy field retained for existing API consumers.
        cogs_invoice_count: invoices.length,
        gross_profit: grossProfit,
        gross_margin_percentage: grossMarginPercent,
        operating_expenses: opExpenses,
        is_real_overhead: isRealData,
        total_recorded_overhead: totalRealOverhead,
        net_profit: netProfit,
        net_margin_percentage: netMarginPercent
      },
      sales_breakdown: salesReport.sales_breakdown || [],
      payment_breakdown: salesReport.payment_breakdown || [],
      total_payment_income: salesReport.total_payment_income || 0,
      daily_trends: salesReport.daily_trends || [],
      purchase_invoice_breakdown: purchaseInvoiceBreakdown,
      // Legacy field retained for existing API consumers.
      invoice_cogs_breakdown: purchaseInvoiceBreakdown,
      product_cogs_breakdown: productHpp.product_breakdown,
      overhead_breakdown: Object.entries(overheadByCategory).map(([category, amount]) => ({
        category,
        amount
      })),
      calculated_at: new Date().toISOString()
    };
  }
}

module.exports = new ProfitLossService();
