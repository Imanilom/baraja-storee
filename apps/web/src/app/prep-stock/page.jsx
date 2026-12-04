'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, getStoredUser } from '../../lib/api';
import Navbar from '../../components/Navbar';
import { formatDate, formatDateTime } from '../../lib/date-format';

const errorText = (error) => error?.message || 'Permintaan prep stock gagal.';
const idOf = (value) => value?._id || value || '';
const sleep = (milliseconds) => new Promise((resolve) => window.setTimeout(resolve, milliseconds));

export default function PrepStockPage() {
  const [user, setUser] = useState(null);
  const [outlets, setOutlets] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [outletId, setOutletId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [definitions, setDefinitions] = useState([]);
  const [batches, setBatches] = useState([]);
  const [selectedDefinitionId, setSelectedDefinitionId] = useState('');
  const [portionCount, setPortionCount] = useState('1');
  const [labels, setLabels] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const selectedOutlet = useMemo(
    () => outlets.find((outlet) => outlet._id === outletId),
    [outlets, outletId]
  );
  const selectedDefinition = useMemo(
    () => definitions.find((definition) => definition._id === selectedDefinitionId),
    [definitions, selectedDefinitionId]
  );
  const canManage = ['admin', 'management'].includes(user?.role);

  useEffect(() => {
    setUser(getStoredUser());
  }, []);

  const loadPrepData = useCallback(async () => {
    if (!outletId || !outlets.find((outlet) => outlet._id === outletId)?.prepTracking?.enabled) {
      setDefinitions([]);
      setBatches([]);
      return;
    }
    setError('');
    try {
      const [definitionResponse, batchResponse] = await Promise.all([
        api.getCoffeePrepDefinitions(outletId),
        api.getCoffeePrepBatches(outletId)
      ]);
      const nextDefinitions = definitionResponse.data || [];
      setDefinitions(nextDefinitions);
      setBatches(batchResponse.data || []);
      setSelectedDefinitionId((current) =>
        nextDefinitions.some((definition) => definition._id === current)
          ? current
          : nextDefinitions[0]?._id || ''
      );
    } catch (requestError) {
      setError(errorText(requestError));
    }
  }, [outletId, outlets]);

  useEffect(() => {
    let active = true;
    api.getCoffeePrepWorkspace()
      .then((response) => {
        if (!active) return;
        const workspace = response.data || {};
        const nextOutlets = workspace.outlets || [];
        const nextWarehouses = workspace.warehouses || [];
        setOutlets(nextOutlets);
        setWarehouses(nextWarehouses);
        setOutletId((current) => current || (
          nextOutlets.find((outlet) => outlet.prepTracking?.enabled)?._id ||
          nextOutlets[0]?._id ||
          ''
        ));
        setWarehouseId((current) => current || nextWarehouses[0]?._id || '');
      })
      .catch((requestError) => {
        if (active) setError(errorText(requestError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    loadPrepData();
  }, [loadPrepData]);

  const run = async (action) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await action();
    } catch (requestError) {
      setError(errorText(requestError));
    } finally {
      setBusy(false);
    }
  };

  const createBatch = (event) => {
    event.preventDefault();
    if (!selectedDefinition || !warehouseId) {
      setError('Pilih definisi prep dan gudang terlebih dahulu.');
      return;
    }
    const units = Number(portionCount);
    if (!Number.isInteger(units) || units < 1) {
      setError('Jumlah unit harus berupa bilangan bulat positif.');
      return;
    }
    const actualOutputQuantity = Number(selectedDefinition.portionQuantity) * units;
    const inputScale = actualOutputQuantity / Number(selectedDefinition.standardOutputQuantity);
    const inputs = (selectedDefinition.inputIngredients || []).map((input) => ({
      productId: idOf(input.productId),
      quantity: Number(input.quantity) * inputScale,
      unit: input.unit
    }));
    const batchNumber = `STORE-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

    run(async () => {
      const response = await api.createCoffeePrepBatch({
        outletId,
        warehouseId,
        prepDefinitionId: selectedDefinition._id,
        batchNumber,
        outputScale: inputScale,
        inputs
      });
      const batch = response.data;
      try {
        await api.submitCoffeePrepBatch(batch._id, { actualOutputQuantity });
        setMessage(`Batch ${batchNumber} diajukan untuk approval. Stok bertambah setelah disetujui dan diposting.`);
      } catch (submitError) {
        await loadPrepData();
        throw new Error(`Draft ${batchNumber} sudah tersimpan, tetapi gagal diajukan: ${errorText(submitError)}`);
      }
      await loadPrepData();
    });
  };

  const approveBatch = (batch) => run(async () => {
    await api.decideCoffeePrepBatch(batch._id, { decision: 'approve' });
    setMessage(`Batch ${batch.batchNumber} disetujui. Lanjutkan dengan posting stok.`);
    await loadPrepData();
  });

  const rejectBatch = (batch) => {
    const reason = window.prompt('Alasan penolakan batch');
    if (!reason?.trim()) return;
    run(async () => {
      await api.decideCoffeePrepBatch(batch._id, { decision: 'reject', reason: reason.trim() });
      setMessage(`Batch ${batch.batchNumber} ditolak.`);
      await loadPrepData();
    });
  };

  const postBatch = (batch) => run(async () => {
    await api.postCoffeePrepBatch(batch._id);
    for (let attempt = 0; attempt < 20; attempt += 1) {
      await sleep(1000);
      await loadPrepData();
      const updated = (await api.getCoffeePrepBatches(outletId)).data || [];
      if (updated.find((item) => item._id === batch._id)?.status === 'POSTED') {
        setMessage(`Batch ${batch.batchNumber} diposting. Stok hasil bertambah dan label QR siap dicetak.`);
        return;
      }
    }
    setMessage(`Posting batch ${batch.batchNumber} masih diproses worker. Muat ulang untuk memeriksa status.`);
  });

  const showLabels = (batch) => run(async () => {
    const response = await api.getCoffeePrepBatchLabels(batch._id);
    setLabels(response.data || []);
  });

  return (
    <div className="flex min-w-0 flex-1 flex-col bg-slate-50">
      <Navbar title="Prep Stock & QR" />
      <main className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6 md:p-8">
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Baraja Store → Baraja Coffee</p>
            <h1 className="mt-1 text-2xl font-black text-slate-900">Prep stock & label QR</h1>
            <p className="mt-1 max-w-3xl text-sm text-slate-600">
              Buat batch dari resep prep Coffee. Stok bahan dipotong dan stok hasil ditambah saat batch diposting; QR dibuat untuk setiap unit hasil.
            </p>
          </div>
          <button
            type="button"
            onClick={loadPrepData}
            disabled={loading || busy || !outletId}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50"
          >
            Muat ulang
          </button>
        </header>

        {error && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}
        {message && <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</div>}

        <section className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
          <label className="text-sm font-semibold text-slate-700">
            Outlet Coffee
            <select
              value={outletId}
              onChange={(event) => setOutletId(event.target.value)}
              disabled={loading || busy}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 font-normal"
            >
              <option value="">Pilih outlet</option>
              {outlets.map((outlet) => (
                <option key={outlet._id} value={outlet._id}>
                  {outlet.name}{outlet.prepTracking?.enabled ? '' : ' · Prep belum aktif'}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold text-slate-700">
            Gudang bahan & hasil
            <select
              value={warehouseId}
              onChange={(event) => setWarehouseId(event.target.value)}
              disabled={loading || busy}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 font-normal"
            >
              <option value="">Pilih gudang</option>
              {warehouses.map((warehouse) => (
                <option key={warehouse._id} value={warehouse._id}>
                  {warehouse.name}{warehouse.code ? ` (${warehouse.code})` : ''}
                </option>
              ))}
            </select>
          </label>
        </section>

        {loading ? (
          <div className="rounded-xl border bg-white p-6 text-sm text-slate-500">Memuat outlet Coffee dan gudang...</div>
        ) : selectedOutlet && !selectedOutlet.prepTracking?.enabled ? (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            Prep tracking belum diaktifkan untuk outlet ini. Aktifkan terlebih dahulu dari menu Prep Tracking di Baraja Coffee.
          </div>
        ) : !selectedOutlet ? (
          <div className="rounded-xl border bg-white p-6 text-sm text-slate-500">Belum ada outlet Coffee yang dapat dipilih.</div>
        ) : (
          <>
            <section className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
              <form onSubmit={createBatch} className="space-y-4 rounded-xl border border-emerald-200 bg-white p-5 shadow-sm">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Produksi prep</h2>
                  <p className="mt-1 text-xs text-slate-500">Pilih item prep, gudang, lalu jumlah unit. Bahan resep dihitung otomatis.</p>
                </div>
                <label className="block text-sm font-semibold text-slate-700">
                  Item prep
                  <select
                    required
                    value={selectedDefinitionId}
                    onChange={(event) => setSelectedDefinitionId(event.target.value)}
                    disabled={!canManage || busy || !definitions.length}
                    className="mt-1 block w-full rounded-lg border border-slate-300 bg-white p-2.5 font-normal"
                  >
                    <option value="">Pilih item prep</option>
                    {definitions.map((definition) => (
                      <option key={definition._id} value={definition._id}>
                        {definition.name} ({definition.code})
                      </option>
                    ))}
                  </select>
                </label>
                {selectedDefinition && (
                  <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-700">
                    <div className="font-semibold">{selectedDefinition.name}</div>
                    <div className="mt-1 text-xs text-slate-500">
                      {selectedDefinition.portionQuantity} {selectedDefinition.portionUnit} per QR · shelf-life {selectedDefinition.shelfLifeHours} jam
                    </div>
                    <div className="mt-2 text-xs text-slate-600">
                      Bahan: {(selectedDefinition.inputIngredients || []).length} item dari resep prep Coffee
                    </div>
                  </div>
                )}
                <label className="block text-sm font-semibold text-slate-700">
                  Jumlah unit / label
                  <input
                    required
                    type="number"
                    min="1"
                    step="1"
                    value={portionCount}
                    onChange={(event) => setPortionCount(event.target.value)}
                    disabled={!canManage || busy}
                    className="mt-1 block w-full rounded-lg border border-slate-300 p-2.5 font-normal"
                  />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    Hasil batch: {selectedDefinition
                      ? `${Number(selectedDefinition.portionQuantity * Number(portionCount) || 0).toLocaleString('id-ID')} ${selectedDefinition.portionUnit}`
                      : '—'}
                  </p>
                  <button
                    type="submit"
                    disabled={!canManage || busy || !selectedDefinition || !warehouseId}
                    className="rounded-lg bg-emerald-700 px-4 py-2.5 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {busy ? 'Memproses...' : 'Buat batch & ajukan'}
                  </button>
                </div>
                {!canManage && <p className="text-xs text-amber-700">Role admin atau management diperlukan untuk produksi dan approval.</p>}
              </form>

              <aside className="rounded-xl border border-indigo-100 bg-indigo-50 p-5">
                <h2 className="font-bold text-indigo-950">Alur stok & stiker</h2>
                <ol className="mt-3 list-inside list-decimal space-y-2 text-sm text-indigo-900">
                  <li>Buat dan ajukan batch dari resep prep Coffee.</li>
                  <li>Setujui batch, lalu posting stok ke gudang Coffee.</li>
                  <li>Sistem membuat QR unik untuk tiap porsi.</li>
                  <li>Cetak label ke printer stiker yang terpasang di komputer.</li>
                </ol>
                <p className="mt-4 text-xs text-indigo-800">
                  Tombol cetak membuka dialog printer browser. Pilih printer stiker dan ukuran media yang sudah dikonfigurasi pada driver printer.
                </p>
              </aside>
            </section>

            <section className="overflow-hidden rounded-xl border border-slate-200 bg-white">
              <div className="flex items-center justify-between border-b p-4">
                <div>
                  <h2 className="font-bold text-slate-900">Batch prep</h2>
                  <p className="text-xs text-slate-500">Stok baru bertambah setelah status menjadi POSTED.</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold">{batches.length} batch</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase text-slate-500">
                    <tr>
                      <th className="p-3">Nomor batch</th>
                      <th className="p-3">Item prep</th>
                      <th className="p-3">Hasil</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batches.map((batch) => (
                      <tr key={batch._id}>
                        <td className="p-3 font-semibold">{batch.batchNumber}</td>
                        <td className="p-3">{batch.prepDefinitionId?.name || 'Prep'}</td>
                        <td className="p-3">{batch.actualOutputQuantity ?? 'Menunggu'} {batch.outputUnit}</td>
                        <td className="p-3">
                          <span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">{batch.status}</span>
                        </td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-3">
                            {batch.status === 'PENDING_APPROVAL' && canManage && (
                              <>
                                <button type="button" disabled={busy} onClick={() => approveBatch(batch)} className="font-semibold text-emerald-700 disabled:opacity-50">Setujui</button>
                                <button type="button" disabled={busy} onClick={() => rejectBatch(batch)} className="font-semibold text-rose-700 disabled:opacity-50">Tolak</button>
                              </>
                            )}
                            {batch.status === 'APPROVED' && canManage && (
                              <button type="button" disabled={busy} onClick={() => postBatch(batch)} className="font-semibold text-indigo-700 disabled:opacity-50">Posting stok</button>
                            )}
                            {batch.status === 'POSTED' && canManage && (
                              <button type="button" disabled={busy} onClick={() => showLabels(batch)} className="font-semibold text-blue-700 disabled:opacity-50">Lihat / cetak QR</button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                    {!batches.length && (
                      <tr><td className="p-5 text-center text-sm text-slate-500" colSpan="5">Belum ada batch prep untuk outlet ini.</td></tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}

        {labels.length > 0 && (
          <div className="prep-label-overlay fixed inset-0 z-[100] overflow-y-auto bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Label QR prep">
            <div className="prep-label-dialog mx-auto max-w-4xl rounded-xl bg-white p-5">
              <div className="prep-label-actions mb-4 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-bold">Label QR unit prep</h2>
                  <p className="text-xs text-slate-500">{labels.length} label · ukuran target 50 × 30 mm</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" onClick={() => window.print()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white">Cetak stiker</button>
                  <button type="button" onClick={() => setLabels([])} className="rounded-lg border px-4 py-2 text-sm font-semibold">Tutup</button>
                </div>
              </div>
              <div className="prep-label-preview grid grid-cols-2 gap-3 sm:grid-cols-4">
                {labels.map((unit) => (
                  <article key={unit._id} className="rounded-lg border p-3 text-center">
                    {unit.qrDataUrl
                      ? <img className="mx-auto h-36 w-36" src={unit.qrDataUrl} alt={`QR prep ${unit.unitId}`} />
                      : <div className="mx-auto h-36 w-36 animate-pulse bg-slate-100" />}
                    <div className="break-all text-xs font-bold">{unit.unitId}</div>
                    <div className="mt-1 text-[10px] text-slate-500">
                      Exp {unit.expiryAt ? formatDateTime(unit.expiryAt) : '—'}
                    </div>
                  </article>
                ))}
              </div>
              <div className="prep-print-surface">
                {labels.map((unit) => (
                  <article key={unit._id} className="prep-print-label">
                    {unit.qrDataUrl && <img src={unit.qrDataUrl} alt={`QR ${unit.unitId}`} />}
                    <div className="prep-print-unit">{unit.unitId}</div>
                    <div className="prep-print-expiry">
                      {unit.expiryAt ? `EXP ${formatDate(unit.expiryAt)}` : ''}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          </div>
        )}
      </main>
      <style jsx global>{`
        .prep-print-surface { display: none; }
        @media print {
          @page { size: 50mm 30mm; margin: 0; }
          body * { visibility: hidden !important; }
          .prep-print-surface, .prep-print-surface * { visibility: visible !important; }
          .prep-print-surface {
            display: block !important;
            position: absolute;
            left: 0;
            top: 0;
            width: 50mm;
          }
          .prep-print-label {
            box-sizing: border-box;
            width: 50mm;
            height: 30mm;
            padding: 1.5mm;
            display: grid;
            grid-template-columns: 25mm 1fr;
            align-items: center;
            gap: 1mm;
            overflow: hidden;
            color: #000;
            font-family: Arial, sans-serif;
          }
          .prep-print-label:not(:last-child) {
            break-after: page;
            page-break-after: always;
          }
          .prep-print-label img { width: 24mm; height: 24mm; }
          .prep-print-unit { overflow-wrap: anywhere; font-size: 7pt; font-weight: 700; }
          .prep-print-expiry { grid-column: 2; font-size: 6pt; }
        }
      `}</style>
    </div>
  );
}
