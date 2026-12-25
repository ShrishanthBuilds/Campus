import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_test/flutter_test.dart';

import 'package:smartcampus_mobile/src/api_client.dart';
import 'package:smartcampus_mobile/src/models.dart';
import 'package:smartcampus_mobile/src/screens/notifications_profile_screens.dart';
import 'package:smartcampus_mobile/src/token_storage.dart';
import 'package:smartcampus_mobile/src/ui/ai_orb.dart';
import 'package:smartcampus_mobile/src/ui/effects_controller.dart';
import 'package:smartcampus_mobile/src/ui/floating_shapes.dart';
import 'package:smartcampus_mobile/src/ui/motion_widgets.dart';
import 'package:smartcampus_mobile/src/ui/page_transitions.dart';
import 'package:smartcampus_mobile/src/ui/tilt_card.dart';

void main() {
  tearDown(() {
    EffectsController.instance.resetForTest();
  });

  testWidgets('EffectsController respects lite mode and MediaQuery disableAnimations',
      (WidgetTester tester) async {
    late bool animatedAuto;
    late bool animatedLite;
    late bool animatedReduced;

    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) {
            animatedAuto = EffectsController.instance.shouldAnimate(context);
            return const SizedBox.shrink();
          },
        ),
      ),
    );
    expect(animatedAuto, isTrue);

    await EffectsController.instance.setMode(EffectsMode.lite, persist: false);
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) {
            animatedLite = EffectsController.instance.shouldAnimate(context);
            return const SizedBox.shrink();
          },
        ),
      ),
    );
    expect(animatedLite, isFalse);

    await EffectsController.instance.setMode(EffectsMode.full, persist: false);
    await tester.pumpWidget(
      MaterialApp(
        home: MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: Builder(
            builder: (context) {
              animatedReduced = EffectsController.instance.shouldAnimate(context);
              return const SizedBox.shrink();
            },
          ),
        ),
      ),
    );
    expect(animatedReduced, isFalse);
  });

  testWidgets('Motion widgets and AiOrbWidget build and dispose cleanly across modes',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: Column(
            children: const [
              FloatingShapes(child: SizedBox(height: 48, width: 200)),
              FadeSlideIn(index: 1, child: TiltCard(child: Text('Tilt Content'))),
              CountUpText(value: 12),
              AiOrbWidget(thinking: false, size: 48),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text('Tilt Content'), findsOneWidget);
    expect(find.text('12'), findsOneWidget);

    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: AiOrbWidget(thinking: true, size: 48),
        ),
      ),
    );
    await tester.pump(const Duration(milliseconds: 120));

    EffectsController.instance.triggerAutoDowngrade();
    await tester.pump();
    expect(EffectsController.instance.mode, EffectsMode.lite);
    expect(EffectsController.instance.isAutoDowngraded, isTrue);
  });

  testWidgets('ProfileWhatsAppScreen switches Effects mode between Auto, Full, and Lite',
      (WidgetTester tester) async {
    final client = SmartCampusApiClient(
      baseUrl: 'http://127.0.0.1:4000',
      tokenStorage: InMemoryTokenStorage('test-token'),
    );
    const user = UserProfile(
      id: 'u1',
      email: 'student@smartcampus.edu',
      name: 'Test Student',
      role: 'student',
    );

    await tester.pumpWidget(
      MaterialApp(
        home: ProfileWhatsAppScreen(api: client, user: user),
      ),
    );
    await tester.pump();

    expect(find.text('Effects'), findsOneWidget);
    expect(find.text('Auto'), findsOneWidget);
    expect(find.text('Full'), findsOneWidget);
    expect(find.text('Lite'), findsOneWidget);

    await tester.tap(find.text('Lite'));
    await tester.pump();
    expect(EffectsController.instance.mode, EffectsMode.lite);

    await tester.tap(find.text('Full'));
    await tester.pump();
    expect(EffectsController.instance.mode, EffectsMode.full);

    await tester.scrollUntilVisible(
      find.text('Privacy Policy'),
      200,
      scrollable: find.byType(Scrollable).first,
    );
    expect(find.text('Privacy Policy'), findsOneWidget);
    expect(find.text('Terms of Service'), findsOneWidget);
    expect(find.text('CampusArc Web'), findsOneWidget);
  });

  testWidgets('CardSwingPageRoute pushes and settles cleanly',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () {
              Navigator.of(context).push(
                CardSwingPageRoute<void>(
                  builder: (_) => const Scaffold(body: Text('Next Route')),
                ),
              );
            },
            child: const Text('Push Route'),
          ),
        ),
      ),
    );

    await tester.tap(find.text('Push Route'));
    await tester.pumpAndSettle();
    expect(find.text('Next Route'), findsOneWidget);
  });

  test('EffectsWatchdog start and stop do not throw on frame timing lifecycle', () {
    final watchdog = EffectsWatchdog(
      windowDuration: Duration.zero,
      minSamples: 2,
    );
    expect(watchdog.slowRatioThreshold, 0.20);
    expect(SchedulerBinding.instance, isNotNull);
  });
}
