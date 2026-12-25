import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'effects_controller.dart';
import 'state_views.dart';
import 'theme.dart';

/// Modern frosted orbital crest loading stage matching the redesigned CampusArc web loader.
class CampusLoadingScreen extends StatefulWidget {
  final String message;
  final String? subtitle;

  const CampusLoadingScreen({
    super.key,
    this.message = 'Opening CampusArc…',
    this.subtitle,
  });

  @override
  State<CampusLoadingScreen> createState() => _CampusLoadingScreenState();
}

class _CampusLoadingScreenState extends State<CampusLoadingScreen>
    with TickerProviderStateMixin {
  late final AnimationController _orbitCtrl;
  late final AnimationController _pulseCtrl;
  late final AnimationController _barCtrl;

  @override
  void initState() {
    super.initState();
    _orbitCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 5600),
    )..repeat();
    _pulseCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 2400),
    )..repeat(reverse: true);
    _barCtrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1650),
    )..repeat();
  }

  @override
  void dispose() {
    _orbitCtrl.dispose();
    _pulseCtrl.dispose();
    _barCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = CampusColors.isDark(context);
    final animate = EffectsController.instance.shouldAnimate(context);
    final bgTop = isDark ? const Color(0xFF060C0E) : const Color(0xFFEEF6F5);
    final bgBottom = isDark ? const Color(0xFF0C1A1D) : const Color(0xFFFFFFFF);
    final accent = isDark ? CampusColors.tealBright : CampusColors.tealPrimary;

    return Scaffold(
      body: Container(
        width: double.infinity,
        height: double.infinity,
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [bgTop, bgBottom],
          ),
        ),
        child: Stack(
          alignment: Alignment.center,
          children: [
            // Soft aurora glow orbs
            if (animate)
              AnimatedBuilder(
                animation: _pulseCtrl,
                builder: (_, __) {
                  final scale = 0.92 + (_pulseCtrl.value * 0.16);
                  return Transform.scale(
                    scale: scale,
                    child: Container(
                      width: 290,
                      height: 290,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        gradient: RadialGradient(
                          colors: [
                            accent.withValues(alpha: isDark ? 0.22 : 0.16),
                            CampusColors.cyanAccent
                                .withValues(alpha: isDark ? 0.10 : 0.06),
                            Colors.transparent,
                          ],
                          stops: const [0.0, 0.45, 1.0],
                        ),
                      ),
                    ),
                  );
                },
              ),
            SafeArea(
              child: Padding(
                padding: const EdgeInsets.symmetric(horizontal: 28),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    SizedBox(
                      width: 144,
                      height: 144,
                      child: Stack(
                        alignment: Alignment.center,
                        children: [
                          if (animate)
                            AnimatedBuilder(
                              animation: _orbitCtrl,
                              builder: (_, __) => CustomPaint(
                                size: const Size(144, 144),
                                painter: _OrbitalRingPainter(
                                  angle: _orbitCtrl.value * 2 * math.pi,
                                  isDark: isDark,
                                ),
                              ),
                            )
                          else
                            CustomPaint(
                              size: const Size(144, 144),
                              painter: _OrbitalRingPainter(
                                angle: 0.4,
                                isDark: isDark,
                              ),
                            ),
                          Container(
                            width: 82,
                            height: 82,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              color: isDark
                                  ? const Color(0xFF0E1D21)
                                  : Colors.white,
                              border: Border.all(
                                color: accent.withValues(alpha: 0.35),
                                width: 1.4,
                              ),
                              boxShadow: [
                                BoxShadow(
                                  color: accent.withValues(alpha: 0.24),
                                  blurRadius: 24,
                                  spreadRadius: 2,
                                ),
                              ],
                            ),
                            child: const Center(
                              child: CampusLogoBadge(size: 56),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 26),
                    Text(
                      'CampusArc',
                      style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                            fontWeight: FontWeight.w800,
                            letterSpacing: -0.5,
                          ),
                    ),
                    const SizedBox(height: 8),
                    Text(
                      widget.message,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                            color: CampusColors.mutedText(context),
                            fontWeight: FontWeight.w500,
                          ),
                    ),
                    if (widget.subtitle != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        widget.subtitle!,
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                              color: CampusColors.mutedText(context)
                                  .withValues(alpha: 0.8),
                            ),
                      ),
                    ],
                    const SizedBox(height: 24),
                    ClipRRect(
                      borderRadius: BorderRadius.circular(999),
                      child: SizedBox(
                        width: 170,
                        height: 4,
                        child: Stack(
                          children: [
                            Container(
                              color: isDark
                                  ? Colors.white.withValues(alpha: 0.08)
                                  : Colors.black.withValues(alpha: 0.07),
                            ),
                            AnimatedBuilder(
                              animation: _barCtrl,
                              builder: (_, __) {
                                final t = animate ? _barCtrl.value : 0.35;
                                final left = -0.4 + (t * 1.45);
                                return FractionallySizedBox(
                                  alignment: Alignment(left * 2 - 1, 0),
                                  widthFactor: 0.42,
                                  child: Container(
                                    decoration: BoxDecoration(
                                      borderRadius: BorderRadius.circular(999),
                                      gradient: LinearGradient(
                                        colors: [
                                          accent.withValues(alpha: 0.2),
                                          accent,
                                          CampusColors.cyanAccent,
                                        ],
                                      ),
                                    ),
                                  ),
                                );
                              },
                            ),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _OrbitalRingPainter extends CustomPainter {
  final double angle;
  final bool isDark;

  const _OrbitalRingPainter({required this.angle, required this.isDark});

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final outerR = size.width * 0.47;
    final innerR = size.width * 0.38;

    final trackPaint = Paint()
      ..color = (isDark ? Colors.white : Colors.black).withValues(alpha: 0.08)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.2;
    canvas.drawCircle(center, outerR, trackPaint);
    canvas.drawCircle(center, innerR, trackPaint);

    final sweepPaint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 2.6
      ..strokeCap = StrokeCap.round
      ..shader = const SweepGradient(
        colors: [
          Color(0x002DD4BF),
          CampusColors.tealBright,
          CampusColors.cyanAccent,
          CampusColors.indigoAccent,
        ],
      ).createShader(Rect.fromCircle(center: center, radius: outerR));

    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(angle);
    canvas.drawArc(
      Rect.fromCircle(center: Offset.zero, radius: outerR),
      0,
      math.pi * 1.15,
      false,
      sweepPaint,
    );
    // Orbiting spark dot
    final dotOffset = Offset(outerR * math.cos(math.pi * 1.15),
        outerR * math.sin(math.pi * 1.15));
    canvas.drawCircle(
      dotOffset,
      4,
      Paint()..color = CampusColors.tealBright,
    );
    canvas.rotate(-angle * 1.6);
    final innerPaint = Paint()
      ..color = CampusColors.cyanAccent.withValues(alpha: 0.65)
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.8
      ..strokeCap = StrokeCap.round;
    canvas.drawArc(
      Rect.fromCircle(center: Offset.zero, radius: innerR),
      0.5,
      math.pi * 0.65,
      false,
      innerPaint,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _OrbitalRingPainter oldDelegate) {
    return oldDelegate.angle != angle || oldDelegate.isDark != isDark;
  }
}
