import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'effects_controller.dart';

class AiOrbWidget extends StatefulWidget {
  const AiOrbWidget({
    super.key,
    this.thinking = false,
    this.size = 56,
  });

  final bool thinking;
  final double size;

  @override
  State<AiOrbWidget> createState() => _AiOrbWidgetState();
}

class _AiOrbWidgetState extends State<AiOrbWidget>
    with SingleTickerProviderStateMixin {
  late final AnimationController _controller;

  @override
  void initState() {
    super.initState();
    _controller = AnimationController(
      vsync: this,
      duration: Duration(milliseconds: widget.thinking ? 1600 : 1200),
    );
    EffectsController.instance.addListener(_syncPlayback);
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _syncPlayback();
  }

  @override
  void didUpdateWidget(covariant AiOrbWidget oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.thinking != widget.thinking) {
      _syncPlayback();
    }
  }

  void _syncPlayback() {
    if (!mounted) return;
    if (!EffectsController.instance.shouldAnimate(context)) {
      _controller.stop();
      return;
    }
    if (widget.thinking) {
      _controller.duration = const Duration(milliseconds: 1600);
      if (!_controller.isAnimating) {
        _controller.repeat();
      }
    } else {
      _controller.duration = const Duration(milliseconds: 1200);
      if (_controller.isAnimating) {
        _controller.stop();
      }
      if (_controller.status == AnimationStatus.dismissed) {
        _controller.forward();
      }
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
    final animate = EffectsController.instance.shouldAnimate(context);
    final primary = Theme.of(context).colorScheme.primary;

    return RepaintBoundary(
      child: SizedBox(
        width: widget.size,
        height: widget.size,
        child: AnimatedBuilder(
          animation: _controller,
          builder: (context, _) {
            return CustomPaint(
              painter: _AiOrbPainter(
                progress: animate ? _controller.value : 0.15,
                thinking: widget.thinking,
                primary: primary,
              ),
            );
          },
        ),
      ),
    );
  }
}

class _AiOrbPainter extends CustomPainter {
  const _AiOrbPainter({
    required this.progress,
    required this.thinking,
    required this.primary,
  });

  final double progress;
  final bool thinking;
  final Color primary;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = size.shortestSide * 0.30;
    final angle = progress * 2 * math.pi;
    final pulse = thinking ? (1.0 + 0.08 * math.sin(angle * 2)) : 1.0;

    final haloPaint = Paint()
      ..shader = RadialGradient(
        colors: [
          primary.withValues(alpha: thinking ? 0.34 : 0.18),
          primary.withValues(alpha: 0),
        ],
      ).createShader(Rect.fromCircle(center: center, radius: radius * 1.65 * pulse));
    canvas.drawCircle(center, radius * 1.65 * pulse, haloPaint);

    final spherePaint = Paint()
      ..shader = RadialGradient(
        center: const Alignment(-0.32, -0.35),
        radius: 0.9,
        colors: [
          const Color(0xFF5EEAD4),
          primary,
          const Color(0xFF0F766E),
        ],
      ).createShader(Rect.fromCircle(center: center, radius: radius * pulse));
    canvas.drawCircle(center, radius * pulse, spherePaint);

    _drawRing(
      canvas,
      center: center,
      rx: radius * 1.42,
      ry: radius * 0.56,
      tilt: 0.45 + angle,
      color: const Color(0xFF2DD4BF).withValues(alpha: thinking ? 0.85 : 0.55),
    );
    _drawRing(
      canvas,
      center: center,
      rx: radius * 1.32,
      ry: radius * 0.50,
      tilt: -0.65 - angle * 0.75,
      color: primary.withValues(alpha: thinking ? 0.78 : 0.45),
    );
  }

  void _drawRing(
    Canvas canvas, {
    required Offset center,
    required double rx,
    required double ry,
    required double tilt,
    required Color color,
  }) {
    canvas.save();
    canvas.translate(center.dx, center.dy);
    canvas.rotate(tilt);
    final paint = Paint()
      ..style = PaintingStyle.stroke
      ..strokeWidth = 1.6
      ..color = color;
    canvas.drawOval(
      Rect.fromCenter(center: Offset.zero, width: rx * 2, height: ry * 2),
      paint,
    );
    canvas.restore();
  }

  @override
  bool shouldRepaint(covariant _AiOrbPainter oldDelegate) {
    return oldDelegate.progress != progress ||
        oldDelegate.thinking != thinking ||
        oldDelegate.primary != primary;
  }
}
