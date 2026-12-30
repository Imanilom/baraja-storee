import 'dart:convert';
import 'package:image_picker/image_picker.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../config/api_config.dart';

class ApiException implements Exception {
  final int statusCode;
  final String message;

  const ApiException(this.statusCode, this.message);
}

class ApiService {
  static Future<String?> getToken() async {
    final prefs = await SharedPreferences.getInstance();
    return prefs.getString('auth_token');
  }

  static Future<Map<String, String>> _getHeaders({bool hasBody = true}) async {
    final token = await getToken();
    final headers = <String, String>{'Accept': 'application/json'};
    if (hasBody) {
      headers['Content-Type'] = 'application/json';
    }
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }
    return headers;
  }

  static Future<dynamic> get(String endpoint) async {
    final baseUrl = await ApiConfig.getBaseUrl();
    final url = Uri.parse('$baseUrl$endpoint');
    final headers = await _getHeaders(hasBody: false);

    final response = await http
        .get(url, headers: headers)
        .timeout(
          const Duration(seconds: 12),
          onTimeout: () => throw Exception('Koneksi timeout ke server ($url)'),
        );

    return _handleResponse(response);
  }

  static Future<dynamic> post(
    String endpoint,
    Map<String, dynamic> body,
  ) async {
    final baseUrl = await ApiConfig.getBaseUrl();
    final url = Uri.parse('$baseUrl$endpoint');
    final headers = await _getHeaders(hasBody: true);

    final response = await http
        .post(url, headers: headers, body: jsonEncode(body))
        .timeout(
          const Duration(seconds: 15),
          onTimeout: () => throw Exception('Koneksi timeout ke server ($url)'),
        );

    return _handleResponse(response);
  }

  static Future<dynamic> uploadReceiptPhoto(
    String marketlistId,
    XFile photo,
  ) async {
    final baseUrl = await ApiConfig.getBaseUrl();
    final token = await getToken();
    final request = http.MultipartRequest(
      'POST',
      Uri.parse('$baseUrl/marketlists/$marketlistId/receipts/photos'),
    );
    request.headers['Accept'] = 'application/json';
    if (token != null && token.isNotEmpty) {
      request.headers['Authorization'] = 'Bearer $token';
    }
    request.files.add(
      http.MultipartFile.fromBytes(
        'photo',
        await photo.readAsBytes(),
        filename: photo.name,
      ),
    );

    final streamedResponse = await request.send().timeout(
      const Duration(seconds: 30),
      onTimeout: () => throw Exception('Koneksi timeout saat mengunggah foto.'),
    );
    return _handleResponse(await http.Response.fromStream(streamedResponse));
  }

  static Future<dynamic> deleteReceiptPhoto(
    String marketlistId,
    String photoUrl,
  ) async {
    final uri = Uri.parse(photoUrl);
    if (uri.pathSegments.length != 4 ||
        uri.pathSegments[0] != 'receipts' ||
        uri.pathSegments[1] != 'photos' ||
        uri.pathSegments[2] != marketlistId) {
      throw const FormatException('Foto tidak terkait dengan Marketlist ini.');
    }
    return delete(
      '/marketlists/$marketlistId/receipts/photos/${Uri.encodeComponent(uri.pathSegments[3])}',
    );
  }

  static Future<dynamic> put(String endpoint, Map<String, dynamic> body) async {
    final baseUrl = await ApiConfig.getBaseUrl();
    final url = Uri.parse('$baseUrl$endpoint');
    final headers = await _getHeaders(hasBody: true);

    final response = await http
        .put(url, headers: headers, body: jsonEncode(body))
        .timeout(
          const Duration(seconds: 15),
          onTimeout: () => throw Exception('Koneksi timeout ke server ($url)'),
        );

    return _handleResponse(response);
  }

  static Future<dynamic> delete(String endpoint) async {
    final baseUrl = await ApiConfig.getBaseUrl();
    final url = Uri.parse('$baseUrl$endpoint');
    final headers = await _getHeaders(hasBody: false);

    final response = await http
        .delete(url, headers: headers)
        .timeout(
          const Duration(seconds: 15),
          onTimeout: () => throw Exception('Koneksi timeout ke server ($url)'),
        );

    return _handleResponse(response);
  }

  static dynamic _handleResponse(http.Response response) {
    dynamic decoded;
    try {
      decoded = jsonDecode(response.body);
    } catch (_) {
      decoded = {'message': response.body};
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return decoded;
    } else {
      final msg = decoded is Map && decoded['message'] != null
          ? decoded['message'].toString()
          : 'Terjadi kesalahan (HTTP ${response.statusCode})';
      final details = decoded is Map && decoded['error'] != null
          ? decoded['error'].toString()
          : null;
      final fullMessage = details == null || details.isEmpty
          ? msg
          : '$msg: $details';
      throw ApiException(response.statusCode, fullMessage);
    }
  }
}
