import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:http/http.dart' as http;

import 'models.dart';
import 'token_storage.dart';

enum ApiErrorKind {
  none,
  network,
  timeout,
  unauthorized,
  forbidden,
  notFound,
  conflict,
  validation,
  rateLimited,
  server,
  parsing,
  unknown,
}

class ApiResponse<T> {
  final bool ok;
  final T? data;
  final String? errorMessage;
  final String? errorCode;
  final String? requestId;
  final int? statusCode;
  final ApiErrorKind errorKind;

  const ApiResponse({
    required this.ok,
    this.data,
    this.errorMessage,
    this.errorCode,
    this.requestId,
    this.statusCode,
    this.errorKind = ApiErrorKind.none,
  });

  bool get isUnauthorized => errorKind == ApiErrorKind.unauthorized;
  bool get isNetworkIssue =>
      errorKind == ApiErrorKind.network || errorKind == ApiErrorKind.timeout;

  String? get debugRef {
    final parts = <String>[];
    if (statusCode != null) parts.add('HTTP $statusCode');
    if (errorCode != null && errorCode!.isNotEmpty) parts.add(errorCode!);
    if (requestId != null && requestId!.isNotEmpty) {
      parts.add('id:${requestId!.length > 8 ? requestId!.substring(0, 8) : requestId}');
    }
    return parts.isEmpty ? null : parts.join(' · ');
  }
}

/// Shared HTTP client for CampusArc Android.
///
/// Defaults to the Netlify backend proxy (`https://campusarc.netlify.app/api/backend`)
/// so the APK automatically stays connected to whichever backend Netlify points to
/// (local ngrok tunnel or Render cloud) without needing a rebuild.
class SmartCampusApiClient {
  static const String defaultLiveBaseUrl =
      'https://campusarc.netlify.app/api/backend';
  static const String renderDirectBaseUrl =
      'https://smartcampus-api-t1m6.onrender.com';
  static const Duration _defaultTimeout = Duration(seconds: 20);

  String _baseUrl;
  final TokenStorage tokenStorage;
  final http.Client _http;
  void Function()? onUnauthorized;

  String get baseUrl => _baseUrl;

  SmartCampusApiClient({
    String? baseUrl,
    TokenStorage? tokenStorage,
    http.Client? httpClient,
    this.onUnauthorized,
  })  : _baseUrl = _normalizeBaseUrl(
          baseUrl ??
              const String.fromEnvironment(
                'API_BASE_URL',
                defaultValue: defaultLiveBaseUrl,
              ),
        ),
        tokenStorage = tokenStorage ?? SecureTokenStorage(),
        _http = httpClient ?? http.Client();

  static String _normalizeBaseUrl(String raw) {
    final trimmed = raw.trim();
    if (trimmed.isEmpty) return defaultLiveBaseUrl;
    return trimmed.endsWith('/')
        ? trimmed.substring(0, trimmed.length - 1)
        : trimmed;
  }

  Future<void> loadSavedBaseUrl() async {
    final saved = await tokenStorage.readBaseUrl();
    if (saved != null && saved.trim().isNotEmpty) {
      _baseUrl = _normalizeBaseUrl(saved);
    }
  }

  Future<void> setBaseUrl(String url) async {
    _baseUrl = _normalizeBaseUrl(url);
    await tokenStorage.writeBaseUrl(_baseUrl);
  }

  Future<Map<String, String>> _headers() async {
    final token = await tokenStorage.readToken();
    return <String, String>{
      'Content-Type': 'application/json',
      'Accept': 'application/json',
      'ngrok-skip-browser-warning': '1',
      if (token != null && token.isNotEmpty) 'Authorization': 'Bearer $token',
    };
  }

  /// Extracts `smartcampus_session=<token>` from a `Set-Cookie` header when
  /// the API sets an HttpOnly cookie on `/auth/login` or `/auth/register`.
  static String? extractSessionTokenFromHeaders(Map<String, String> headers) {
    String? rawCookie;
    for (final entry in headers.entries) {
      if (entry.key.toLowerCase() == 'set-cookie') {
        rawCookie = entry.value;
        break;
      }
    }
    if (rawCookie == null || rawCookie.isEmpty) return null;
    final match = RegExp(r'(?:^|[,\s;])smartcampus_session=([^;\s,]+)')
        .firstMatch(rawCookie);
    if (match == null) return null;
    final token = Uri.decodeComponent(match.group(1) ?? '').trim();
    return token.isEmpty ? null : token;
  }

