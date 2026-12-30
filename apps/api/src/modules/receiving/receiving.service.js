const GoodsReceipt = require('./goods-receipt.model');
const GoodsReceiptItem = require('./goods-receipt-item.model');
const Marketlist = require('../marketlists/marketlist.model');
const MarketlistItem = require('../marketlists/marketlist-item.model');
const Purchase = require('../purchases/purchase.model');
const PurchaseItem = require('../purchases/purchase-item.model');
const ProductPrice = require('../prices/product-price.model');
const Waste = require('../waste/waste.model');
const auditService = require('../audit/audit.service');
const integrationService = require('../integrations/integration.service');
const receiptPhotoStorage = require('./receipt-photo.storage');
const { generateGoodsReceiptNumber } = require('../../utils/number-generator');
const mongoose = require('mongoose');
const { MARKETLIST_STATUS, GOODS_RECEIPT_STATUS, RECEIVING_STATUS, PURCHASE_STATUS } = require('@purchasing/constants');

const getItemReceivingStatus = (accepted, rejected, requested, isChecked) => {
  if (!isChecked) return RECEIVING_STATUS.PENDING;
  if (accepted === 0 && rejected > 0) return RECEIVING_STATUS.REJECTED;
  if (requested <= 0 && accepted <= 0) return RECEIVING_STATUS.PENDING;
  if (Math.abs(accepted - requested) <= 1e-9) return RECEIVING_STATUS.COMPLETE;
  if (accepted < requested) return RECEIVING_STATUS.PARTIAL;
  return RECEIVING_STATUS.OVER_RECEIVED;
};

class ReceivingService {
  async uploadReceiptPhoto(marketlistId, file) {
    if (!mongoose.Types.ObjectId.isValid(marketlistId)) {
      const error = new Error('Marketlist tidak valid.');
      error.statusCode = 400;
      throw error;
    }
    const marketlist = await Marketlist.findById(marketlistId).select('_id status');
    if (!marketlist) {
      const error = new Error('Marketlist tidak ditemukan.');
      error.statusCode = 404;
      throw error;
    }

    const receivableStatuses = [
      MARKETLIST_STATUS.APPROVED,
      MARKETLIST_STATUS.PARTIAL_REJECTION,
      MARKETLIST_STATUS.IN_PROGRESS,
      MARKETLIST_STATUS.PARTIALLY_RECEIVED
    ];
    if (!receivableStatuses.includes(marketlist.status)) {
      const error = new Error('Marketlist ini tidak dapat menerima bukti foto.');
      error.statusCode = 409;
      throw error;
    }

    return receiptPhotoStorage.savePhoto(marketlist._id.toString(), file);
  }

  async getReceiptPhoto(marketlistId, filename) {
    return receiptPhotoStorage.readPhoto(marketlistId, filename);
  }

  async deleteReceiptPhoto(marketlistId, filename) {
    if (!mongoose.Types.ObjectId.isValid(marketlistId)) {
      const error = new Error('Marketlist tidak valid.');
      error.statusCode = 400;
      throw error;
    }
    const normalizedMarketlistId = marketlistId.toLowerCase();
    const normalizedFilename = filename.toLowerCase();
    const url = `/receipts/photos/${normalizedMarketlistId}/${normalizedFilename}`;
    const attachedReceipt = await GoodsReceipt.exists({
      marketlist_id: normalizedMarketlistId,
      'attachments.url': url
    });
    if (attachedReceipt) {
      const error = new Error('Foto yang sudah terlampir pada penerimaan tidak dapat dihapus.');
      error.statusCode = 409;
      throw error;
    }
    await receiptPhotoStorage.deletePhoto(normalizedMarketlistId, normalizedFilename);
  }

