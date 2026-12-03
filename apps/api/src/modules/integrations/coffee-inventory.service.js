const upstreamError = (statusCode, message) => Object.assign(new Error(message), { statusCode });

async function requestCoffee(path, { method = 'GET', body, actor } = {}) {
  const baseUrl = process.env.BARAJA_AMPHITHEATER_API_URL;
  const secret = process.env.BARAJA_STORE_INTEGRATION_SECRET;
  if (!baseUrl || !secret) {
    throw upstreamError(503, 'Integrasi stok Baraja Coffee belum dikonfigurasi.');
  }

  let response;
  try {
    response = await fetch(
      `${baseUrl.replace(/\/+$/, '')}/api/integration/store/${path}`,
      {
        method,
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${secret}`,
          ...(actor?.id ? { 'x-store-actor-id': actor.id } : {}),
          ...(body ? { 'content-type': 'application/json' } : {})
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(10000)
      }
    );
  } catch (error) {
    throw upstreamError(502, `Tidak dapat menghubungi Baraja Coffee: ${error.message}`);
  }

  let result;
  try {
    result = await response.json();
  } catch (error) {
    throw upstreamError(502, `Baraja Coffee mengirim respons yang tidak valid: ${error.message}`);
  }

  if (!response.ok) {
    const statusCode = response.status >= 400 && response.status < 500
      ? response.status
      : 502;
    throw upstreamError(
      statusCode,
      result?.message || `Permintaan ke Baraja Coffee gagal (HTTP ${response.status}).`
    );
  }
  if (!result || result.success === false || result.data === undefined) {
    throw upstreamError(502, 'Baraja Coffee tidak mengembalikan data yang diharapkan.');
  }
  return result.data;
}

async function getCoffeeInventory() {
  return requestCoffee('inventory');
}

async function getCoffeeRecipes() {
  return requestCoffee('recipes');
}

async function createCoffeeRecipe(body) {
  return requestCoffee('recipes', { method: 'POST', body });
}

async function createCoffeeIngredient(body) {
  return requestCoffee('ingredients', { method: 'POST', body });
}

async function updateCoffeeIngredient(productId, body) {
  return requestCoffee(`ingredients/${encodeURIComponent(productId)}`, {
    method: 'PUT',
    body
  });
}

async function deleteCoffeeIngredient(productId) {
  return requestCoffee(`ingredients/${encodeURIComponent(productId)}`, {
    method: 'DELETE'
  });
}

async function updateCoffeeRecipe(recipeId, body) {
  return requestCoffee(`recipes/${encodeURIComponent(recipeId)}`, {
    method: 'PUT',
    body
  });
}

async function createCoffeeRecipeMix(body) {
  return requestCoffee('recipe-mixes', { method: 'POST', body });
}

async function updateCoffeeRecipeMix(mixId, body) {
  return requestCoffee(`recipe-mixes/${encodeURIComponent(mixId)}`, {
    method: 'PUT',
    body
  });
}

async function deleteCoffeeRecipeMix(mixId) {
  return requestCoffee(`recipe-mixes/${encodeURIComponent(mixId)}`, {
    method: 'DELETE'
  });
}

async function adjustCoffeeIngredientStock(productId, body) {
  return requestCoffee(`ingredients/${encodeURIComponent(productId)}/stock`, {
    method: 'PUT',
    body
  });
}

async function mapStoreProductToCoffeeIngredient(body) {
  return requestCoffee('product-mappings', { method: 'PUT', body });
}

async function syncStoreProductToCoffeeIngredient(body) {
  return requestCoffee('ingredients/sync-store-product', { method: 'POST', body });
}

async function getCoffeePrepWorkspace(actor) {
  return requestCoffee('prep/workspace', { actor });
}

async function getCoffeePrepDefinitions(outletId, actor) {
  return requestCoffee(`prep/definitions?outletId=${encodeURIComponent(outletId)}`, { actor });
}

async function getCoffeePrepBatches(outletId, actor) {
  return requestCoffee(`prep/batches?outletId=${encodeURIComponent(outletId)}`, { actor });
}

async function createCoffeePrepBatch(body, actor) {
  return requestCoffee('prep/batches', { method: 'POST', body, actor });
}

async function submitCoffeePrepBatch(batchId, body, actor) {
  return requestCoffee(`prep/batches/${encodeURIComponent(batchId)}/submit`, {
    method: 'POST',
    body,
    actor
  });
}

async function decideCoffeePrepBatch(batchId, body, actor) {
  return requestCoffee(`prep/batches/${encodeURIComponent(batchId)}/decision`, {
    method: 'POST',
    body,
    actor
  });
}

async function postCoffeePrepBatch(batchId, actor) {
  return requestCoffee(`prep/batches/${encodeURIComponent(batchId)}/post`, {
    method: 'POST',
    body: {},
    actor
  });
}

async function getCoffeePrepBatchLabels(batchId, actor) {
  return requestCoffee(`prep/batches/${encodeURIComponent(batchId)}/labels`, { actor });
}

module.exports = {
  getCoffeeInventory,
  getCoffeeRecipes,
  createCoffeeRecipe,
  createCoffeeIngredient,
  updateCoffeeIngredient,
  deleteCoffeeIngredient,
  updateCoffeeRecipe,
  createCoffeeRecipeMix,
  updateCoffeeRecipeMix,
  deleteCoffeeRecipeMix,
  adjustCoffeeIngredientStock,
  mapStoreProductToCoffeeIngredient,
  syncStoreProductToCoffeeIngredient,
  getCoffeePrepWorkspace,
  getCoffeePrepDefinitions,
  getCoffeePrepBatches,
  createCoffeePrepBatch,
  submitCoffeePrepBatch,
  decideCoffeePrepBatch,
  postCoffeePrepBatch,
  getCoffeePrepBatchLabels
};