  static ApiErrorKind _classifyStatus(int status) {
    if (status == 401) return ApiErrorKind.unauthorized;
    if (status == 403) return ApiErrorKind.forbidden;
    if (status == 404) return ApiErrorKind.notFound;
    if (status == 409) return ApiErrorKind.conflict;
    if (status == 400 || status == 422) return ApiErrorKind.validation;
    if (status == 429) return ApiErrorKind.rateLimited;
    if (status >= 500) return ApiErrorKind.server;
    return ApiErrorKind.unknown;
  }

  static String _friendlyStatusMessage(int status, String? fallback) {
    if (fallback != null && fallback.trim().isNotEmpty) return fallback.trim();
    if (status == 401) return 'Session expired or invalid credentials.';
    if (status == 403) return 'You do not have permission for this action.';
    if (status == 404) return 'The requested resource was not found.';
    if (status == 409) return 'This item already exists or conflicts.';
    if (status == 429) return 'Too many requests. Please wait a moment.';
    if (status == 502 || status == 503 || status == 504) {
      return 'Server is temporarily unavailable. Check connection and retry.';
    }
    if (status >= 500) return 'Server error occurred. Please try again.';
    return 'Request failed (HTTP $status).';
  }

  Future<ApiResponse<T>> _request<T>(
    String method,
    String path, {
    Map<String, dynamic>? body,
    required T Function(Map<String, dynamic> data, Map<String, String> headers)
        parse,
    bool suppressAuthRedirect = false,
    Duration timeout = _defaultTimeout,
  }) async {
    try {
      final uri = Uri.parse('$_baseUrl$path');
      final headers = await _headers();
      final encodedBody =
          body == null ? jsonEncode(<String, dynamic>{}) : jsonEncode(body);

      late final http.Response res;
      switch (method) {
        case 'GET':
          res = await _http.get(uri, headers: headers).timeout(timeout);
        case 'POST':
          res = await _http
              .post(uri, headers: headers, body: encodedBody)
              .timeout(timeout);
        case 'PUT':
          res = await _http
              .put(uri, headers: headers, body: encodedBody)
              .timeout(timeout);
        case 'PATCH':
          res = await _http
              .patch(uri, headers: headers, body: encodedBody)
              .timeout(timeout);
        case 'DELETE':
          res = await _http.delete(uri, headers: headers).timeout(timeout);
        default:
          throw UnsupportedError('Unsupported HTTP method: $method');
      }

      Map<String, dynamic>? decoded;
      if (res.body.trim().isNotEmpty) {
        try {
          final parsed = jsonDecode(res.body);
          if (parsed is Map<String, dynamic>) {
            decoded = parsed;
          }
        } on FormatException {
          final kind = _classifyStatus(res.statusCode);
          return ApiResponse<T>(
            ok: false,
            statusCode: res.statusCode,
            errorKind: res.statusCode >= 400 ? kind : ApiErrorKind.parsing,
            errorMessage: res.statusCode >= 400
                ? _friendlyStatusMessage(res.statusCode, null)
                : 'Unexpected response format from server.',
          );
        }
      }

      final requestId = decoded?['requestId'] as String?;

      if (res.statusCode >= 200 && res.statusCode < 300) {
        if (decoded == null || decoded['ok'] != false) {
          final rawData = decoded?['data'];
          final dataMap = rawData is Map<String, dynamic>
              ? rawData
              : <String, dynamic>{};
          return ApiResponse<T>(
            ok: true,
            data: parse(dataMap, res.headers),
            statusCode: res.statusCode,
            requestId: requestId,
          );
        }
      }

      final rawError = decoded?['error'];
      final errObj = rawError is Map<String, dynamic> ? rawError : null;
      final errCode = errObj?['code'] as String?;
      final errMessage =
          errObj?['message'] as String? ?? (rawError is String ? rawError : null);
      final kind = _classifyStatus(res.statusCode);

      if (kind == ApiErrorKind.unauthorized && !suppressAuthRedirect) {
        await tokenStorage.deleteToken();
        onUnauthorized?.call();
      }

      return ApiResponse<T>(
        ok: false,
        statusCode: res.statusCode,
        errorKind: kind,
        errorCode: errCode,
        requestId: requestId,
        errorMessage: _friendlyStatusMessage(res.statusCode, errMessage),
      );
    } on TimeoutException {
      return const ApiResponse(
        ok: false,
        errorKind: ApiErrorKind.timeout,
        errorMessage: 'Request timed out. Please check your connection and try again.',
      );
    } on SocketException {
      return const ApiResponse(
        ok: false,
        errorKind: ApiErrorKind.network,
        errorMessage: 'No internet connection or CampusArc server is unreachable.',
      );
    } on http.ClientException {
      return const ApiResponse(
        ok: false,
        errorKind: ApiErrorKind.network,
        errorMessage: 'Unable to reach CampusArc server. Check your network and retry.',
      );
    } catch (err) {
      return ApiResponse(
        ok: false,
        errorKind: ApiErrorKind.unknown,
        errorMessage: 'Unexpected error: ${err.toString()}',
      );
    }
  }