  async getExpectedQuantityMap(marketlist, marketlistItems) {
    if (!marketlist.purchase_tracking_started) {
      return new Map(marketlistItems.map((item) => [item._id.toString(), item.requested_qty]));
    }

    const purchases = await Purchase.find({
      marketlist_id: marketlist._id,
      status: PURCHASE_STATUS.VERIFIED
    }).select('_id');
    const purchaseItems = purchases.length
      ? await PurchaseItem.aggregate([
          {
            $match: {
              purchase_id: { $in: purchases.map((purchase) => purchase._id) },
              marketlist_item_id: { $ne: null }
            }
          },
          {
            $group: {
              _id: '$marketlist_item_id',
              quantity: { $sum: '$actual_qty' }
            }
          }
        ])
      : [];
    return new Map(purchaseItems.map((item) => [item._id.toString(), item.quantity]));
  }

  async getReceiptsByMarketlist(marketlistId) {
    const receipts = await GoodsReceipt.find({ marketlist_id: marketlistId })
      .populate('received_by', 'name email')
      .populate('supplier_id', 'name code')
      .sort({ received_at: -1 });

    const receiptIds = receipts.map((r) => r._id);
    const allItems = await GoodsReceiptItem.find({ receipt_id: { $in: receiptIds } })
      .populate({
        path: 'marketlist_item_id',
        select: 'product_snapshot requested_qty unit_price subtotal'
      });

    const itemsMap = new Map();
    allItems.forEach((it) => {
      const rid = it.receipt_id.toString();
      if (!itemsMap.has(rid)) itemsMap.set(rid, []);
      itemsMap.get(rid).push(it);
    });

    return receipts.map((r) => ({
      ...r.toObject(),
      items: itemsMap.get(r._id.toString()) || []
    }));
  }

  async getReceiptById(id) {
    const receipt = await GoodsReceipt.findById(id)
      .populate('received_by', 'name email role')
      .populate('supplier_id', 'name code')
      .populate('marketlist_id', 'marketlist_number status required_date');

    if (!receipt) return null;

    const items = await GoodsReceiptItem.find({ receipt_id: id })
      .populate({
        path: 'marketlist_item_id',
        populate: { path: 'product_id', select: 'name sku unit_id' }
      });

    return {
      ...receipt.toObject(),
      items
    };
  }

