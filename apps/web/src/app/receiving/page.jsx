'use client';

import { useState, useEffect } from 'react';
import Navbar from '../../components/Navbar';
import { api } from '../../lib/api';
import { formatDate, formatDateTime } from '../../lib/date-format';
import { Truck, CheckCircle2, AlertTriangle, FileText, Smartphone, Pencil, Save, X, RefreshCw } from 'lucide-react';

const RECEIVABLE_MARKETLIST_STATUSES = [
  'approved',
  'partial_rejection',
  'in_progress',
  'partially_received'
];

const toDateTimeInputValue = (date) => {
  const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return localDate.toISOString().slice(0, 16);
};

const isWithinReceivingWindow = (marketlist, now = new Date()) => {
  const createdAt = new Date(marketlist.createdAt || marketlist.created_at);
  const firstVisibleDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 3);
  return createdAt >= firstVisibleDate && createdAt <= now;
};

function ReceiptPhotoPreview({ attachment, onRemove, removing = false }) {
  const [previewUrl, setPreviewUrl] = useState('');
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl;
    api.getReceiptPhoto(attachment.url)
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (active) setPreviewUrl(objectUrl);
        else URL.revokeObjectURL(objectUrl);
      })
      .catch(() => {
        if (active) setLoadError(true);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attachment.url]);

  return (
    <div className="relative h-24 w-24 overflow-hidden rounded-lg border border-slate-200 bg-white">
      {previewUrl ? (
        <a href={previewUrl} target="_blank" rel="noreferrer">
          <img src={previewUrl} alt="Bukti foto penerimaan" className="h-full w-full object-cover" />
        </a>
      ) : (
        <div className="flex h-full items-center justify-center p-2 text-center text-[10px] text-slate-500">
          {loadError ? 'Foto gagal dimuat' : 'Memuat foto...'}
        </div>
      )}
      {onRemove && (
        <button
          type="button"
          onClick={onRemove}
          disabled={removing}
          aria-label="Hapus foto"
          className="absolute right-1 top-1 rounded-full bg-white/90 p-1 text-rose-600 shadow disabled:opacity-50"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  );
}

export default function ReceivingMonitorPage() {
  const [activeMarketlists, setActiveMarketlists] = useState([]);
  const [selectedMl, setSelectedMl] = useState(null);
  const [receipts, setReceipts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [editingReceiptId, setEditingReceiptId] = useState(null);
  const [receiptEditItems, setReceiptEditItems] = useState([]);
  const [savingReceipt, setSavingReceipt] = useState(false);
  const [receiptEditError, setReceiptEditError] = useState('');
  const [syncError, setSyncError] = useState('');
  const [receiptFormItems, setReceiptFormItems] = useState([]);
  const [receiptFormNote, setReceiptFormNote] = useState('');
  const [receiptFormAttachments, setReceiptFormAttachments] = useState([]);
  const [uploadingPhotos, setUploadingPhotos] = useState(false);
  const [removingPhotoUrl, setRemovingPhotoUrl] = useState('');
  const [receiptFormReceivedAt, setReceiptFormReceivedAt] = useState(() => toDateTimeInputValue(new Date()));
  const [creatingReceipt, setCreatingReceipt] = useState(false);
  const [receiptFormError, setReceiptFormError] = useState('');
  const [receiptRequest, setReceiptRequest] = useState(null);

  const handleSelectMarketlist = async (ml) => {
    try {
      const [detailRes, receiptRes] = await Promise.all([
        api.getMarketlistById(ml._id),
        api.getReceiptsByMarketlist(ml._id).catch(() => ({ data: [] }))
      ]);
      setSelectedMl(detailRes.data);
      setReceipts(receiptRes?.data || []);
      setEditingReceiptId(null);
      setReceiptEditItems([]);
      setReceiptEditError('');
      setReceiptFormItems((detailRes.data.items || []).map((item) => ({
        marketlist_item_id: item._id,
        received_qty: '',
        accepted_qty: ''
      })));
      setReceiptFormNote('');
      setReceiptFormAttachments([]);
      setReceiptFormReceivedAt(toDateTimeInputValue(new Date()));
      setReceiptFormError('');
    } catch (err) {
      alert('Gagal memuat detail penerimaan');
    }
  };

  useEffect(() => {
    async function loadReceivingMl() {
      setLoading(true);
      try {
        const res = await api.getMarketlists('?limit=500');
        if (res?.data?.items) {
          const now = new Date();
          const filtered = res.data.items.filter((marketlist) => {
            return isWithinReceivingWindow(marketlist, now) &&
              ['approved', 'partial_rejection', 'in_progress', 'partially_received', 'received', 'completed'].includes(marketlist.status);
          });
          setActiveMarketlists(filtered);
          const marketlistId = new URLSearchParams(window.location.search).get('marketlistId');
          if (marketlistId) {
            const requestedMarketlist = filtered.find((marketlist) => marketlist._id === marketlistId)
              || { _id: marketlistId };
            await handleSelectMarketlist(requestedMarketlist);
          }
        }
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    }
    loadReceivingMl();
  }, []);

  const handleUploadReceiptPhotos = async (event) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!selectedMl || files.length === 0) return;
    if (receiptFormAttachments.length + files.length > 5) {
      setReceiptFormError('Maksimal 5 foto untuk satu bukti penerimaan.');
      return;
    }

    setUploadingPhotos(true);
    setReceiptFormError('');
    try {
      for (const file of files) {
        if (file.size > 8 * 1024 * 1024) {
          throw new Error(`${file.name}: ukuran foto maksimal 8 MB.`);
        }
        const response = await api.uploadReceiptPhoto(selectedMl._id, file);
        setReceiptFormAttachments((attachments) => [...attachments, response.data]);
      }
    } catch (error) {
      setReceiptFormError(error.message || 'Gagal mengunggah foto.');
    } finally {
      setUploadingPhotos(false);
    }
  };

  const handleRemoveReceiptPhoto = async (attachment) => {
    setRemovingPhotoUrl(attachment.url);
    setReceiptFormError('');
    try {
      await api.deleteReceiptPhoto(selectedMl._id, attachment.url);
      setReceiptFormAttachments((attachments) =>
        attachments.filter((photo) => photo.url !== attachment.url)
      );
    } catch (error) {
      setReceiptFormError(error.message || 'Gagal menghapus foto.');
    } finally {
      setRemovingPhotoUrl('');
    }
  };

  const handleCreateReceipt = async () => {
    if (!selectedMl || !receiptFormReceivedAt) {
      setReceiptFormError('Pilih waktu penerimaan barang terlebih dahulu.');
      return;
    }

    const items = receiptFormItems
      .map((item) => ({
        ...item,
        received_qty: Number(item.received_qty),
        accepted_qty: Number(item.accepted_qty)
      }))
      .filter((item) => item.received_qty > 0);

    if (items.length === 0) {
      setReceiptFormError('Masukkan jumlah barang yang diterima minimal untuk satu item.');
      return;
    }
    if (items.some((item) =>
      !Number.isFinite(item.received_qty) ||
      !Number.isFinite(item.accepted_qty) ||
      item.accepted_qty < 0 ||
      item.accepted_qty > item.received_qty
    )) {
      setReceiptFormError('Jumlah layak harus antara 0 dan jumlah yang diterima.');
      return;
    }

    setCreatingReceipt(true);
    setReceiptFormError('');
    try {
      const requestId = receiptRequest?.marketlistId === selectedMl._id
        ? receiptRequest.id
        : window.crypto.randomUUID();
      setReceiptRequest({ marketlistId: selectedMl._id, id: requestId });
      await api.createReceipt(selectedMl._id, {
        client_request_id: requestId,
        received_at: new Date(receiptFormReceivedAt).toISOString(),
        general_condition: receiptFormNote.trim(),
        attachments: receiptFormAttachments,
        items: items.map((item) => {
          const marketlistItem = selectedMl.items.find((entry) => entry._id === item.marketlist_item_id);
          const targetQty = Number(marketlistItem?.expected_receipt_qty ?? marketlistItem?.requested_qty ?? 0);
          const rejectedQty = item.received_qty - item.accepted_qty;
          return {
            marketlist_item_id: item.marketlist_item_id,
            received_qty: item.received_qty,
            accepted_qty: item.accepted_qty,
            rejected_qty: rejectedQty,
            is_checked: true,
            condition: rejectedQty > 0
              ? 'damaged'
              : item.accepted_qty < targetQty
              ? 'shortage'
              : item.accepted_qty > targetQty
              ? 'overage'
              : 'good'
          };
        })
      });
      const [receiptRes, marketlistRes] = await Promise.all([
        api.getReceiptsByMarketlist(selectedMl._id),
        api.getMarketlistById(selectedMl._id)
      ]);
      setReceipts(receiptRes?.data || []);
      setSelectedMl(marketlistRes.data);
      setActiveMarketlists((marketlists) => marketlists.map((marketlist) =>
        marketlist._id === marketlistRes.data._id
          ? { ...marketlist, ...marketlistRes.data }
          : marketlist
      ));
      setReceiptFormItems((marketlistRes.data.items || []).map((item) => ({
        marketlist_item_id: item._id,
        received_qty: '',
        accepted_qty: ''
      })));
      setReceiptFormNote('');
      setReceiptFormAttachments([]);
      setReceiptFormReceivedAt(toDateTimeInputValue(new Date()));
      setReceiptRequest(null);
    } catch (error) {
      setReceiptFormError(error.message || 'Gagal menyimpan penerimaan barang.');
    } finally {
      setCreatingReceipt(false);
    }
  };

  const handleStartReceiptEdit = (receipt) => {
    setEditingReceiptId(receipt._id);
    setReceiptEditError('');
    setReceiptEditItems((receipt.items || []).map((item) => ({
      marketlist_item_id: item.marketlist_item_id?._id || item.marketlist_item_id,
      received_qty: item.received_qty,
      accepted_qty: item.accepted_qty,
      rejected_qty: item.rejected_qty,
      is_checked: item.is_checked,
      condition: item.condition,
      item_note: item.item_note || ''
    })));
  };

  const handleSaveReceiptEdit = async () => {
    if (!selectedMl || !editingReceiptId) return;
    setSavingReceipt(true);
    setReceiptEditError('');
    try {
      await api.updateReceipt(editingReceiptId, { items: receiptEditItems });
      const [receiptRes, marketlistRes] = await Promise.all([
        api.getReceiptsByMarketlist(selectedMl._id),
        api.getMarketlistById(selectedMl._id)
      ]);
      setReceipts(receiptRes?.data || []);
      setSelectedMl(marketlistRes.data);
      setEditingReceiptId(null);
      setReceiptEditItems([]);
    } catch (error) {
      setReceiptEditError(error.message || 'Gagal memperbarui penerimaan.');
    } finally {
      setSavingReceipt(false);
    }
  };

  const handleCancelReceiptEdit = () => {
    setEditingReceiptId(null);
    setReceiptEditItems([]);
    setReceiptEditError('');
  };

  const handleSyncReceipt = async (receiptId) => {
    setSyncError('');
    try {
      await api.syncReceipt(receiptId);
      if (selectedMl) {
        const receiptRes = await api.getReceiptsByMarketlist(selectedMl._id);
        setReceipts(receiptRes?.data || []);
      }
    } catch (error) {
      setSyncError(error.message || 'Gagal mengirim penerimaan ke Amphitheater.');
    }
  };

  return (
    <div className="flex-1 flex flex-col">
      <Navbar title="Monitoring Surat Jalan Digital & Penerimaan Barang" />

      <main className="p-8 space-y-6 max-w-7xl">
        {/* Banner rule 1 */}
        <div className="bg-slate-900 text-slate-200 p-5 rounded-2xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Smartphone className="w-5 h-5 text-emerald-400" />
              <h3 className="font-bold text-white text-sm">Penerimaan Barang Mobile & Web</h3>
            </div>
            <p className="text-xs text-slate-400">
              Catat penerimaan bertahap melalui mobile atau langsung dari halaman web untuk Marketlist terbaru.
            </p>
          </div>
          <span className="text-xs font-bold text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-3 py-1 rounded-full">
            Realtime Sync Active
          </span>
        </div>

        {/* Master-Detail Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Column: Active Marketlists list */}
          <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
            <h3 className="font-bold text-xs text-slate-800 uppercase tracking-wider">
              Marketlist Siap Diterima (4 Hari Terakhir):
            </h3>

            <div className="space-y-2">
              {activeMarketlists.length === 0 ? (
                <p className="text-xs text-slate-400 py-6 text-center">
                  {loading ? 'Memuat data...' : 'Belum ada Marketlist yang disetujui untuk penerimaan.'}
                </p>
              ) : (
                activeMarketlists.map((ml) => (
                  <button
                    key={ml._id}
                    onClick={() => handleSelectMarketlist(ml)}
                    disabled={savingReceipt || creatingReceipt || uploadingPhotos}
                    className={`w-full p-3 text-left rounded-xl border text-xs transition-all ${
                      selectedMl?._id === ml._id
                        ? 'bg-emerald-50 border-emerald-500 shadow-sm'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between font-bold text-slate-800 mb-1">
                      <span>{ml.marketlist_number}</span>
                      <span className="text-[10px] uppercase px-2 py-0.5 rounded-full bg-white border font-bold text-emerald-700">
                        {ml.status}
                      </span>
                    </div>
                    <p className="text-slate-500 text-[11px]">
                      Kebutuhan: {formatDate(ml.required_date || ml.date)}
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      Dibuat: {formatDateTime(ml.createdAt || ml.created_at)}
                    </p>
                    <p className="text-slate-500 text-[11px]">
                      Oleh: {ml.created_by?.name || '-'}
                    </p>
                    <p className="text-slate-600 font-semibold mt-1">
                      {ml.totals?.total_items} jenis barang &bull; Rp {(ml.totals?.estimated_amount || 0).toLocaleString('id-ID')}
                    </p>
                  </button>
                ))
              )}
            </div>
          </div>

          {/* Right Column: Receiving History & Checklist Details */}
          <div className="lg:col-span-2 space-y-4">
            {!selectedMl ? (
              <div className="bg-white rounded-2xl border border-dashed border-slate-300 p-12 text-center text-slate-400 text-xs">
                Pilih salah satu Marketlist di sebelah kiri untuk melihat histori surat jalan dan verifikasi kuantitas.
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-6 space-y-5 text-xs">
                <div className="flex items-center justify-between border-b border-slate-100 pb-4">
                  <div>
                    <h3 className="text-base font-bold text-slate-800">
                      Surat Jalan Digital: {selectedMl.marketlist_number}
                    </h3>
                    <p className="text-slate-500">Status Dokumen: {selectedMl.status?.toUpperCase()}</p>
                    <p className="text-slate-500">
                      Dibuat: {formatDateTime(selectedMl.createdAt || selectedMl.created_at)}
                      {' '}• Oleh: {selectedMl.created_by?.name || '-'}
                    </p>
                  </div>
                  <span className="px-3 py-1 bg-emerald-100 text-emerald-800 font-bold rounded-full text-xs">
                    {receipts.length} Kali Pengiriman Tercatat
                  </span>
                </div>

                {/* Checklist table */}
                <div>
                  <h4 className="font-bold text-slate-800 mb-2">Item Kebutuhan vs Penerimaan Kumulatif:</h4>
                  <table className="w-full text-left border border-slate-200 rounded-lg overflow-hidden">
                    <thead className="bg-slate-100 text-slate-600 font-semibold uppercase text-[10px]">
                      <tr>
                        <th className="p-2.5">Nama Barang</th>
                        <th className="p-2.5">Dibeli / Target Terima</th>
                        <th className="p-2.5">Supplier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedMl.items?.map((item) => (
                        <tr key={item._id}>
                          <td className="p-2.5 font-bold text-slate-800">
                            {item.product_snapshot?.name || item.product_id?.name}
                          </td>
                          <td className="p-2.5 font-semibold text-slate-700">
                            {item.expected_receipt_qty ?? item.requested_qty} {item.product_snapshot?.unit_name}
                            {selectedMl.purchase_tracking_started && (
                              <span className="block text-[10px] text-slate-400">
                                Rencana awal: {item.requested_qty}
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 text-slate-600">{item.supplier_id?.name || '-'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {isWithinReceivingWindow(selectedMl) &&
                  RECEIVABLE_MARKETLIST_STATUSES.includes(selectedMl.status) && (
                  <div className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4">
                    <div>
                      <h4 className="font-bold text-slate-800">Form Penerimaan Barang</h4>
                      <p className="mt-1 text-[11px] text-slate-500">
                        Catat barang yang datang pada Marketlist ini. Isi jumlah diterima dan jumlah layak; sisanya otomatis masuk ke Riwayat Waste.
                      </p>
                    </div>

                    <label className="block max-w-sm space-y-1 text-slate-600">
                      <span className="font-semibold">Tanggal dan jam penerimaan</span>
                      <input
                        type="datetime-local"
                        value={receiptFormReceivedAt}
                        onChange={(event) => setReceiptFormReceivedAt(event.target.value)}
                        disabled={creatingReceipt}
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800"
                      />
                    </label>

                    <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
                      <table className="w-full min-w-[620px] text-left">
                        <thead className="bg-slate-100 text-[10px] font-semibold uppercase text-slate-600">
                          <tr>
                            <th className="p-2.5">Nama Barang</th>
                            <th className="p-2.5">Supplier</th>
                            <th className="p-2.5">Target</th>
                            <th className="p-2.5">Diterima</th>
                            <th className="p-2.5">Layak</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {receiptFormItems.map((formItem, index) => {
                            const item = selectedMl.items?.find((entry) => entry._id === formItem.marketlist_item_id);
                            if (!item) return null;
                            const targetQty = item.expected_receipt_qty ?? item.requested_qty;
                            return (
                              <tr key={formItem.marketlist_item_id}>
                                <td className="p-2.5 font-semibold text-slate-800">
                                  {item.product_snapshot?.name || item.product_id?.name}
                                </td>
                                <td className="p-2.5 text-slate-600">{item.supplier_id?.name || '-'}</td>
                                <td className="p-2.5 text-slate-600">
                                  {targetQty} {item.product_snapshot?.unit_name}
                                </td>
                                {['received_qty', 'accepted_qty'].map((field) => (
                                  <td key={field} className="p-2.5">
                                    <input
                                      type="number"
                                      min="0"
                                      step="any"
                                      value={formItem[field]}
                                      onChange={(event) => {
                                        const value = event.target.value;
                                        setReceiptFormItems((currentItems) => currentItems.map((entry, entryIndex) =>
                                          entryIndex === index ? { ...entry, [field]: value } : entry
                                        ));
                                      }}
                                      disabled={creatingReceipt}
                                      aria-label={`${field === 'received_qty' ? 'Diterima' : 'Layak'} ${item.product_snapshot?.name || item.product_id?.name}`}
                                      className="w-24 rounded border border-slate-300 px-2 py-1 text-slate-800"
                                    />
                                  </td>
                                ))}
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    <label className="block space-y-1 text-slate-600">
                      <span className="font-semibold">Keterangan penerimaan</span>
                      <textarea
                        value={receiptFormNote}
                        onChange={(event) => setReceiptFormNote(event.target.value)}
                        disabled={creatingReceipt}
                        rows={3}
                        placeholder="Contoh: kondisi barang, selisih jumlah, atau catatan pengiriman"
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800"
                      />
                    </label>
                    <div className="space-y-2">
                      <label className="block space-y-1 text-slate-600">
                        <span className="font-semibold">Foto bukti penerimaan (maksimal 5 foto, 8 MB per foto)</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          multiple
                          onChange={handleUploadReceiptPhotos}
                          disabled={creatingReceipt || uploadingPhotos || receiptFormAttachments.length >= 5}
                          className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-800 file:mr-3 file:rounded-md file:border-0 file:bg-sky-50 file:px-3 file:py-1 file:font-semibold file:text-sky-700"
                        />
                      </label>
                      {uploadingPhotos && (
                        <p className="text-[11px] font-semibold text-sky-700">Mengunggah foto ke server...</p>
                      )}
                      {receiptFormAttachments.length > 0 && (
                        <div className="flex flex-wrap gap-2">
                          {receiptFormAttachments.map((attachment) => (
                            <ReceiptPhotoPreview
                              key={attachment.url}
                              attachment={attachment}
                              onRemove={() => handleRemoveReceiptPhoto(attachment)}
                              removing={
                                creatingReceipt ||
                                uploadingPhotos ||
                                removingPhotoUrl === attachment.url
                              }
                            />
                          ))}
                        </div>
                      )}
                    </div>
                    {receiptFormError && (
                      <p role="alert" className="rounded-lg bg-rose-100 p-3 text-[11px] font-semibold text-rose-700">
                        {receiptFormError}
                      </p>
                    )}
                    <button
                      type="button"
                      onClick={handleCreateReceipt}
                      disabled={creatingReceipt || uploadingPhotos || editingReceiptId !== null}
                      className="rounded-lg bg-emerald-600 px-4 py-2 font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {creatingReceipt ? 'Menyimpan penerimaan...' : 'Simpan Penerimaan'}
                    </button>
                  </div>
                )}

                {/* Surat Jalan Receipts Log */}
                <div className="space-y-3">
                  <h4 className="font-bold text-slate-800">Bukti Surat Jalan & Checklist Datang:</h4>
                  {syncError && (
                    <p role="alert" className="rounded-lg bg-rose-50 p-3 text-[11px] font-semibold text-rose-700">
                      {syncError}
                    </p>
                  )}
                  {selectedMl.has_invoice && (
                    <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-[11px] text-amber-800">
                      Marketlist ini sudah memiliki invoice. Koreksi penerimaan tidak mengubah invoice secara otomatis;
                      periksa status invoice dan generate ulang jika invoice belum diverifikasi.
                    </p>
                  )}
                  {receipts.length === 0 ? (
                    <p className="p-4 bg-slate-50 rounded-xl text-slate-400 text-center">
                      Belum ada penerimaan yang dicatat untuk Marketlist ini.
                    </p>
                  ) : (
                    receipts.map((rcv) => (
                      <div key={rcv._id} className="p-4 bg-slate-50 rounded-xl border border-slate-200 space-y-2">
                        <div className="flex items-center justify-between font-bold text-slate-800">
                          <div className="flex items-center gap-2">
                            <span className="text-emerald-700">{rcv.receipt_number}</span>
                            <span className={`rounded-full px-2 py-0.5 text-[10px] ${
                              ['posted', 'approved'].includes(rcv.amphitheater_status)
                                ? 'bg-emerald-100 text-emerald-800'
                                : rcv.amphitheater_status === 'sync_failed'
                                ? 'bg-rose-100 text-rose-700'
                                : 'bg-slate-200 text-slate-600'
                            }`}>
                              Amphitheater: {rcv.amphitheater_status || 'not_synced'}
                            </span>
                          </div>
                          <div className="flex items-center gap-3">
                            {['not_synced', 'sync_failed', 'rejected'].includes(rcv.amphitheater_status || 'not_synced') &&
                              selectedMl.status !== 'cancelled' && rcv.status !== 'cancelled' && (
                                <button
                                  onClick={() => handleSyncReceipt(rcv._id)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-white px-2.5 py-1 text-[11px] font-bold text-sky-700 hover:bg-sky-50"
                                >
                                  <RefreshCw className="h-3 w-3" />
                                  Sinkronkan
                                </button>
                              )}
                            <span className="text-[11px] text-slate-500 font-normal">
                              {formatDateTime(rcv.received_at)} &bull; Petugas: {rcv.received_by?.name}
                            </span>
                            {selectedMl.status !== 'cancelled' &&
                              rcv.status !== 'cancelled' &&
                              (editingReceiptId === rcv._id ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    onClick={handleSaveReceiptEdit}
                                    disabled={savingReceipt}
                                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50"
                                  >
                                    <Save className="h-3 w-3" />
                                    {savingReceipt ? 'Menyimpan...' : 'Simpan'}
                                  </button>
                                  <button
                                    onClick={handleCancelReceiptEdit}
                                    disabled={savingReceipt}
                                    className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600 disabled:opacity-50"
                                  >
                                    <X className="h-3 w-3" />
                                    Batal
                                  </button>
                                </div>
                              ) : (
                                <button
                                  onClick={() => handleStartReceiptEdit(rcv)}
                                  disabled={editingReceiptId !== null && editingReceiptId !== rcv._id}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                                >
                                  <Pencil className="h-3 w-3" />
                                  Edit Penerimaan
                                </button>
                              ))}
                          </div>
                        </div>
                        <p className="text-slate-600 italic">
                          Keterangan penerimaan: {rcv.general_condition || '-'}
                        </p>
                        {rcv.attachments?.length > 0 && (
                          <div className="space-y-2">
                            <p className="font-semibold text-slate-600">Foto bukti penerimaan:</p>
                            <div className="flex flex-wrap gap-2">
                              {rcv.attachments.map((attachment, index) => (
                                <ReceiptPhotoPreview
                                  key={`${attachment.url}-${index}`}
                                  attachment={attachment}
                                />
                              ))}
                            </div>
                          </div>
                        )}
                        {editingReceiptId === rcv._id && receiptEditError && (
                          <p role="alert" className="rounded-lg bg-rose-50 p-2 text-[11px] font-semibold text-rose-700">
                            {receiptEditError}
                          </p>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2">
                          {rcv.items?.map((it, idx) => (
                            <div key={idx} className="p-2 bg-white rounded border border-slate-200 text-[11px] space-y-1">
                              <div className="flex justify-between font-bold">
                                <span>{it.marketlist_item_id?.product_snapshot?.name || 'Item'}</span>
                                <span className={`px-1.5 py-0.2 rounded text-[10px] ${it.status === 'complete' ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                                  {it.status}
                                </span>
                              </div>
                              {editingReceiptId === rcv._id ? (
                                <div className="grid grid-cols-3 gap-2 pt-1">
                                  {[
                                    ['received_qty', 'Diterima'],
                                    ['accepted_qty', 'Layak'],
                                    ['rejected_qty', 'Ditolak']
                                  ].map(([field, label]) => {
                                    const editIndex = receiptEditItems.findIndex(
                                      (item) => item.marketlist_item_id?.toString() ===
                                        (it.marketlist_item_id?._id || it.marketlist_item_id)?.toString()
                                    );
                                    return (
                                      <label key={field} className="space-y-1 text-slate-500">
                                        <span>{label}</span>
                                        <input
                                          type="number"
                                          min="0"
                                          step="any"
                                          value={receiptEditItems[editIndex]?.[field] ?? ''}
                                          onChange={(event) => {
                                            const value = event.target.value === '' ? '' : Number(event.target.value);
                                            setReceiptEditItems((items) => items.map((item, itemIndex) =>
                                              itemIndex === editIndex ? { ...item, [field]: value } : item
                                            ));
                                          }}
                                          className="w-full rounded border border-slate-300 px-2 py-1 text-slate-800"
                                        />
                                      </label>
                                    );
                                  })}
                                </div>
                              ) : (
                                <p className="text-slate-500">
                                  Diterima: {it.received_qty} &bull; Layak: <strong className="text-emerald-700">{it.accepted_qty}</strong> &bull; Ditolak: <strong className="text-rose-600">{it.rejected_qty}</strong>
                                </p>
                              )}
                              {it.item_note && <p className="text-slate-400 italic">Catatan: {it.item_note}</p>}
                            </div>
                          ))}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