  Future<HealthStatus> checkHealth() async {
    final sw = Stopwatch()..start();
    try {
      final uri = Uri.parse('$_baseUrl/health/ready');
      final res = await _http
          .get(uri, headers: const {'ngrok-skip-browser-warning': '1'})
          .timeout(const Duration(seconds: 10));
      sw.stop();
      if (res.statusCode >= 200 && res.statusCode < 300) {
        final decoded = jsonDecode(res.body) as Map<String, dynamic>;
        final checks = decoded['checks'] as Map<String, dynamic>?;
        return HealthStatus(
          ok: true,
          database: checks?['database'] as String?,
          aiService: checks?['aiService'] as String?,
          latencyMs: sw.elapsedMilliseconds,
        );
      }
      return HealthStatus(
        ok: false,
        latencyMs: sw.elapsedMilliseconds,
        message: _friendlyStatusMessage(res.statusCode, null),
      );
    } on TimeoutException {
      sw.stop();
      return HealthStatus(
        ok: false,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Timed out contacting server',
      );
    } catch (_) {
      sw.stop();
      return HealthStatus(
        ok: false,
        latencyMs: sw.elapsedMilliseconds,
        message: 'Server unreachable',
      );
    }
  }

  Future<ApiResponse<UserProfile>> getMe() {
    return _request(
      'GET',
      '/auth/me',
      parse: (data, _) =>
          UserProfile.fromJson(data['user'] as Map<String, dynamic>),
    );
  }

  Future<void> logout() async {
    await _request(
      'POST',
      '/auth/logout',
      suppressAuthRedirect: true,
      parse: (_, __) => true,
    );
    await tokenStorage.deleteToken();
  }

  Future<ApiResponse<UserProfile>> loginWithPassword(
    String email,
    String password,
  ) async {
    final res = await _request(
      'POST',
      '/auth/login',
      suppressAuthRedirect: true,
      body: <String, dynamic>{'email': email.trim(), 'password': password},
      parse: (data, headers) {
        final bodyToken = data['token'] as String?;
        final cookieToken = extractSessionTokenFromHeaders(headers);
        return (
          user: UserProfile.fromJson(data['user'] as Map<String, dynamic>),
          token: (bodyToken != null && bodyToken.isNotEmpty)
              ? bodyToken
              : cookieToken,
        );
      },
    );
    if (!res.ok || res.data == null) {
      return ApiResponse(
        ok: false,
        errorMessage: res.errorMessage,
        errorCode: res.errorCode,
        statusCode: res.statusCode,
        requestId: res.requestId,
        errorKind: res.errorKind,
      );
    }
    final token = res.data!.token;
    if (token != null && token.isNotEmpty) {
      await tokenStorage.writeToken(token);
    }
    return ApiResponse(ok: true, data: res.data!.user);
  }