  async syncRejectedReceiptWaste(receipt, receiptItems, user) {
    const itemsWithRejections = receiptItems.filter((item) => Number(item.rejected_qty) > 0);
    const receiptItemIds = receiptItems.map((item) => item._id);
    if (receiptItemIds.length === 0) return;

    const existingWaste = await Waste.find({
      goods_receipt_item_id: { $in: receiptItemIds },
      integration_status: 'included_in_receipt'
    }).lean();
    const existingWasteByReceiptItem = new Map(
      existingWaste.map((waste) => [waste.goods_receipt_item_id.toString(), waste])
    );

    if (itemsWithRejections.length === 0) {
      if (existingWaste.length) {
        await Waste.deleteMany({ _id: { $in: existingWaste.map((waste) => waste._id) } });
      }
      return;
    }

    const marketlistItemIds = [...new Set(itemsWithRejections.map((item) => item.marketlist_item_id.toString()))];
    const [marketlistItems, verifiedPurchases] = await Promise.all([
      MarketlistItem.find({ _id: { $in: marketlistItemIds } })
        .populate({
          path: 'product_id',
          select: 'name last_purchase_price unit_id',
          populate: { path: 'unit_id', select: 'name abbreviation' }
        })
        .lean(),
      Purchase.find({ marketlist_id: receipt.marketlist_id, status: PURCHASE_STATUS.VERIFIED })
        .select('_id')
    ]);
    const purchaseItems = verifiedPurchases.length
      ? await PurchaseItem.find({
          purchase_id: { $in: verifiedPurchases.map((purchase) => purchase._id) },
          marketlist_item_id: { $in: marketlistItemIds }
        })
        .populate('purchase_id', 'supplier_id')
        .sort({ createdAt: -1 })
        .lean()
      : [];
    const productIds = marketlistItems
      .map((item) => item.product_id?._id)
      .filter(Boolean);
    const latestPrices = productIds.length
      ? await ProductPrice.find({ product_id: { $in: productIds }, source: 'purchase' })
        .sort({ recorded_at: -1 })
        .select('product_id price')
        .lean()
      : [];
    const latestPriceByProduct = new Map();
    latestPrices.forEach((price) => {
      const productId = price.product_id.toString();
      if (!latestPriceByProduct.has(productId)) {
        latestPriceByProduct.set(productId, price.price);
      }
    });
    const marketlistItemById = new Map(
      marketlistItems.map((item) => [item._id.toString(), item])
    );

    for (const receiptItem of receiptItems) {
      const receiptItemId = receiptItem._id.toString();
      const rejectedQty = Number(receiptItem.rejected_qty) || 0;
      if (rejectedQty <= 0) {
        const existing = existingWasteByReceiptItem.get(receiptItemId);
        if (existing) await Waste.deleteOne({ _id: existing._id });
        continue;
      }

      const marketlistItem = marketlistItemById.get(receiptItem.marketlist_item_id.toString());
      if (!marketlistItem?.product_id) {
        throw new Error(`Product for rejected receipt item ${receiptItemId} was not found`);
      }
      const product = marketlistItem.product_id;
      const preferredSupplierId = (
        receipt.supplier_id || marketlistItem.supplier_id
      )?.toString();
      const linkedPurchaseItems = purchaseItems.filter(
        (item) => item.marketlist_item_id.toString() === marketlistItem._id.toString()
      );
      const purchaseItem = linkedPurchaseItems.find(
        (item) => !preferredSupplierId ||
          item.purchase_id?.supplier_id?.toString() === preferredSupplierId
      ) || linkedPurchaseItems[0];
      const unitPrice = Number(
        purchaseItem?.actual_unit_price ||
        latestPriceByProduct.get(product._id.toString()) ||
        product.last_purchase_price ||
        marketlistItem.unit_price ||
        0
      );
      const unitName = purchaseItem?.unit_name ||
        product.unit_id?.abbreviation ||
        product.unit_id?.name ||
        marketlistItem.product_snapshot?.unit_name ||
        '';
      const notes = [receipt.general_condition, receiptItem.item_note]
        .filter((note) => typeof note === 'string' && note.trim())
        .join(' · ')
        .slice(0, 1000);

      await Waste.findOneAndUpdate(
        {
          goods_receipt_item_id: receiptItem._id,
          integration_status: 'included_in_receipt'
        },
        {
          $set: {
            product_id: product._id,
            marketlist_id: receipt.marketlist_id,
            marketlist_item_id: marketlistItem._id,
            goods_receipt_id: receipt._id,
            product_name: product.name || marketlistItem.product_snapshot?.name || 'Barang',
            unit_name: unitName,
            quantity: rejectedQty,
            unit_purchase_price: unitPrice,
            total_cost: rejectedQty * unitPrice,
            stage: 'received',
            reason: 'Barang tidak layak saat penerimaan',
            notes,
            wasted_at: receipt.received_at,
            integration_status: 'included_in_receipt'
          },
          $setOnInsert: { recorded_by: user._id }
        },
        { upsert: true, new: true, setDefaultsOnInsert: true }
      );
    }
  }

