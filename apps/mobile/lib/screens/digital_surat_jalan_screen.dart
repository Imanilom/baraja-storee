import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:image_picker/image_picker.dart';
import 'package:uuid/uuid.dart';
import 'dart:typed_data';
import '../services/api_service.dart';
import '../services/offline_service.dart';

class DigitalSuratJalanScreen extends StatefulWidget {
  final dynamic marketlist;

  const DigitalSuratJalanScreen({super.key, required this.marketlist});

  @override
  State<DigitalSuratJalanScreen> createState() =>
      _DigitalSuratJalanScreenState();
}

class _ItemReceivingState {
  final String itemId;
  final String productName;
  final String unitName;
  final double requestedQty;
  final String? supplierId;
  double receivedQty;
  double acceptedQty;
  double rejectedQty;
  String condition;
  bool isChecked;

  late final TextEditingController receivedController;
  late final TextEditingController acceptedController;
  late final TextEditingController rejectedController;

  _ItemReceivingState({
    required this.itemId,
    required this.productName,
    required this.unitName,
    required this.requestedQty,
    this.supplierId,
    required this.receivedQty,
    required this.acceptedQty,
    required this.rejectedQty,
    this.condition = 'good',
    this.isChecked = true,
  }) {
    receivedController = TextEditingController(text: _formatNum(receivedQty));
    acceptedController = TextEditingController(text: _formatNum(acceptedQty));
    rejectedController = TextEditingController(text: _formatNum(rejectedQty));
  }

  void updateReceived(double newQty, {bool updateInput = true}) {
    receivedQty = newQty < 0 ? 0 : newQty;
    acceptedQty = (receivedQty - rejectedQty) < 0
        ? 0
        : (receivedQty - rejectedQty);
    _autoSetCondition();
    if (updateInput) {
      syncControllers();
    } else {
      acceptedController.text = _formatNum(acceptedQty);
    }
  }

  void adjustReceived(double delta) {
    updateReceived(receivedQty + delta);
  }

  void updateRejected(double newRej, {bool updateInput = true}) {
    rejectedQty = newRej < 0 ? 0 : newRej;
    acceptedQty = (receivedQty - rejectedQty) < 0
        ? 0
        : (receivedQty - rejectedQty);
    _autoSetCondition();
    if (updateInput) {
      syncControllers();
    } else {
      acceptedController.text = _formatNum(acceptedQty);
    }
  }

  void _autoSetCondition() {
    if (rejectedQty > 0) {
      condition = 'damaged';
    } else if (receivedQty < requestedQty) {
      condition = 'shortage';
    } else if (receivedQty > requestedQty) {
      condition = 'overage';
    } else {
      condition = 'good';
    }
  }

  void syncControllers() {
    receivedController.text = _formatNum(receivedQty);
    acceptedController.text = _formatNum(acceptedQty);
    rejectedController.text = _formatNum(rejectedQty);
  }

  static String _formatNum(double val) {
    if (val % 1 == 0) return val.toInt().toString();
    return val
        .toStringAsFixed(6)
        .replaceFirst(RegExp(r'0+$'), '')
        .replaceFirst(RegExp(r'\.$'), '');
  }

  static double _parseQty(String value) {
    return double.tryParse(value.trim().replaceAll(',', '.')) ?? 0;
  }

  void dispose() {
    receivedController.dispose();
    acceptedController.dispose();
    rejectedController.dispose();
  }
}

class _ReceiptPhoto {
  final String url;
  final Uint8List bytes;

  const _ReceiptPhoto({required this.url, required this.bytes});
}

class _DigitalSuratJalanScreenState extends State<DigitalSuratJalanScreen> {
  final List<_ItemReceivingState> _checkItems = [];
  final _noteController = TextEditingController();
  final _itemSearchController = TextEditingController();
  final List<_ReceiptPhoto> _photos = [];
  final ImagePicker _imagePicker = ImagePicker();