  Future<ApiResponse<UserProfile>> registerWithPassword(
    String name,
    String email,
    String password, {
    String role = 'student',
  }) async {
    final res = await _request(
      'POST',
      '/auth/register',
      suppressAuthRedirect: true,
      body: <String, dynamic>{
        'name': name.trim(),
        'email': email.trim(),
        'password': password,
        'role': role,
      },
      parse: (data, headers) {
        final bodyToken = data['token'] as String?;
        final cookieToken = extractSessionTokenFromHeaders(headers);
        return (
          user: UserProfile.fromJson(data['user'] as Map<String, dynamic>),
          token: (bodyToken != null && bodyToken.isNotEmpty)
              ? bodyToken
              : cookieToken,
        );
      },
    );
    if (!res.ok || res.data == null) {
      return ApiResponse(
        ok: false,
        errorMessage: res.errorMessage,
        errorCode: res.errorCode,
        statusCode: res.statusCode,
        requestId: res.requestId,
        errorKind: res.errorKind,
      );
    }
    final token = res.data!.token;
    if (token != null && token.isNotEmpty) {
      await tokenStorage.writeToken(token);
    }
    return ApiResponse(ok: true, data: res.data!.user);
  }

  Future<ApiResponse<String>> forgotPassword(String email) {
    return _request(
      'POST',
      '/auth/forgot-password',
      suppressAuthRedirect: true,
      body: <String, dynamic>{'email': email.trim()},
      parse: (data, _) =>
          data['message'] as String? ?? 'Reset link sent if account exists.',
    );
  }

  Future<ApiResponse<String>> fetchGoogleAuthUrl() {
    return _request(
      'GET',
      '/auth/google/start?surface=web&format=json',
      suppressAuthRedirect: true,
      parse: (data, _) =>
          (data['startUrl'] as String?) ??
          (data['authorizationUrl'] as String?) ??
          '',
    );
  }

  Future<ApiResponse<CurrentNextClasses>> getCurrentAndNextClass() {
    return _request(
      'GET',
      '/timetable/now',
      parse: (data, _) => CurrentNextClasses.fromJson(data),
    );
  }