  async createReceipt(marketlistId, data, user) {
    // 1. Check idempotency for offline synchronization
    if (data.client_request_id) {
      const existing = await GoodsReceipt.findOne({ client_request_id: data.client_request_id });
      if (existing) {
        const existingItems = await GoodsReceiptItem.find({ receipt_id: existing._id });
        await this.syncRejectedReceiptWaste(existing, existingItems, user);
        await integrationService.enqueueGoodsReceiptSync(existing._id);
        return this.getReceiptById(existing._id);
      }
    }

    // 2. Validate Marketlist status
    const marketlist = await Marketlist.findById(marketlistId);
    if (!marketlist) {
      throw new Error('Marketlist not found');
    }

    const validStatuses = [
      MARKETLIST_STATUS.APPROVED,
      MARKETLIST_STATUS.PARTIAL_REJECTION,
      MARKETLIST_STATUS.IN_PROGRESS,
      MARKETLIST_STATUS.PARTIALLY_RECEIVED
    ];

    if (!validStatuses.includes(marketlist.status)) {
      throw new Error(`Cannot receive goods for marketlist with status '${marketlist.status}'. Marketlist must be approved.`);
    }

    // 3. Fetch Marketlist items to validate
    const mlItems = await MarketlistItem.find({ marketlist_id: marketlistId });
    const mlItemMap = new Map(mlItems.map((i) => [i._id.toString(), i]));
    const expectedQuantityMap = await this.getExpectedQuantityMap(marketlist, mlItems);

    // Generate receipt number
    const count = await GoodsReceipt.countDocuments();
    const receipt_number = generateGoodsReceiptNumber(count + 1);

    const receipt = new GoodsReceipt({
      receipt_number,
      client_request_id: data.client_request_id,
      marketlist_id: marketlistId,
      received_by: user._id,
      supplier_id: data.supplier_id || null,
      general_condition: data.general_condition,
      received_at: data.received_at ? new Date(data.received_at) : undefined,
      attachments: (data.attachments && data.attachments.length > 0)
        ? data.attachments
        : (data.photos ? data.photos.map(p => (typeof p === 'string' ? { url: p, type: 'photo' } : p)) : []),
      status: GOODS_RECEIPT_STATUS.SUBMITTED
    });

    // 4. Validate and prepare items before persisting the receipt.
    const preparedItems = [];
    for (const itemInput of data.items) {
      const mlItem = mlItemMap.get(itemInput.marketlist_item_id.toString());
      if (!mlItem) {
        throw new Error(`Item ${itemInput.marketlist_item_id} does not belong to this Marketlist.`);
      }

      const received = Number(itemInput.received_qty);
      const accepted = itemInput.accepted_qty !== undefined ? Number(itemInput.accepted_qty) : received;
      const rejected = itemInput.rejected_qty !== undefined
        ? Number(itemInput.rejected_qty)
        : Math.max(0, received - accepted);
      if (![received, accepted, rejected].every(Number.isFinite) ||
          [received, accepted, rejected].some((quantity) => quantity < 0)) {
        throw new Error('Receipt quantities must be finite, non-negative numbers');
      }
      if (accepted + rejected > received + 1e-9) {
        throw new Error('Accepted and rejected quantities cannot exceed received quantity');
      }
      const expectedQty = expectedQuantityMap.get(mlItem._id.toString()) || 0;

      // Determine item receiving status
      const status = getItemReceivingStatus(
        accepted,
        rejected,
        expectedQty,
        itemInput.is_checked
      );

      preparedItems.push({
        receipt_id: receipt._id,
        marketlist_item_id: mlItem._id,
        ordered_qty: expectedQty,
        received_qty: received,
        accepted_qty: accepted,
        rejected_qty: rejected,
        is_checked: itemInput.is_checked ?? true,
        condition: itemInput.condition || 'good',
        status,
        item_note: itemInput.item_note || '',
        evidence: itemInput.evidence || []
      });
    }

    await receipt.save();
    const createdReceiptItems = await GoodsReceiptItem.insertMany(preparedItems);
    await this.syncRejectedReceiptWaste(receipt, createdReceiptItems, user);

    // 5. Update overall Marketlist status based on cumulative receiving
    await this.recalculateMarketlistProgress(marketlistId);

    // 6. Log activity
    await auditService.log({
      entity_type: 'goods_receipt',
      entity_id: receipt._id,
      action: 'goods_received',
      performed_by: user._id,
      description: `Surat Jalan Digital / Goods Receipt ${receipt_number} created for Marketlist ${marketlist.marketlist_number}`
    });

    await integrationService.enqueueGoodsReceiptSync(receipt._id);
    return this.getReceiptById(receipt._id);
  }

