const API_BASE = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000/api/v1';

export const getStoredToken = () => {
  if (typeof window !== 'undefined') {
    return localStorage.getItem('baraja_access_token');
  }
  return null;
};

export const setStoredUser = (user, token) => {
  if (typeof window !== 'undefined') {
    if (token) localStorage.setItem('baraja_access_token', token);
    if (user) localStorage.setItem('baraja_user', JSON.stringify(user));
  }
};

export const getStoredUser = () => {
  if (typeof window !== 'undefined') {
    const raw = localStorage.getItem('baraja_user');
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (e) {
        return null;
      }
    }
  }
  return null;
};

export const clearStoredAuth = () => {
  if (typeof window !== 'undefined') {
    localStorage.removeItem('baraja_access_token');
    localStorage.removeItem('baraja_user');
  }
};

export async function fetchApi(endpoint, options = {}) {
  const token = getStoredToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {})
  };

  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    ...options,
    headers
  });

  const json = await res.json().catch(() => null);

  if (!res.ok) {
    throw new Error(json?.message || json?.error || `Request failed with status ${res.status}`);
  }

  return json;
}

async function uploadAuthenticatedFile(endpoint, file) {
  const token = getStoredToken();
  const formData = new FormData();
  formData.append('photo', file);
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
    body: formData
  });
  const json = await response.json().catch(() => null);
  if (!response.ok) {
    throw new Error(json?.message || json?.error || `Request failed with status ${response.status}`);
  }
  return json;
}

async function fetchAuthenticatedBlob(endpoint) {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || error?.error || `Request failed with status ${response.status}`);
  }
  return response.blob();
}