  Future<ApiResponse<List<TimetableCell>>> getTimetable() {
    return _request(
      'GET',
      '/timetable',
      parse: (data, _) => (data['entries'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => TimetableCell.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<List<ClassRoom>>> getClasses() {
    return _request(
      'GET',
      '/classes',
      parse: (data, _) => (data['classes'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => ClassRoom.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<({List<ClassMessageItem> messages, bool canSend})>>
      getClassMessages(String classId) {
    return _request(
      'GET',
      '/classes/${Uri.encodeComponent(classId)}/messages',
      parse: (data, _) => (
        messages: (data['messages'] as List<dynamic>? ?? <dynamic>[])
            .map((e) => ClassMessageItem.fromJson(e as Map<String, dynamic>))
            .toList(),
        canSend: data['canSendMessages'] as bool? ?? true,
      ),
    );
  }

  Future<ApiResponse<ClassMessageItem>> sendClassMessage(
    String classId,
    String body,
  ) {
    return _request(
      'POST',
      '/classes/${Uri.encodeComponent(classId)}/messages',
      body: <String, dynamic>{'body': body.trim()},
      parse: (data, _) {
        final msg = (data['message'] as Map<String, dynamic>?) ?? data;
        return ClassMessageItem.fromJson(msg);
      },
    );
  }

  Future<ApiResponse<List<EventItem>>> getEvents({
    String? type,
    int limit = 30,
  }) {
    final query = <String>['limit=$limit'];
    if (type != null && type.isNotEmpty) query.add('type=$type');
    return _request(
      'GET',
      '/events?${query.join('&')}',
      parse: (data, _) => (data['events'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => EventItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<Map<String, List<EventItem>>>> getCalendarEvents() {
    return _request(
      'GET',
      '/events/calendar',
      parse: (data, _) {
        final raw = data['byDate'] as Map<String, dynamic>? ?? <String, dynamic>{};
        return raw.map(
          (key, value) => MapEntry(
            key,
            (value as List<dynamic>)
                .map((e) => EventItem.fromJson(e as Map<String, dynamic>))
                .toList(),
          ),
        );
      },
    );
  }

  Future<ApiResponse<List<LibraryResource>>> getLibraryResources({
    String? query,
    String? classId,
    bool bookmarked = false,
  }) {
    final params = <String>[];
    if (query != null && query.trim().isNotEmpty) {
      params.add('q=${Uri.encodeQueryComponent(query.trim())}');
    }
    if (classId != null && classId.isNotEmpty) {
      params.add('classId=${Uri.encodeQueryComponent(classId)}');
    }
    if (bookmarked) params.add('bookmarked=true');
    final qs = params.isEmpty ? '' : '?${params.join('&')}';
    return _request(
      'GET',
      '/library/resources$qs',
      parse: (data, _) => (data['resources'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => LibraryResource.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<List<LibraryResource>>> getRelevantResources() {
    return _request(
      'GET',
      '/library/relevant',
      parse: (data, _) => (data['relevant'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => LibraryResource.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<String>> getSignedFileUrl(
    String fileId, {
    String mode = 'attachment',
  }) {
    return _request(
      'GET',
      '/files/${Uri.encodeComponent(fileId)}/signed-url?mode=${Uri.encodeQueryComponent(mode)}',
      parse: (data, _) {
        final raw = data['url'] as String? ?? '';
        if (raw.isEmpty) return '';
        if (raw.startsWith('http://') || raw.startsWith('https://')) return raw;
        return '$_baseUrl${raw.startsWith('/') ? '' : '/'}$raw';
      },
    );
  }

  String buildResourceDownloadUrl(String fileId) {
    return '$_baseUrl/files/${Uri.encodeComponent(fileId)}/content?mode=attachment';
  }

  Future<ApiResponse<bool>> toggleBookmark(String fileId, bool bookmark) {
    return _request(
      bookmark ? 'POST' : 'DELETE',
      '/library/resources/${Uri.encodeComponent(fileId)}/bookmark',
      parse: (_, __) => true,
    );
  }

  Future<ApiResponse<({List<NotificationItem> items, int unreadCount})>>
      getNotifications() {
    return _request(
      'GET',
      '/notifications',
      parse: (data, _) => (
        items: (data['notifications'] as List<dynamic>? ?? <dynamic>[])
            .map((e) => NotificationItem.fromJson(e as Map<String, dynamic>))
            .toList(),
        unreadCount: (data['unreadCount'] as num?)?.toInt() ?? 0,
      ),
    );
  }

  Future<ApiResponse<bool>> markNotificationRead(String id) {
    return _request(
      'POST',
      '/notifications/${Uri.encodeComponent(id)}/read',
      parse: (_, __) => true,
    );
  }

  Future<ApiResponse<bool>> markAllNotificationsRead() {
    return _request('POST', '/notifications/read-all', parse: (_, __) => true);
  }

  Future<ApiResponse<List<PendingStudentItem>>> getPendingStudents() {
    return _request(
      'GET',
      '/approvals/students',
      parse: (data, _) => (data['items'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => PendingStudentItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<bool>> decideStudentVerification(
    String enrollmentId,
    String decision,
  ) {
    final action =
        decision == 'approve' || decision == 'approved' ? 'verify' : 'reject';
    return _request(
      'POST',
      '/approvals/students/$enrollmentId/$action',
      body: action == 'reject'
          ? <String, dynamic>{'reason': 'Rejected during mobile verification'}
          : <String, dynamic>{},
      parse: (_, __) => true,
    );
  }

  Future<ApiResponse<bool>> joinByInviteCode(
    String inviteCode, {
    String? referrerUserId,
  }) {
    return _request(
      'POST',
      '/classes/join/${Uri.encodeComponent(inviteCode.trim())}',
      body: <String, dynamic>{
        if (referrerUserId != null && referrerUserId.isNotEmpty)
          'referrerUserId': referrerUserId,
      },
      parse: (_, __) => true,
    );
  }

  Future<ApiResponse<List<AssignmentItem>>> getAssignments() {
    return _request(
      'GET',
      '/assignments',
      parse: (data, _) => (data['assignments'] as List<dynamic>? ?? <dynamic>[])
          .map((e) => AssignmentItem.fromJson(e as Map<String, dynamic>))
          .toList(),
    );
  }

  Future<ApiResponse<bool>> submitAssignment(
    String assignmentId, {
    String? content,
    String? attachmentUrl,
  }) {
    return _request(
      'POST',
      '/assignments/${Uri.encodeComponent(assignmentId)}/submit',
      body: <String, dynamic>{
        if (content != null && content.isNotEmpty) 'content': content,
        if (attachmentUrl != null && attachmentUrl.isNotEmpty)
          'attachmentUrl': attachmentUrl,
      },
      parse: (_, __) => true,
    );
  }

  Future<ApiResponse<bool>> registerPushToken(String fcmToken) {
    return _request(
      'PUT',
      '/notifications/preferences',
      body: <String, dynamic>{'fcmToken': fcmToken, 'pushEnabled': true},
      parse: (_, __) => true,
    );
  }
}