  async updateReceipt(receiptId, data, user, expectedMarketlistId) {
    const receipt = await GoodsReceipt.findById(receiptId);
    if (!receipt) {
      throw new Error('Goods receipt not found');
    }

    if (receipt.status === GOODS_RECEIPT_STATUS.CANCELLED) {
      throw new Error('Cancelled goods receipts cannot be edited');
    }
    if (['verified', 'pending_approval', 'approved', 'posted', 'reversed'].includes(receipt.amphitheater_status)) {
      throw new Error('Goods receipts verified or pending approval in Amphitheater cannot be edited');
    }

    const marketlist = await Marketlist.findById(receipt.marketlist_id);
    if (!marketlist) {
      throw new Error('Marketlist not found');
    }
    if (expectedMarketlistId && marketlist._id.toString() !== expectedMarketlistId) {
      throw new Error('Goods receipt does not belong to this marketlist');
    }
    if (marketlist.status === MARKETLIST_STATUS.CANCELLED) {
      throw new Error(`Cannot edit receipts for marketlist with status '${marketlist.status}'`);
    }

    if (!Array.isArray(data.items) || data.items.length === 0) {
      throw new Error('At least one receipt item is required');
    }

    const existingItems = await GoodsReceiptItem.find({ receipt_id: receipt._id });
    const existingItemMap = new Map(
      existingItems.map((item) => [item.marketlist_item_id.toString(), item])
    );
    const [currentMarketlist, marketlistItems] = await Promise.all([
      Marketlist.findById(receipt.marketlist_id),
      MarketlistItem.find({ marketlist_id: receipt.marketlist_id }).select('_id requested_qty')
    ]);
    if (!currentMarketlist) throw new Error('Related marketlist not found');
    const expectedQuantityMap = await this.getExpectedQuantityMap(currentMarketlist, marketlistItems);
    const seenIds = new Set();
    const updates = [];

    for (const itemInput of data.items) {
      const itemId = itemInput.marketlist_item_id;
      const existingItem = existingItemMap.get(itemId?.toString());
      if (!existingItem || seenIds.has(existingItem._id.toString())) {
        throw new Error('Receipt item not found or duplicated');
      }
      seenIds.add(existingItem._id.toString());

      const received = Number(itemInput.received_qty);
      const accepted = Number(itemInput.accepted_qty);
      const rejected = Number(itemInput.rejected_qty);
      if (![received, accepted, rejected].every(Number.isFinite) || [received, accepted, rejected].some((qty) => qty < 0)) {
        throw new Error('Receipt quantities must be finite, non-negative numbers');
      }
      if (accepted + rejected > received + 1e-9) {
        throw new Error('Accepted and rejected quantities cannot exceed received quantity');
      }
      if ((Number(existingItem.receiving_waste_qty) || 0) > accepted + 1e-9) {
        throw new Error('Accepted quantity cannot be lower than waste already recorded for this receipt item');
      }

      const quantitiesChanged =
        received !== existingItem.received_qty ||
        accepted !== existingItem.accepted_qty ||
        rejected !== existingItem.rejected_qty;
      const isChecked = quantitiesChanged
        ? true
        : itemInput.is_checked ?? existingItem.is_checked;
      const marketlistItem = await MarketlistItem.findById(existingItem.marketlist_item_id)
        .select('requested_qty');
      if (!marketlistItem) {
        throw new Error('Related marketlist item not found');
      }

      const status = getItemReceivingStatus(
        accepted,
        rejected,
        expectedQuantityMap.get(existingItem.marketlist_item_id.toString()) || 0,
        isChecked
      );
      updates.push({
        updateOne: {
          filter: { _id: existingItem._id, receipt_id: receipt._id },
          update: {
            $set: {
              received_qty: received,
              accepted_qty: accepted,
              rejected_qty: rejected,
              is_checked: isChecked,
              condition: itemInput.condition || existingItem.condition,
              status,
              item_note: itemInput.item_note ?? existingItem.item_note
            }
          }
        }
      });
    }

    const before = existingItems
      .filter((item) => seenIds.has(item._id.toString()))
      .map((item) => ({
        marketlist_item_id: item.marketlist_item_id,
        received_qty: item.received_qty,
        accepted_qty: item.accepted_qty,
        rejected_qty: item.rejected_qty
      }));

    await GoodsReceiptItem.bulkWrite(updates);
    if (data.general_condition !== undefined) {
      receipt.general_condition = data.general_condition;
    }
    if (data.received_at !== undefined) {
      receipt.received_at = new Date(data.received_at);
    }
    if (data.general_condition !== undefined || data.received_at !== undefined) {
      await receipt.save();
    }

    const updatedItems = existingItems.filter((item) => seenIds.has(item._id.toString()));
    const updatedItemIds = updatedItems.map((item) => item._id);
    const persistedItems = await GoodsReceiptItem.find({ _id: { $in: updatedItemIds } });
    const receiptItems = await GoodsReceiptItem.find({ receipt_id: receipt._id });
    await this.syncRejectedReceiptWaste(receipt, receiptItems, user);
    await auditService.log({
      entity_type: 'goods_receipt',
      entity_id: receipt._id,
      action: 'goods_receipt_corrected',
      performed_by: user._id,
      old_value: before,
      new_value: persistedItems.map((item) => ({
        marketlist_item_id: item.marketlist_item_id,
        received_qty: item.received_qty,
        accepted_qty: item.accepted_qty,
        rejected_qty: item.rejected_qty
      })),
      description: `Goods Receipt ${receipt.receipt_number} quantities corrected`
    });

    await this.recalculateMarketlistProgress(receipt.marketlist_id);
    receipt.amphitheater_status = 'sync_pending';
    await receipt.save();
    await integrationService.enqueueGoodsReceiptSync(receipt._id, { force: true });
    return this.getReceiptById(receipt._id);
  }