export async function downloadCashFlowPdf(payload, filename = 'laporan-arus-kas.pdf') {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE}/cash-flow/export/pdf`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || error?.error || `Request failed with status ${response.status}`);
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadAuthenticatedFile(endpoint, filename) {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE}${endpoint}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {}
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || error?.error || `Request failed with status ${response.status}`);
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadAuthenticatedPostFile(endpoint, payload, filename) {
  const token = getStoredToken();
  const response = await fetch(`${API_BASE}${endpoint}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new Error(error?.message || error?.error || `Request failed with status ${response.status}`);
  }

  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  // Auth & Profile
  login: (email, password) =>
    fetchApi('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password })
    }),
  getMe: () => fetchApi('/auth/me'),
  getProfile: () => fetchApi('/auth/me'),
  updateProfile: (data) =>
    fetchApi('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  changePassword: (data) =>
    fetchApi('/auth/change-password', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),

  // Dashboard
  getDashboardMetrics: () => fetchApi('/dashboard'),

  // Master Data
  getProducts: (params = '') => fetchApi(`/products${params}`),
  getCategories: () => fetchApi('/products/categories'),
  getLatestPrices: () => fetchApi('/prices/overview'),
  getProductPriceHistory: (id) => fetchApi(`/prices/products/${id}`),
  getWasteRecords: (params = '') => fetchApi(`/waste${params}`),
  getDailyInventoryReconciliation: (params) =>
    fetchApi(`/inventory/daily?${params}`),
  getStandaloneStockItems: () => fetchApi('/inventory/standalone-stock'),
  updateStandaloneStockItem: (id, data) =>
    fetchApi(`/inventory/standalone-stock/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  getStandaloneStockOpnames: () => fetchApi('/inventory/standalone-stock/opnames'),
  exportStandaloneStockReport: (data, filename) =>
    downloadAuthenticatedPostFile('/inventory/standalone-stock/report', data, filename),
  recordStandaloneStockOpname: (data) =>
    fetchApi('/inventory/standalone-stock/opname', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  importStockOpname: (data) =>
    fetchApi('/inventory/stock-opname/import', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  exportStockOpname: (data, filename) =>
    downloadAuthenticatedPostFile('/inventory/stock-opname/export', data, filename),
  calculateStockVariance: (data) =>
    fetchApi('/inventory/stock-variance/calculate', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  exportStockVariancePdf: (data, filename) =>
    downloadAuthenticatedPostFile('/inventory/stock-variance/pdf', data, filename),
  getCoffeeInventory: () => fetchApi('/integration/coffee/inventory'),
  getCoffeePrepWorkspace: () => fetchApi('/integration/coffee/prep/workspace'),
  getCoffeePrepDefinitions: (outletId) =>
    fetchApi(`/integration/coffee/prep/definitions?outletId=${encodeURIComponent(outletId)}`),
  getCoffeePrepBatches: (outletId) =>
    fetchApi(`/integration/coffee/prep/batches?outletId=${encodeURIComponent(outletId)}`),
  createCoffeePrepBatch: (data) =>
    fetchApi('/integration/coffee/prep/batches', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  submitCoffeePrepBatch: (batchId, data) =>
    fetchApi(`/integration/coffee/prep/batches/${encodeURIComponent(batchId)}/submit`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  decideCoffeePrepBatch: (batchId, data) =>
    fetchApi(`/integration/coffee/prep/batches/${encodeURIComponent(batchId)}/decision`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  postCoffeePrepBatch: (batchId) =>
    fetchApi(`/integration/coffee/prep/batches/${encodeURIComponent(batchId)}/post`, {
      method: 'POST'
    }),
  getCoffeePrepBatchLabels: (batchId) =>
    fetchApi(`/integration/coffee/prep/batches/${encodeURIComponent(batchId)}/labels`),
  adjustCoffeeIngredientStock: (productId, data) =>
    fetchApi(`/integration/coffee/ingredients/${encodeURIComponent(productId)}/stock`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  updateCoffeeIngredient: (productId, data) =>
    fetchApi(`/integration/coffee/ingredients/${encodeURIComponent(productId)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  mapStoreProductToCoffeeIngredient: (data) =>
    fetchApi('/integration/coffee/product-mappings', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  syncStoreProductToCoffeeIngredient: (data) =>
    fetchApi('/integration/coffee/ingredients/sync-store-product', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  getCoffeeRecipes: () => fetchApi('/integration/coffee/recipes'),
  createCoffeeRecipe: (data) =>
    fetchApi('/integration/coffee/recipes', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateCoffeeRecipe: (recipeId, data) =>
    fetchApi(`/integration/coffee/recipes/${encodeURIComponent(recipeId)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  createCoffeeRecipeMix: (data) =>
    fetchApi('/integration/coffee/recipe-mixes', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateCoffeeRecipeMix: (mixId, data) =>
    fetchApi(`/integration/coffee/recipe-mixes/${encodeURIComponent(mixId)}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteCoffeeRecipeMix: (mixId) =>
    fetchApi(`/integration/coffee/recipe-mixes/${encodeURIComponent(mixId)}`, {
      method: 'DELETE'
    }),
  createWasteRecord: (data) =>
    fetchApi('/waste', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  syncWasteRecord: (id) =>
    fetchApi(`/waste/${id}/sync`, {
      method: 'POST'
    }),
  getSuppliers: () => fetchApi('/suppliers'),
  createSupplier: (data) =>
    fetchApi('/suppliers', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Marketlists
  getMarketlists: (params = '') => fetchApi(`/marketlists${params}`),
  getDailyMarketlistPrint: (requiredDate) =>
    fetchApi(`/marketlists/daily-print?required_date=${encodeURIComponent(requiredDate)}`),
  getMarketlistById: (id) => fetchApi(`/marketlists/${id}`),
  createMarketlist: (data) =>
    fetchApi('/marketlists', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  submitMarketlist: (id) =>
    fetchApi(`/marketlists/${id}/submit`, {
      method: 'POST'
    }),
  completeMarketlist: (id) =>
    fetchApi(`/marketlists/${id}/complete`, {
      method: 'POST'
    }),
  approveMarketlist: (id, note) =>
    fetchApi(`/marketlists/${id}/approve`, {
      method: 'POST',
      body: JSON.stringify({ note })
    }),
  rejectMarketlist: (id, reason) =>
    fetchApi(`/marketlists/${id}/reject`, {
      method: 'POST',
      body: JSON.stringify({ reason })
    }),
  requestRevision: (id, note) =>
    fetchApi(`/marketlists/${id}/revision`, {
      method: 'POST',
      body: JSON.stringify({ note })
    }),

  // Notes
  getMarketlistNotes: (id) => fetchApi(`/marketlists/${id}/notes`),
  updateMarketlistNotes: (id, note) =>
    fetchApi(`/marketlists/${id}/notes`, {
      method: 'PUT',
      body: JSON.stringify({ note })
    }),

  // Receiving (Surat Jalan Digital)
  getReceiptsByMarketlist: (marketlistId) => fetchApi(`/marketlists/${marketlistId}/receipts`),
  uploadReceiptPhoto: (marketlistId, file) =>
    uploadAuthenticatedFile(`/marketlists/${marketlistId}/receipts/photos`, file),
  getReceiptPhoto: (url) => {
    if (!/^\/receipts\/photos\/[a-f\d]{24}\/[a-f\d-]{36}\.(jpg|png|webp)$/i.test(url)) {
      throw new Error('URL foto penerimaan tidak valid.');
    }
    return fetchAuthenticatedBlob(url);
  },
  deleteReceiptPhoto: (marketlistId, url) => {
    const prefix = `/receipts/photos/${marketlistId}/`;
    if (!url.startsWith(prefix)) {
      throw new Error('Foto tidak terkait dengan Marketlist ini.');
    }
    const filename = url.slice(prefix.length);
    return fetchApi(`/marketlists/${marketlistId}/receipts/photos/${encodeURIComponent(filename)}`, {
      method: 'DELETE'
    });
  },
  createReceipt: (marketlistId, data) =>
    fetchApi(`/marketlists/${marketlistId}/receipts`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateReceipt: (receiptId, data) =>
    fetchApi(`/receipts/${receiptId}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),
  syncReceipt: (receiptId) =>
    fetchApi(`/integration/receipts/${receiptId}/sync`, {
      method: 'POST'
    }),
  getReceiptById: (id) => fetchApi(`/receipts/${id}`),

  // Invoices
  getInvoices: (params = '') => fetchApi(`/invoices${params}`),
  getInvoiceById: (id) => fetchApi(`/invoices/${id}`),
  updateInvoiceItems: (id, items) =>
    fetchApi(`/invoices/${id}/items`, {
      method: 'PATCH',
      body: JSON.stringify({ items })
    }),
  refreshInvoicePrices: (id) =>
    fetchApi(`/invoices/${id}/refresh-prices`, {
      method: 'POST'
    }),
  generateInvoice: (marketlistId, options = {}) =>
    fetchApi(`/marketlists/${marketlistId}/invoices/generate`, {
      method: 'POST',
      body: JSON.stringify(options)
    }),
  regenerateAllInvoices: () =>
    fetchApi('/invoices/generate-all', {
      method: 'POST'
    }),
  getInvoicePdfUrl: (id) => {
    const token = getStoredToken();
    return `${API_BASE}/invoices/${id}/pdf${token ? `?token=${encodeURIComponent(token)}` : ''}`;
  },
  getWeeklyInvoicePdfUrl: (startDate, endDate) => {
    const token = getStoredToken();
    const params = new URLSearchParams({ startDate, endDate });
    if (token) params.set('token', token);
    return `${API_BASE}/invoices/weekly-pdf?${params.toString()}`;
  },
  downloadInvoicePeriodPdf: (startDate, endDate, weekly = false, allocations = []) => {
    const params = new URLSearchParams({ startDate, endDate });
    const filename = `invoice-${startDate}-${endDate}.pdf`;
    if (weekly && allocations.length) {
      return downloadAuthenticatedPostFile('/invoices/weekly-pdf', {
        startDate,
        endDate,
        allocations
      }, filename);
    }
    const route = weekly ? '/invoices/weekly-pdf' : '/invoices/export/pdf';
    return downloadAuthenticatedFile(`${route}?${params.toString()}`, filename);
  },
  downloadInvoicePeriodExcel: (startDate, endDate) => {
    const params = new URLSearchParams({ startDate, endDate });
    const filename = `invoice-${startDate}-${endDate}.xlsx`;
    return downloadAuthenticatedFile(`/invoices/export/excel?${params.toString()}`, filename);
  },
  getDebtReportPdfUrl: (startDate, endDate) => {
    const token = getStoredToken();
    const params = new URLSearchParams({ startDate, endDate });
    if (token) params.set('token', token);
    return `${API_BASE}/purchases/debts/report-pdf?${params.toString()}`;
  },
  getWeeklyInvoiceSummary: (startDate, endDate) => {
    const params = new URLSearchParams({ startDate, endDate });
    return fetchApi(`/invoices/weekly-summary?${params.toString()}`);
  },
  recordWeeklyInvoiceCredit: (data) =>
    fetchApi('/invoices/weekly-credits', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Profit & Loss (Laba Rugi) with OAuth 2
  getProfitLoss: (params = '') => fetchApi(`/finance/profit-loss${params}`),
  getFinancialStatements: (params = '') => fetchApi(`/finance/statements${params}`),
  getOpeningBalances: () => fetchApi('/finance/opening-balances'),
  saveOpeningBalances: (data) =>
    fetchApi('/finance/opening-balances', {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  getFinancialJournals: (params = '') => fetchApi(`/finance/journals${params}`),
  createFinancialJournal: (data) =>
    fetchApi('/finance/journals', {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Purchase Transactions (Pencatatan Pembelian ke Supplier)
  getPurchases: (params = '') => fetchApi(`/purchases${params}`),
  getDailyPurchaseSummary: (params = '') => fetchApi(`/purchases/daily-summary${params}`),
  getPurchaseById: (id) => fetchApi(`/purchases/${id}`),
  createPurchase: (data) =>
    fetchApi('/purchases', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updatePurchase: (id, data) =>
    fetchApi(`/purchases/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deletePurchase: (id) =>
    fetchApi(`/purchases/${id}`, {
      method: 'DELETE'
    }),
  // Debt management (Purchases / Supplier)
  getDebts: (params = '') => fetchApi(`/purchases/debts${params}`),
  getSupplierCredits: () => fetchApi('/purchases/supplier-credits'),
  getPurchasePayments: (id) => fetchApi(`/purchases/${id}/payments`),
  recordDebtPayment: (id, data) =>
    fetchApi(`/purchases/${id}/payments`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Arus Kas & Saldo Kas/Bank
  getCashFlowSummary: (params = '') => fetchApi(`/cash-flow/summary${params}`),
  getCashFlowMutations: (params = '') => fetchApi(`/cash-flow/mutations${params}`),
  reconcilePurchaseMutations: (data) =>
    fetchApi('/cash-flow/reconciliation/purchases', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  savePurchaseReconciliations: (data) =>
    fetchApi('/cash-flow/reconciliation/purchases/save', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  reconcileCashWithdrawals: (data) =>
    fetchApi('/cash-flow/reconciliation/cash-withdrawals', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  createCashWithdrawalFromStatement: (data) =>
    fetchApi('/cash-flow/reconciliation/cash-withdrawals/create', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  getCashWithdrawalOverheads: (withdrawalId) =>
    fetchApi(`/cash-flow/reconciliation/cash-withdrawals/${withdrawalId}/overheads`),
  saveCashWithdrawalReconciliations: (data) =>
    fetchApi('/cash-flow/reconciliation/cash-withdrawals/save', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  recordCashIn: (data) =>
    fetchApi('/cash-flow/in', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  recordWithdrawal: (data) =>
    fetchApi('/cash-flow/withdraw', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  recordCashDeposit: (data) =>
    fetchApi('/cash-flow/deposit', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  recordCashOut: (data) =>
    fetchApi('/cash-flow/out', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  deleteCashTransaction: (id) =>
    fetchApi(`/cash-flow/${id}`, {
      method: 'DELETE'
    }),

  // Kelola Biaya Overhead & Hutang Operasional
  getOverheads: (params = '') => fetchApi(`/overheads${params}`),
  getOverheadSummary: (params = '') => fetchApi(`/overheads/summary${params}`),
  getOverheadDebts: (params = '') => fetchApi(`/overheads/debts${params}`),
  getOverheadById: (id) => fetchApi(`/overheads/${id}`),
  createOverhead: (data) =>
    fetchApi('/overheads', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateOverhead: (id, data) =>
    fetchApi(`/overheads/${id}`, {
      method: 'PUT',
      body: JSON.stringify(data)
    }),
  deleteOverhead: (id) =>
    fetchApi(`/overheads/${id}`, {
      method: 'DELETE'
    }),
  recordOverheadPayment: (id, data) =>
    fetchApi(`/overheads/${id}/payments`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  getOverheadPayments: (id) => fetchApi(`/overheads/${id}/payments`),

  // User Management & RBAC
  getUsers: (params = '') => fetchApi(`/users${params}`),
  getUserById: (id) => fetchApi(`/users/${id}`),
  createUser: (data) =>
    fetchApi('/users', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateUser: (id, data) =>
    fetchApi(`/users/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),
  deleteUser: (id) =>
    fetchApi(`/users/${id}`, {
      method: 'DELETE'
    }),

  // Locations
  getLocations: () => fetchApi('/locations'),

  // Marketlist per-item approval
  approveItems: (id, data) =>
    fetchApi(`/marketlists/${id}/approve-items`, {
      method: 'POST',
      body: JSON.stringify(data)
    }),

  // Products & Master Data
  createProduct: (data) =>
    fetchApi('/products', {
      method: 'POST',
      body: JSON.stringify(data)
    }),
  updateProduct: (id, data) =>
    fetchApi(`/products/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(data)
    }),
  deleteProduct: (id) =>
    fetchApi(`/products/${id}`, {
      method: 'DELETE'
    }),
  getUnits: () => fetchApi('/products/units'),
  getCategories: () => fetchApi('/products/categories')
};
