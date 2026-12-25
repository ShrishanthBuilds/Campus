import 'dart:math' as math;

import 'package:flutter/material.dart';

import 'effects_controller.dart';
import 'theme.dart';

class TiltCard extends StatefulWidget {
  const TiltCard({
    super.key,
    required this.child,
    this.maxTiltRadians = 0.14,
    this.borderRadius = 12,
    this.margin,
    this.elevation,
    this.color,
    this.onTap,
  });

  final Widget child;
  final double maxTiltRadians;
  final double borderRadius;
  final EdgeInsetsGeometry? margin;
  final double? elevation;
  final Color? color;
  final VoidCallback? onTap;

  @override
  State<TiltCard> createState() => _TiltCardState();
}

class _TiltCardState extends State<TiltCard>
    with SingleTickerProviderStateMixin {
  late final AnimationController _resetController;
  Animation<double>? _resetX;
  Animation<double>? _resetY;
  double _tiltX = 0;
  double _tiltY = 0;
  bool _pressing = false;

  @override
  void initState() {
    super.initState();
    _resetController = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 240),
    )..addListener(() {
        if (!mounted) return;
        setState(() {
          _tiltX = _resetX?.value ?? 0;
          _tiltY = _resetY?.value ?? 0;
        });
      });
    EffectsController.instance.addListener(_handleEffectsChange);
  }

  void _handleEffectsChange() {
    if (!mounted) return;
    if (EffectsController.instance.mode == EffectsMode.lite &&
        (_tiltX != 0 || _tiltY != 0 || _pressing)) {
      _resetController.stop();
      setState(() {
        _tiltX = 0;
        _tiltY = 0;
        _pressing = false;
      });
    }
  }

  @override
  void dispose() {
    EffectsController.instance.removeListener(_handleEffectsChange);
    _resetController.dispose();
    super.dispose();
  }

  void _updateFromLocalPosition(Offset localPosition, Size size) {
    if (size.width <= 0 || size.height <= 0) return;
    final nx = ((localPosition.dx / size.width) - 0.5) * 2;
    final ny = ((localPosition.dy / size.height) - 0.5) * 2;
    final clampedX = nx.clamp(-1.0, 1.0);
    final clampedY = ny.clamp(-1.0, 1.0);
    _resetController.stop();
    setState(() {
      _tiltX = (-clampedY * widget.maxTiltRadians)
          .clamp(-widget.maxTiltRadians, widget.maxTiltRadians);
      _tiltY = (clampedX * widget.maxTiltRadians)
          .clamp(-widget.maxTiltRadians, widget.maxTiltRadians);
      _pressing = true;
    });
  }

  void _springBack() {
    if (_tiltX == 0 && _tiltY == 0 && !_pressing) return;
    _resetX = Tween<double>(begin: _tiltX, end: 0).animate(
      CurvedAnimation(parent: _resetController, curve: Curves.easeOutBack),
    );
    _resetY = Tween<double>(begin: _tiltY, end: 0).animate(
      CurvedAnimation(parent: _resetController, curve: Curves.easeOutBack),
    );
    setState(() => _pressing = false);
    _resetController.forward(from: 0);
  }

  @override
  Widget build(BuildContext context) {
    final animate = EffectsController.instance.shouldAnimate(context);

    final cardContent = Card(
      margin: EdgeInsets.zero,
      elevation: widget.elevation,
      color: widget.color,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(widget.borderRadius),
        side: BorderSide(color: CampusColors.border(context)),
      ),
      clipBehavior: Clip.antiAlias,
      child: Stack(
        children: [
          widget.child,
          if (animate && (_tiltX.abs() > 0.005 || _tiltY.abs() > 0.005))
            Positioned.fill(
              child: IgnorePointer(
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    gradient: LinearGradient(
                      begin: Alignment(
                        (-_tiltY / widget.maxTiltRadians).clamp(-1.0, 1.0),
                        (_tiltX / widget.maxTiltRadians).clamp(-1.0, 1.0),
                      ),
                      end: Alignment.bottomRight,
                      colors: [
                        Colors.white.withValues(
                          alpha: math.min(
                            0.18,
                            (_tiltX.abs() + _tiltY.abs()) * 0.7,
                          ),
                        ),
                        Colors.transparent,
                      ],
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );

    final interactive = widget.onTap != null
        ? InkWell(
            borderRadius: BorderRadius.circular(widget.borderRadius),
            onTap: widget.onTap,
            child: cardContent,
          )
        : cardContent;

    if (!animate) {
      return RepaintBoundary(
        child: Padding(
          padding: widget.margin ?? EdgeInsets.zero,
          child: interactive,
        ),
      );
    }

    final matrix = Matrix4.identity()
      ..setEntry(3, 2, 0.0012)
      ..rotateX(_tiltX)
      ..rotateY(_tiltY);

    return RepaintBoundary(
      child: Padding(
        padding: widget.margin ?? EdgeInsets.zero,
        child: LayoutBuilder(
          builder: (context, constraints) {
            return GestureDetector(
              behavior: HitTestBehavior.translucent,
              onPanStart: (details) => _updateFromLocalPosition(
                details.localPosition,
                Size(constraints.maxWidth, constraints.maxHeight > 0 ? constraints.maxHeight : 140),
              ),
              onPanUpdate: (details) => _updateFromLocalPosition(
                details.localPosition,
                Size(constraints.maxWidth, constraints.maxHeight > 0 ? constraints.maxHeight : 140),
              ),
              onPanEnd: (_) => _springBack(),
              onPanCancel: _springBack,
              child: Transform(
                alignment: Alignment.center,
                transform: matrix,
                child: AnimatedScale(
                  scale: _pressing ? 0.985 : 1.0,
                  duration: const Duration(milliseconds: 120),
                  curve: Curves.easeOutCubic,
                  child: interactive,
                ),
              ),
            );
          },
        ),
      ),
    );
  }
}