  async recalculateMarketlistProgress(marketlistId) {
    const marketlist = await Marketlist.findById(marketlistId);
    if (!marketlist) return;

    // Fetch all marketlist items
    const mlItems = await MarketlistItem.find({ marketlist_id: marketlistId });

    // Receiving targets the recorded purchase quantity, with requested quantity
    // retained as the target for marketlists that predate purchase tracking.
    const expectedQuantityMap = await this.getExpectedQuantityMap(marketlist, mlItems);

    // Fetch all receipt items for this marketlist
    const allReceipts = await GoodsReceipt.find({
      marketlist_id: marketlistId,
      status: { $ne: GOODS_RECEIPT_STATUS.CANCELLED }
    });
    const receiptIds = allReceipts.map((r) => r._id);

    const allReceiptItems = await GoodsReceiptItem.find({ receipt_id: { $in: receiptIds } });

    // Sum accepted quantity per marketlist_item_id
    const acceptedMap = new Map();
    allReceiptItems.forEach((ri) => {
      const key = ri.marketlist_item_id.toString();
      const current = acceptedMap.get(key) || 0;
      acceptedMap.set(
        key,
        current + Math.max(0, (ri.accepted_qty || 0) - (ri.receiving_waste_qty || 0))
      );
    });

    let allCompleted = true;
    let anyReceived = false;
    let expectedItemsCount = 0;
    const hasUnfulfilledItems = marketlist.purchase_tracking_started && mlItems.some((item) => {
      if (item.item_status === 'rejected') return false;
      const purchasedQty = expectedQuantityMap.get(item._id.toString()) || 0;
      return purchasedQty + 1e-9 < item.requested_qty;
    });

    for (const item of mlItems) {
      const expectedQty = expectedQuantityMap.get(item._id.toString()) || 0;
      if (expectedQty <= 0) continue;
      expectedItemsCount += 1;
      const cumulativeAccepted = acceptedMap.get(item._id.toString()) || 0;
      if (cumulativeAccepted > 0) {
        anyReceived = true;
      }
      if (cumulativeAccepted + 1e-9 < expectedQty) {
        allCompleted = false;
      }
    }

    if (hasUnfulfilledItems) {
      marketlist.status = MARKETLIST_STATUS.PARTIAL_REJECTION;
    } else if (allCompleted && expectedItemsCount > 0) {
      marketlist.status = MARKETLIST_STATUS.RECEIVED;
    } else if (anyReceived) {
      marketlist.status = MARKETLIST_STATUS.PARTIALLY_RECEIVED;
    } else {
      marketlist.status = MARKETLIST_STATUS.IN_PROGRESS;
    }

    await marketlist.save();
  }
}

module.exports = new ReceivingService();
