import 'package:flutter/material.dart';

import 'effects_controller.dart';

class CardSwingPageRoute<T> extends PageRouteBuilder<T> {
  CardSwingPageRoute({required WidgetBuilder builder})
      : super(
          transitionDuration: const Duration(milliseconds: 300),
          reverseTransitionDuration: const Duration(milliseconds: 240),
          pageBuilder: (context, animation, secondaryAnimation) =>
              builder(context),
          transitionsBuilder: (context, animation, secondaryAnimation, child) {
            if (!EffectsController.instance.shouldAnimate(context)) {
              return child;
            }
            final curved = CurvedAnimation(
              parent: animation,
              curve: Curves.easeOutCubic,
              reverseCurve: Curves.easeInCubic,
            );
            return RepaintBoundary(
              child: AnimatedBuilder(
                animation: curved,
                builder: (context, animatedChild) {
                  final t = curved.value;
                  final angleY = 0.18 * (1 - t);
                  final matrix = Matrix4.identity()
                    ..setEntry(3, 2, 0.0012)
                    ..rotateY(angleY);
                  final scale = 0.96 + 0.04 * t;
                  return FadeTransition(
                    opacity: curved,
                    child: Transform(
                      alignment: Alignment.centerLeft,
                      transform: matrix,
                      child: Transform.scale(
                        scale: scale,
                        child: animatedChild,
                      ),
                    ),
                  );
                },
                child: child,
              ),
            );
          },
        );
}
