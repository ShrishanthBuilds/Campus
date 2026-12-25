import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';

import 'package:smartcampus_mobile/main.dart';
import 'package:smartcampus_mobile/src/api_client.dart';
import 'package:smartcampus_mobile/src/models.dart';
import 'package:smartcampus_mobile/src/token_storage.dart';
import 'package:smartcampus_mobile/src/ui/loading_screen.dart';

void main() {
  test('extracts session token from Set-Cookie header on login', () async {
    final storage = InMemoryTokenStorage();
    final client = SmartCampusApiClient(
      baseUrl: 'https://campusarc.netlify.app/api/backend',
      tokenStorage: storage,
      httpClient: MockClient((request) async {
        expect(request.headers['ngrok-skip-browser-warning'], '1');
        return http.Response(
          jsonEncode({
            'ok': true,
            'data': {
              'user': {
                'id': 'u-admin',
                'email': 'shrishant@smartcampus.local',
                'name': 'Shrishant',
                'role': 'admin',
              },
              'needsOnboarding': false,
            },
          }),
          200,
          headers: {
            'set-cookie': 'smartcampus_session=tok_abc123; Path=/; HttpOnly; Secure',
          },
        );
      }),
    );

    final res = await client.loginWithPassword('shrishant@smartcampus.local', 'Shri@181');
    expect(res.ok, isTrue);
    expect(res.data?.name, 'Shrishant');
    expect(res.data?.role, 'admin');
    expect(await storage.readToken(), 'tok_abc123');
  });

  test('classifies timeout, 401, and 500 errors cleanly', () async {
    final timeoutClient = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage('tok'),
      httpClient: MockClient((_) async => throw TimeoutException('slow')),
    );
    final tRes = await timeoutClient.getEvents();
    expect(tRes.ok, isFalse);
    expect(tRes.errorKind, ApiErrorKind.timeout);

    var expiredCalled = false;
    final storage = InMemoryTokenStorage('tok');
    final authClient = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: storage,
      onUnauthorized: () => expiredCalled = true,
      httpClient: MockClient(
        (_) async => http.Response(
          jsonEncode({
            'ok': false,
            'error': {'code': 'UNAUTHORIZED', 'message': 'Session expired'},
          }),
          401,
        ),
      ),
    );
    final aRes = await authClient.getEvents();
    expect(aRes.isUnauthorized, isTrue);
    expect(expiredCalled, isTrue);
    expect(await storage.readToken(), isNull);

    final stringErrClient = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage('tok'),
      httpClient: MockClient(
        (_) async => http.Response(
          jsonEncode({'ok': false, 'error': 'Backend warming up'}),
          503,
        ),
      ),
    );
    final sRes = await stringErrClient.getEvents();
    expect(sRes.ok, isFalse);
    expect(sRes.errorKind, ApiErrorKind.server);
    expect(sRes.errorMessage, 'Backend warming up');
  });

  testWidgets('supports PUT requests without throwing UnsupportedError', (_) async {
    String? seenMethod;
    final client = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage('tok'),
      httpClient: MockClient((request) async {
        seenMethod = request.method;
        return http.Response(jsonEncode({'ok': true, 'data': {}}), 200);
      }),
    );
    final res = await client.registerPushToken('fcm-123');
    expect(res.ok, isTrue);
    expect(seenMethod, 'PUT');
  });

  test('uses /classes/join/:code and /files/:id/signed-url endpoints', () async {
    final seenPaths = <String>[];
    final client = SmartCampusApiClient(
      baseUrl: 'https://campusarc.netlify.app/api/backend',
      tokenStorage: InMemoryTokenStorage('tok'),
      httpClient: MockClient((request) async {
        seenPaths.add('${request.method} ${request.url.path}');
        if (request.url.path.contains('signed-url')) {
          return http.Response(
            jsonEncode({
              'ok': true,
              'data': {'url': '/files/f1/content?exp=999&sig=abc&uid=u1&mode=attachment'},
            }),
            200,
          );
        }
        return http.Response(jsonEncode({'ok': true, 'data': {}}), 200);
      }),
    );
    final j = await client.joinByInviteCode('F9A73BE7');
    expect(j.ok, isTrue);
    final s = await client.getSignedFileUrl('f1', mode: 'attachment');
    expect(s.ok, isTrue);
    expect(s.data, startsWith('https://campusarc.netlify.app/api/backend/files/f1/content?'));
    expect(seenPaths, contains('POST /api/backend/classes/join/F9A73BE7'));
    expect(seenPaths, contains('GET /api/backend/files/f1/signed-url'));
  });

  testWidgets('renders modern CampusArc loading screen', (WidgetTester tester) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: CampusLoadingScreen(message: 'Opening CampusArc…'),
      ),
    );
    await tester.pump(const Duration(milliseconds: 200));
    expect(find.text('CampusArc'), findsOneWidget);
    expect(find.text('Opening CampusArc…'), findsOneWidget);
  });

  testWidgets('renders CampusArc Sign In and Google Sign-In when unauthenticated',
      (WidgetTester tester) async {
    final client = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage(),
      httpClient: MockClient((_) async => http.Response('{}', 401)),
    );

    await tester.pumpWidget(SmartCampusApp(apiClient: client));
    await tester.pump(const Duration(milliseconds: 600));

    expect(find.text('CampusArc'), findsWidgets);
    expect(find.text('Sign In'), findsWidgets);
    expect(find.text('Sign in with Google'), findsOneWidget);
    expect(find.text('Privacy Policy'), findsOneWidget);
    expect(find.text('Terms of Service'), findsOneWidget);
  });

  testWidgets('Sign In and LegalLinksRow fit cleanly on narrow 320px screen',
      (WidgetTester tester) async {
    tester.view.physicalSize = const Size(320, 640);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(() {
      tester.view.resetPhysicalSize();
      tester.view.resetDevicePixelRatio();
    });

    final client = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage(),
      httpClient: MockClient((_) async => http.Response('{}', 401)),
    );

    await tester.pumpWidget(SmartCampusApp(apiClient: client));
    await tester.pump(const Duration(milliseconds: 600));

    expect(tester.takeException(), isNull);
    expect(find.text('Privacy Policy'), findsOneWidget);
    expect(find.text('Terms of Service'), findsOneWidget);
  });

  test('UserProfile initials fall back to CA for CampusArc', () {
    const emptyUser = UserProfile(
      id: 'u0',
      email: 'user@campusarc.app',
      name: '   ',
      role: 'student',
    );
    expect(emptyUser.initials, 'CA');
  });

  testWidgets('renders student dashboard with Up Next and no calendar on homepage',
      (WidgetTester tester) async {
    final mockHttp = MockClient((request) async {
      if (request.url.path == '/auth/me') {
        return http.Response(
          jsonEncode({
            'ok': true,
            'data': {
              'user': {
                'id': 'u1',
                'email': 'student@smartcampus.edu',
                'name': 'Aarav Sharma',
                'role': 'student',
              },
            },
          }),
          200,
        );
      }
      if (request.url.path == '/timetable/now') {
        return http.Response(
          jsonEncode({
            'ok': true,
            'data': {
              'currentClass': {
                'id': 'c1',
                'dayOfWeek': 1,
                'startsAt': '2026-12-10T09:00:00.000Z',
                'endsAt': '2026-12-10T10:00:00.000Z',
                'subject': {
                  'id': 's1',
                  'name': 'Data Structures',
                  'code': 'CS201',
                  'colorSlot': {'hexColor': '#0D9488'},
                },
              },
              'nextClass': null,
            },
          }),
          200,
        );
      }
      if (request.url.path == '/events') {
        return http.Response(
          jsonEncode({
            'ok': true,
            'data': {
              'events': [
                {
                  'id': 'e1',
                  'title': 'Winter Hackathon',
                  'type': 'hackathon',
                  'status': 'published',
                  'isPostponed': false,
                  'startsAt': '2026-12-15T09:00:00.000Z',
                },
              ],
            },
          }),
          200,
        );
      }
      if (request.url.path == '/library/relevant') {
        return http.Response(
          jsonEncode({'ok': true, 'data': {'relevant': <dynamic>[]}}),
          200,
        );
      }
      if (request.url.path == '/notifications') {
        return http.Response(
          jsonEncode({'ok': true, 'data': {'notifications': <dynamic>[], 'unreadCount': 0}}),
          200,
        );
      }
      return http.Response(jsonEncode({'ok': true, 'data': <String, dynamic>{}}), 200);
    });

    final client = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage('test-bearer-token'),
      httpClient: mockHttp,
    );

    await tester.pumpWidget(SmartCampusApp(apiClient: client));
    await tester.pumpAndSettle();

    expect(find.text('Welcome, Aarav Sharma'), findsOneWidget);
    expect(find.text('Your Academic Statistics'), findsOneWidget);
    expect(find.text('Live / Upcoming Classes'), findsOneWidget);
    expect(find.text('Upcoming Events'), findsWidgets);
    expect(find.text('Class Notes Available'), findsOneWidget);
    expect(find.text('Unread Alerts'), findsOneWidget);
    expect(find.text('Academic Calendar'), findsNothing);
  });
}
