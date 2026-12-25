import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Abstraction over OS-backed secure credential storage (Android Keystore).
abstract class TokenStorage {
  Future<String?> readToken();
  Future<void> writeToken(String token);
  Future<void> deleteToken();

  Future<String?> readBaseUrl() async => null;
  Future<void> writeBaseUrl(String url) async {}
}

class SecureTokenStorage implements TokenStorage {
  static const _tokenKey = 'smartcampus_session_token';
  static const _baseUrlKey = 'campusarc_api_base_url';
  static const _legacyBaseUrlKey = 'campus_book_api_base_url';
  final FlutterSecureStorage _storage;

  SecureTokenStorage({FlutterSecureStorage? storage})
      : _storage = storage ?? const FlutterSecureStorage();

  @override
  Future<String?> readToken() async {
    try {
      return await _storage.read(key: _tokenKey);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> writeToken(String token) async {
    await _storage.write(key: _tokenKey, value: token);
  }

  @override
  Future<void> deleteToken() async {
    try {
      await _storage.delete(key: _tokenKey);
    } catch (_) {
      // Ignore deletion errors if keystore was reset
    }
  }

  @override
  Future<String?> readBaseUrl() async {
    try {
      final current = await _storage.read(key: _baseUrlKey);
      if (current != null && current.trim().isNotEmpty) return current;
      return await _storage.read(key: _legacyBaseUrlKey);
    } catch (_) {
      return null;
    }
  }

  @override
  Future<void> writeBaseUrl(String url) async {
    await _storage.write(key: _baseUrlKey, value: url);
  }
}

class InMemoryTokenStorage implements TokenStorage {
  String? _token;
  String? _baseUrl;

  InMemoryTokenStorage([this._token]);

  @override
  Future<String?> readToken() async => _token;

  @override
  Future<void> writeToken(String token) async {
    _token = token;
  }

  @override
  Future<void> deleteToken() async {
    _token = null;
  }

  @override
  Future<String?> readBaseUrl() async => _baseUrl;

  @override
  Future<void> writeBaseUrl(String url) async {
    _baseUrl = url;
  }
}