  bool _isSaving = false;
  bool _isUploadingPhoto = false;
  DateTime _receivedAt = DateTime.now();

  @override
  void initState() {
    super.initState();
    _initItems();
    if (_checkItems.isEmpty) {
      _loadMarketlistDetail();
    }
  }

  @override
  void dispose() {
    for (final it in _checkItems) {
      it.dispose();
    }
    _noteController.dispose();
    _itemSearchController.dispose();
    super.dispose();
  }

  Future<void> _loadMarketlistDetail() async {
    final mlId = widget.marketlist['_id'];
    try {
      final res = await ApiService.get('/marketlists/$mlId');
      final data = res['data'] ?? res;
      if (data != null &&
          data['items'] is List &&
          (data['items'] as List).isNotEmpty) {
        setState(() {
          for (final it in _checkItems) {
            it.dispose();
          }
          _checkItems.clear();
          for (final it in (data['items'] as List)) {
            final p = it['product_id'];
            final pName = p is Map
                ? p['name']
                : (it['product_snapshot']?['name'] ??
                      it['product_name'] ??
                      'Barang');
            final uName = p is Map && p['unit_id'] is Map
                ? p['unit_id']['name']
                : (it['product_snapshot']?['unit_name'] ?? 'Satuan');
            final reqQty =
                (it['expected_receipt_qty'] as num?)?.toDouble() ??
                (it['requested_qty'] as num?)?.toDouble() ??
                1.0;

            _checkItems.add(
              _ItemReceivingState(
                itemId: it['_id']?.toString() ?? '',
                productName: pName,
                unitName: uName,
                requestedQty: reqQty,
                supplierId: it['supplier_id'] is Map
                    ? it['supplier_id']['_id']
                    : it['supplier_id']?.toString(),
                receivedQty: reqQty,
                acceptedQty: reqQty,
                rejectedQty: 0,
                condition: 'good',
                isChecked: reqQty > 0,
              ),
            );
          }
        });
      }
    } catch (_) {}
  }

  void _initItems() {
    final rawItems = widget.marketlist['items'] is List
        ? widget.marketlist['items'] as List
        : [];

    for (final it in rawItems) {
      final p = it['product_id'];
      final pName = p is Map ? p['name'] : (it['product_name'] ?? 'Barang');
      final uName = p is Map && p['unit_id'] is Map
          ? p['unit_id']['name']
          : 'Satuan';
      final reqQty =
          (it['expected_receipt_qty'] as num?)?.toDouble() ??
          (it['requested_qty'] as num?)?.toDouble() ??
          1.0;

      _checkItems.add(
        _ItemReceivingState(
          itemId: it['_id']?.toString() ?? '',
          productName: pName,
          unitName: uName,
          requestedQty: reqQty,
          supplierId: it['supplier_id'] is Map
              ? it['supplier_id']['_id']
              : it['supplier_id']?.toString(),
          receivedQty: reqQty,
          acceptedQty: reqQty,
          rejectedQty: 0,
          condition: 'good',
          isChecked: reqQty > 0,
        ),
      );
    }
  }

  Future<void> _selectReceivedAt() async {
    final selectedDate = await showDatePicker(
      context: context,
      initialDate: _receivedAt,
      firstDate: DateTime(2000),
      lastDate: DateTime.now().add(const Duration(days: 3650)),
    );
    if (selectedDate == null || !mounted) return;

    final selectedTime = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(_receivedAt),
    );
    if (selectedTime == null || !mounted) return;

