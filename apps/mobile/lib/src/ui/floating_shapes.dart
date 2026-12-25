import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'effects_controller.dart';

class FloatingShapes extends StatefulWidget {
  const FloatingShapes({
    super.key,
    required this.child,
    this.borderRadius = 16,
    this.scrollPhase = 0,
  });

  final Widget child;
  final double borderRadius;
  final double scrollPhase;

  @override
  State<FloatingShapes> createState() => _FloatingShapesState();
}

class _FloatingShapesState extends State<FloatingShapes>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1600),
    );
    EffectsController.instance.addListener(_syncPlayback);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncPlayback();
  }

  void _syncPlayback() {
    if (!mounted) return;
    if (EffectsController.instance.shouldAnimate(context)) {
      if (_controller.status == AnimationStatus.dismissed) {
        _controller.forward();
      }
    } else {
      _controller.value = 1;
    }
  }

  @override
  void dispose() {
    EffectsController.instance.removeListener(_syncPlayback);
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final animate = EffectsController.instance.shouldAnimate(context);

    return ClipRRect(
      borderRadius: BorderRadius.circular(widget.borderRadius),
      child: Stack(
        children: [
          Positioned.fill(
            child: IgnorePointer(
              child: RepaintBoundary(
                child: AnimatedBuilder(
                  animation: _controller,
                  builder: (context, _) {
                    final t = Curves.easeOutCubic.transform(_controller.value);
                    final phase =
                        animate ? (t * math.pi * 0.65) + widget.scrollPhase : 0.0;
                    return CustomPaint(
                      painter: _FloatingShapesPainter(
                        phase: phase,
                        primary: scheme.primary,
                        secondary: scheme.secondary,
                        surfaceTint: scheme.primaryContainer,
                      ),
                    );
                  },
                ),
              ),
            ),
          ),
          widget.child,
        ],
      ),
    );
  }
}

class _FloatingShapesPainter extends CustomPainter {
  const _FloatingShapesPainter({
    required this.phase,
    required this.primary,
    required this.secondary,
    required this.surfaceTint,
  });

  final double phase;
  final Color primary;
  final Color secondary;
  final Color surfaceTint;

  @override
  void paint(Canvas canvas, Size size) {
    final bgPaint = Paint()
      ..shader = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: [
          surfaceTint.withValues(alpha: 0.48),
          primary.withValues(alpha: 0.12),
        ],
      ).createShader(Offset.zero & size);
    canvas.drawRect(Offset.zero & size, bgPaint);

    _drawOrb(
      canvas,
      center: Offset(
        size.width * 0.84 + math.cos(phase) * 10,
        size.height * 0.25 + math.sin(phase) * 8,
      ),
      radius: size.height * 0.36,
      color: primary.withValues(alpha: 0.22),
    );

    _drawOrb(
      canvas,
      center: Offset(
        size.width * 0.65 + math.sin(phase + 1.4) * 12,
        size.height * 0.82 + math.cos(phase + 1.4) * 6,
      ),
      radius: size.height * 0.24,
      color: secondary.withValues(alpha: 0.20),
    );

    _drawPill(
      canvas,
      center: Offset(
        size.width * 0.16 + math.cos(phase + 2.3) * 8,
        size.height * 0.78 + math.sin(phase + 2.3) * 6,
      ),
      size: const Size(42, 16),
      angle: 0.25 + math.sin(phase) * 0.12,
      color: primary.withValues(alpha: 0.16),
    );

    _drawPill(
      canvas,
      center: Offset(
        size.width * 0.92 + math.sin(phase + 0.7) * 6,
        size.height * 0.74 + math.cos(phase + 0.7) * 6,
      ),
      size: const Size(24, 24),
      angle: 0.78 + phase * 0.2,
      color: secondary.withValues(alpha: 0.18),
    );
  }

  void _drawOrb(Canvas canvas,
      {required Offset center, required double radius, required Color color}) {
    final paint = Paint()
      ..shader = RadialGradient(
        colors: [color, color.withValues(alpha: 0)],
      ).createShader(Rect.fromCircle(center: center, radius: radius));
    canvas.drawCircle(center, radius, paint);
  }

  void _drawPill(
    Canvas canvas, {
    required Offset center,
    required Size size,
    required double angle,
    required Color color,
  }) {
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(angle);
    final rect = Rect.fromCenter(
      center: Offset.zero,
      width: size.width,
      height: size.height,
    );
    canvas.drawRRect(
      RRect.fromRectAndRadius(rect, const Radius.circular(8)),
      Paint()..color = color,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _FloatingShapesPainter oldDelegate) {
    return oldDelegate.phase != phase ||
        oldDelegate.primary != primary ||
        oldDelegate.secondary != secondary ||
        oldDelegate.surfaceTint != surfaceTint;
  }
}