    setState(() {
      _receivedAt = DateTime(
        selectedDate.year,
        selectedDate.month,
        selectedDate.day,
        selectedTime.hour,
        selectedTime.minute,
      );
    });
  }

  Future<void> _showAddPhotoDialog() async {
    if (_photos.length >= 5 || _isUploadingPhoto || _isSaving) return;
    final source = await showModalBottomSheet<ImageSource>(
      context: context,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
      ),
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined),
              title: const Text('Ambil foto dengan kamera'),
              onTap: () => Navigator.pop(ctx, ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Pilih foto dari galeri'),
              onTap: () => Navigator.pop(ctx, ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
    if (source == null || !mounted) return;

    try {
      final image = await _imagePicker.pickImage(
        source: source,
        imageQuality: 80,
        maxWidth: 1600,
        maxHeight: 1600,
      );
      if (image == null || !mounted) return;

      final bytes = await image.readAsBytes();
      if (bytes.length > 8 * 1024 * 1024) {
        throw Exception('Ukuran foto maksimal 8 MB.');
      }

      setState(() => _isUploadingPhoto = true);
      final response = await ApiService.uploadReceiptPhoto(
        widget.marketlist['_id'].toString(),
        image,
      );
      final photoData = response['data'] ?? response;
      final photoUrl = photoData['url']?.toString();
      if (photoUrl == null || photoUrl.isEmpty) {
        throw Exception('Server tidak mengembalikan alamat foto.');
      }
      if (mounted) {
        setState(() {
          _photos.add(_ReceiptPhoto(url: photoUrl, bytes: bytes));
        });
      }
    } catch (error) {
      if (mounted) {
        final message = error is ApiException
            ? error.message
            : error.toString();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFFDC2626),
            content: Text('Gagal mengunggah foto: $message'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _isUploadingPhoto = false);
    }
  }

  Future<void> _removePhoto(int index) async {
    final photo = _photos[index];
    setState(() => _isUploadingPhoto = true);
    try {
      await ApiService.deleteReceiptPhoto(
        widget.marketlist['_id'].toString(),
        photo.url,
      );
      if (mounted) setState(() => _photos.removeAt(index));
    } catch (error) {
      if (mounted) {
        final message = error is ApiException
            ? error.message
            : error.toString();
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            backgroundColor: const Color(0xFFDC2626),
            content: Text('Gagal menghapus foto: $message'),
          ),
        );
      }
    } finally {
      if (mounted) setState(() => _isUploadingPhoto = false);
    }
  }

  Future<void> _handleSaveReceipt() async {
    final mlId = widget.marketlist['_id'];
    setState(() => _isSaving = true);

    final firstSuppId = _checkItems.isNotEmpty
        ? _checkItems.first.supplierId
        : null;
    final payload = {
      'client_request_id': const Uuid().v4(),
      if (firstSuppId != null && firstSuppId.isNotEmpty)
        'supplier_id': firstSuppId,
      'received_at': _receivedAt.toUtc().toIso8601String(),
      'general_condition': _noteController.text.trim(),
      'items': _checkItems
          .map(
            (ci) => {
              'marketlist_item_id': ci.itemId,
              'received_qty': ci.receivedQty,
              'accepted_qty': ci.acceptedQty,
              'rejected_qty': ci.rejectedQty,
              'condition': ci.condition,
              'is_checked': ci.isChecked,
            },
          )
          .toList(),
      'photos': _photos.map((photo) => photo.url).toList(),
      'attachments': _photos
          .map((photo) => {'url': photo.url, 'type': 'photo'})
          .toList(),
    };

    try {
      await ApiService.post('/marketlists/$mlId/receipts', payload);

      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            backgroundColor: Color(0xFF16A34A),
            content: Text(
              '✅ Penerimaan barang berhasil diverifikasi & disimpan!',
            ),
          ),
        );
        Navigator.pop(context, true);
      }
    } catch (e) {
      if (e is ApiException) {
        if (mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              backgroundColor: const Color(0xFFDC2626),
              content: Text(
                'Server menolak penerimaan (HTTP ${e.statusCode}): ${e.message}',
              ),
              duration: const Duration(seconds: 8),
            ),
          );
        }
        return;
      }

      // Jika jaringan gagal, simpan ke offline queue
      await OfflineService.enqueueReceipt(mlId, payload);
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            backgroundColor: Color(0xFF059669),
            content: Text(
              '⚠️ Koneksi offline. Data surat jalan tersimpan di antrean lokal dan akan disinkronkan otomatis.',
            ),
            duration: Duration(seconds: 4),
          ),
        );
        Navigator.pop(context, true);
      }
    } finally {
      if (mounted) setState(() => _isSaving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final ml = widget.marketlist;
    final query = _itemSearchController.text.trim().toLowerCase();
    final filteredItems = _checkItems.asMap().entries.where((entry) {
      final item = entry.value;
      return query.isEmpty ||
          item.productName.toLowerCase().contains(query) ||
          item.unitName.toLowerCase().contains(query);
    }).toList();
    final code = ml['marketlist_number'] ?? ml['code'] ?? 'SURAT-JALAN';
    final dateStr = ml['date'] != null
        ? ml['date'].toString().split('T')[0]
        : '-';

    return Scaffold(
      backgroundColor: const Color(0xFFF8F9FA),
      appBar: AppBar(
        backgroundColor: Colors.white,
        elevation: 0.5,
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Surat Jalan Digital',
              style: TextStyle(
                fontSize: 16,
                fontWeight: FontWeight.bold,
                color: Color(0xFF1E293B),
              ),
            ),
            Text(
              code,
              style: const TextStyle(
                fontSize: 12,
                color: Color(0xFF0284C7),
                fontWeight: FontWeight.w600,
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          boxShadow: [
            BoxShadow(
              color: Colors.black.withOpacity(0.06),
              blurRadius: 10,
              offset: const Offset(0, -4),
            ),
          ],
        ),
        child: SafeArea(
          child: ElevatedButton.icon(
            onPressed: _isSaving || _isUploadingPhoto
                ? null
                : _handleSaveReceipt,
            icon: _isSaving
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(
                      strokeWidth: 2,
                      color: Colors.white,
                    ),
                  )
                : const Icon(Icons.check_circle_outline),
            label: Text(
              _isSaving ? 'Menyimpan...' : 'Simpan Penerimaan Barang',
              style: const TextStyle(fontSize: 15, fontWeight: FontWeight.bold),
            ),
            style: ElevatedButton.styleFrom(
              backgroundColor: const Color(0xFF16A34A),
              foregroundColor: Colors.white,
              padding: const EdgeInsets.symmetric(vertical: 14),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(10),
              ),
            ),
          ),
        ),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(16),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 1000),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                // Header Info Dokumen
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF0FDF4),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFBBF7D0)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Text(
                            'DOKUMEN PENERIMAAN FISIK',
                            style: TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF15803D),
                            ),
                          ),
                          Container(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 6,
                              vertical: 2,
                            ),
                            decoration: BoxDecoration(
                              color: const Color(0xFF16A34A),
                              borderRadius: BorderRadius.circular(4),
                            ),
                            child: const Text(
                              'SIAP VERIFIKASI',
                              style: TextStyle(
                                fontSize: 9,
                                color: Colors.white,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Marketlist: $code',
                        style: const TextStyle(
                          fontWeight: FontWeight.bold,
                          fontSize: 14,
                        ),
                      ),
                      Text(
                        'Tanggal Permintaan: $dateStr',
                        style: const TextStyle(
                          fontSize: 12,
                          color: Color(0xFF475569),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Item Checklist Section
                Text(
                  'Pemeriksaan Fisik Barang (${_checkItems.length})',
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.bold,
                    color: Color(0xFF1E293B),
                  ),
                ),
                const SizedBox(height: 4),
                const Text(
                  'Gunakan tombol [-] / [+] atau opsi cepat jika barang yang dikirim kurang dari target.',
                  style: TextStyle(fontSize: 12, color: Color(0xFF64748B)),
                ),
                const SizedBox(height: 10),
                if (_checkItems.isNotEmpty) ...[
                  TextField(
                    controller: _itemSearchController,
                    onChanged: (_) => setState(() {}),
                    decoration: InputDecoration(
                      hintText: 'Cari nama barang atau satuan...',
                      prefixIcon: const Icon(Icons.search_rounded),
                      suffixIcon: _itemSearchController.text.isEmpty
                          ? null
                          : IconButton(
                              tooltip: 'Hapus pencarian',
                              onPressed: () {
                                _itemSearchController.clear();
                                setState(() {});
                              },
                              icon: const Icon(Icons.close_rounded),
                            ),
                    ),
                  ),
                  const SizedBox(height: 10),
                ],

                if (_checkItems.isNotEmpty && filteredItems.isEmpty)
                  const Padding(
                    padding: EdgeInsets.all(20),
                    child: Center(child: Text('Barang tidak ditemukan.')),
                  ),
                ...filteredItems.map((entry) {
                  final idx = entry.key;
                  final ci = entry.value;

                  final isShortage = ci.receivedQty < ci.requestedQty;
                  final isExact = ci.receivedQty == ci.requestedQty;
                  final isOverage = ci.receivedQty > ci.requestedQty;
                  final diff = (ci.requestedQty - ci.receivedQty).abs();
                  final diffStr = diff % 1 == 0
                      ? diff.toInt().toString()
                      : diff.toStringAsFixed(1);

                  return Container(
                    margin: const EdgeInsets.only(bottom: 14),
                    padding: const EdgeInsets.all(14),
                    decoration: BoxDecoration(
                      color: Colors.white,
                      borderRadius: BorderRadius.circular(12),
                      border: Border.all(
                        color: isShortage
                            ? const Color(0xFFFBBF24)
                            : (ci.isChecked
                                  ? const Color(0xFF86EFAC)
                                  : const Color(0xFFE2E8F0)),
                        width: isShortage || ci.isChecked ? 1.5 : 1,
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        // Header Nama Barang & Checkbox
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                '${idx + 1}. ${ci.productName}',
                                style: const TextStyle(
                                  fontWeight: FontWeight.bold,
                                  fontSize: 14,
                                  color: Color(0xFF0F172A),
                                ),
                              ),
                            ),
                            Checkbox(
                              value: ci.isChecked,
                              activeColor: const Color(0xFF16A34A),
                              onChanged: (val) {
                                setState(() => ci.isChecked = val ?? false);
                              },
                            ),
                          ],
                        ),

                        // Status Badge Target vs Aktual
                        Row(
                          children: [
                            Text(
                              'Target: ${_ItemReceivingState._formatNum(ci.requestedQty)} ${ci.unitName}',
                              style: const TextStyle(
                                fontSize: 12,
                                color: Color(0xFF64748B),
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            const SizedBox(width: 8),
                            if (isShortage)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFD1FAE5),
                                  borderRadius: BorderRadius.circular(4),
                                  border: Border.all(
                                    color: const Color(0xFFFCD34D),
                                  ),
                                ),
                                child: Text(
                                  '⚠️ Kurang $diffStr ${ci.unitName}',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.bold,
                                    color: Color(0xFF047857),
                                  ),
                                ),
                              )
                            else if (isExact)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFDCFCE7),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: const Text(
                                  '✅ Sesuai Target',
                                  style: TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.bold,
                                    color: Color(0xFF15803D),
                                  ),
                                ),
                              )
                            else if (isOverage)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: const Color(0xFFE0F2FE),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  '➕ Lebih $diffStr ${ci.unitName}',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    fontWeight: FontWeight.bold,
                                    color: Color(0xFF0369A1),
                                  ),
                                ),
                              ),
                          ],
                        ),
                        const SizedBox(height: 12),

                        // Input Row: Stepper Diterima, Diterima Baik, Ditolak
                        Row(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            // Kolom Diterima dengan tombol - dan +
                            Expanded(
                              flex: 5,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text(
                                    'Diterima Fisik',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: Color(0xFF475569),
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  Row(
                                    children: [
                                      IconButton(
                                        onPressed: () {
                                          setState(() {
                                            ci.adjustReceived(-1);
                                          });
                                        },
                                        icon: const Icon(
                                          Icons.remove_circle_outline,
                                          color: Color(0xFFDC2626),
                                        ),
                                        padding: EdgeInsets.zero,
                                        constraints: const BoxConstraints(
                                          minWidth: 32,
                                          minHeight: 32,
                                        ),
                                        iconSize: 24,
                                        tooltip: 'Kurangi 1',
                                      ),
                                      Expanded(
                                        child: TextFormField(
                                          controller: ci.receivedController,
                                          keyboardType:
                                              const TextInputType.numberWithOptions(
                                                decimal: true,
                                              ),
                                          textAlign: TextAlign.center,
                                          decoration: InputDecoration(
                                            contentPadding:
                                                const EdgeInsets.symmetric(
                                                  horizontal: 6,
                                                  vertical: 8,
                                                ),
                                            border: OutlineInputBorder(
                                              borderRadius:
                                                  BorderRadius.circular(8),
                                            ),
                                            isDense: true,
                                          ),
                                          onChanged: (val) {
                                            setState(() {
                                              ci.updateReceived(
                                                _ItemReceivingState._parseQty(
                                                  val,
                                                ),
                                                updateInput: false,
                                              );
                                            });
                                          },
                                        ),
                                      ),
                                      IconButton(
                                        onPressed: () {
                                          setState(() {
                                            ci.adjustReceived(1);
                                          });
                                        },
                                        icon: const Icon(
                                          Icons.add_circle_outline,
                                          color: Color(0xFF16A34A),
                                        ),
                                        padding: EdgeInsets.zero,
                                        constraints: const BoxConstraints(
                                          minWidth: 32,
                                          minHeight: 32,
                                        ),
                                        iconSize: 24,
                                        tooltip: 'Tambah 1',
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),

                            // Kolom Diterima Baik
                            Expanded(
                              flex: 3,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text(
                                    'Baik',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: Color(0xFF15803D),
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  TextFormField(
                                    controller: ci.acceptedController,
                                    keyboardType:
                                        const TextInputType.numberWithOptions(
                                          decimal: true,
                                        ),
                                    textAlign: TextAlign.center,
                                    decoration: InputDecoration(
                                      contentPadding:
                                          const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 8,
                                          ),
                                      border: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      isDense: true,
                                    ),
                                    onChanged: (val) {
                                      setState(() {
                                        ci.acceptedQty =
                                            _ItemReceivingState._parseQty(val);
                                      });
                                    },
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 6),

                            // Kolom Ditolak / Rusak
                            Expanded(
                              flex: 3,
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  const Text(
                                    'Rusak',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w600,
                                      color: Color(0xFFB91C1C),
                                    ),
                                  ),
                                  const SizedBox(height: 4),
                                  TextFormField(
                                    controller: ci.rejectedController,
                                    keyboardType:
                                        const TextInputType.numberWithOptions(
                                          decimal: true,
                                        ),
                                    textAlign: TextAlign.center,
                                    decoration: InputDecoration(
                                      contentPadding:
                                          const EdgeInsets.symmetric(
                                            horizontal: 6,
                                            vertical: 8,
                                          ),
                                      border: OutlineInputBorder(
                                        borderRadius: BorderRadius.circular(8),
                                      ),
                                      isDense: true,
                                    ),
                                    onChanged: (val) {
                                      setState(() {
                                        ci.updateRejected(
                                          _ItemReceivingState._parseQty(val),
                                          updateInput: false,
                                        );
                                      });
                                    },
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),

                        // Quick Action Buttons (Shortcut Kurangi / Pas)
                        SingleChildScrollView(
                          scrollDirection: Axis.horizontal,
                          child: Row(
                            children: [
                              OutlinedButton(
                                onPressed: () {
                                  setState(() {
                                    ci.updateReceived(ci.requestedQty);
                                  });
                                },
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  minimumSize: const Size(50, 26),
                                  side: const BorderSide(
                                    color: Color(0xFFCBD5E1),
                                  ),
                                ),
                                child: Text(
                                  'Pas (${_ItemReceivingState._formatNum(ci.requestedQty)})',
                                  style: const TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFF0F172A),
                                  ),
                                ),
                              ),
                              const SizedBox(width: 6),
                              OutlinedButton(
                                onPressed: () {
                                  setState(() {
                                    ci.adjustReceived(-1);
                                  });
                                },
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  minimumSize: const Size(40, 26),
                                  side: const BorderSide(
                                    color: Color(0xFFFCA5A5),
                                  ),
                                ),
                                child: const Text(
                                  '-1',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFFDC2626),
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 6),
                              OutlinedButton(
                                onPressed: () {
                                  setState(() {
                                    ci.adjustReceived(-5);
                                  });
                                },
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  minimumSize: const Size(40, 26),
                                  side: const BorderSide(
                                    color: Color(0xFFFCA5A5),
                                  ),
                                ),
                                child: const Text(
                                  '-5',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFFDC2626),
                                    fontWeight: FontWeight.bold,
                                  ),
                                ),
                              ),
                              const SizedBox(width: 6),
                              OutlinedButton(
                                onPressed: () {
                                  setState(() {
                                    ci.updateReceived(0);
                                  });
                                },
                                style: OutlinedButton.styleFrom(
                                  padding: const EdgeInsets.symmetric(
                                    horizontal: 8,
                                    vertical: 4,
                                  ),
                                  minimumSize: const Size(45, 26),
                                  side: const BorderSide(
                                    color: Color(0xFFCBD5E1),
                                  ),
                                ),
                                child: const Text(
                                  '0 (Kosong)',
                                  style: TextStyle(
                                    fontSize: 11,
                                    color: Color(0xFF64748B),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 10),

                        // Dropdown Kondisi Barang
                        DropdownButtonFormField<String>(
                          value: ci.condition,
                          decoration: const InputDecoration(
                            labelText: 'Kondisi Fisik Barang',
                            border: OutlineInputBorder(),
                            isDense: true,
                            contentPadding: EdgeInsets.symmetric(
                              horizontal: 10,
                              vertical: 8,
                            ),
                          ),
                          items: const [
                            DropdownMenuItem(
                              value: 'good',
                              child: Text('✅ Baik & Sesuai'),
                            ),
                            DropdownMenuItem(
                              value: 'shortage',
                              child: Text('⚠️ Kurang (Shortage)'),
                            ),
                            DropdownMenuItem(
                              value: 'overage',
                              child: Text('➕ Lebih (Overage)'),
                            ),
                            DropdownMenuItem(
                              value: 'damaged',
                              child: Text('❌ Rusak / Cacat'),
                            ),
                          ],
                          onChanged: (val) {
                            setState(() => ci.condition = val ?? 'good');
                          },
                        ),
                      ],
                    ),
                  );
                }),

                const SizedBox(height: 16),

                // Lampiran & Bukti Foto Penerimaan
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Row(
                            children: [
                              const Icon(
                                Icons.camera_alt_outlined,
                                size: 20,
                                color: Color(0xFF0284C7),
                              ),
                              const SizedBox(width: 8),
                              Text(
                                'Bukti Foto / Nota (${_photos.length})',
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF1E293B),
                                ),
                              ),
                            ],
                          ),
                          ElevatedButton.icon(
                            onPressed: _isUploadingPhoto || _isSaving
                                ? null
                                : _showAddPhotoDialog,
                            icon: _isUploadingPhoto
                                ? const SizedBox(
                                    width: 16,
                                    height: 16,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: Colors.white,
                                    ),
                                  )
                                : const Icon(Icons.add_a_photo, size: 16),
                            label: Text(
                              _isUploadingPhoto ? 'Mengunggah...' : '+ Foto',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.bold,
                              ),
                            ),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF0284C7),
                              foregroundColor: Colors.white,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 6,
                              ),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(8),
                              ),
                              visualDensity: VisualDensity.compact,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        'Upload foto nota, surat jalan fisik tertandatangan, atau kondisi fisik barang tiba.',
                        style: TextStyle(
                          fontSize: 12,
                          color: Color(0xFF64748B),
                        ),
                      ),
                      const SizedBox(height: 10),

                      if (_photos.isEmpty)
                        Container(
                          padding: const EdgeInsets.symmetric(vertical: 18),
                          alignment: Alignment.center,
                          decoration: BoxDecoration(
                            color: const Color(0xFFF8FAFC),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: const Color(0xFFE2E8F0),
                              style: BorderStyle.solid,
                            ),
                          ),
                          child: Column(
                            children: [
                              Icon(
                                Icons.photo_camera_back_outlined,
                                size: 36,
                                color: Colors.grey[400],
                              ),
                              const SizedBox(height: 6),
                              const Text(
                                'Belum ada bukti foto ditambahkan',
                                style: TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFF94A3B8),
                                ),
                              ),
                            ],
                          ),
                        )
                      else
                        Column(
                          children: _photos.asMap().entries.map((entry) {
                            final pIdx = entry.key;
                            final photo = entry.value;

                            return Container(
                              margin: const EdgeInsets.only(bottom: 8),
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 8,
                              ),
                              decoration: BoxDecoration(
                                color: const Color(0xFFF1F5F9),
                                borderRadius: BorderRadius.circular(8),
                                border: Border.all(
                                  color: const Color(0xFFCBD5E1),
                                ),
                              ),
                              child: Row(
                                children: [
                                  ClipRRect(
                                    borderRadius: BorderRadius.circular(6),
                                    child: Image.memory(
                                      photo.bytes,
                                      width: 52,
                                      height: 52,
                                      fit: BoxFit.cover,
                                    ),
                                  ),
                                  const SizedBox(width: 10),
                                  Expanded(
                                    child: Text(
                                      Uri.parse(photo.url).pathSegments.last,
                                      style: const TextStyle(
                                        fontSize: 13,
                                        fontWeight: FontWeight.w500,
                                        color: Color(0xFF1E293B),
                                      ),
                                      overflow: TextOverflow.ellipsis,
                                    ),
                                  ),
                                  IconButton(
                                    icon: const Icon(
                                      Icons.delete_outline,
                                      color: Colors.red,
                                      size: 20,
                                    ),
                                    onPressed: _isUploadingPhoto || _isSaving
                                        ? null
                                        : () => _removePhoto(pIdx),
                                    padding: EdgeInsets.zero,
                                    constraints: const BoxConstraints(),
                                  ),
                                ],
                              ),
                            );
                          }).toList(),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: 16),

                // Receipt details
                Container(
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: Colors.white,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFE2E8F0)),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Row(
                        children: [
                          Icon(
                            Icons.local_shipping_outlined,
                            size: 18,
                            color: Color(0xFF059669),
                          ),
                          SizedBox(width: 6),
                          Text(
                            'Waktu dan Keterangan Penerimaan',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.bold,
                              color: Color(0xFF1E293B),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      const Text(
                        'Informasi disimpan bersama bukti penerimaan. Jumlah ditolak otomatis masuk ke Riwayat Waste.',
                        style: TextStyle(
                          fontSize: 11,
                          color: Color(0xFF64748B),
                        ),
                      ),
                      const SizedBox(height: 10),
                      OutlinedButton.icon(
                        onPressed: _isSaving ? null : _selectReceivedAt,
                        icon: const Icon(Icons.schedule),
                        label: Text(
                          'Waktu diterima: ${DateFormat('dd/MM/yyyy HH:mm').format(_receivedAt)}',
                        ),
                      ),
                      const SizedBox(height: 10),
                      TextField(
                        controller: _noteController,
                        maxLines: 3,
                        decoration: const InputDecoration(
                          labelText: 'Keterangan penerimaan',
                          hintText:
                              'Tuliskan kondisi pengiriman atau alasan selisih kuantitas...',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 30),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
