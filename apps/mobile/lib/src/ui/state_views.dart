import 'package:flutter/material.dart';

import 'effects_controller.dart';
import 'theme.dart';

/// Displays the CampusArc crest image with clean fallback.
class CampusLogoBadge extends StatelessWidget {
  final double size;

  const CampusLogoBadge({super.key, this.size = 40});

  @override
  Widget build(BuildContext context) {
    return ClipRRect(
      borderRadius: BorderRadius.circular(size * 0.28),
      child: Image.asset(
        'assets/images/campus-crest.png',
        width: size,
        height: size,
        fit: BoxFit.contain,
        errorBuilder: (_, __, ___) => Container(
          width: size,
          height: size,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(size * 0.28),
            gradient: const LinearGradient(
              colors: [CampusColors.tealPrimary, CampusColors.cyanAccent],
            ),
          ),
          child: Icon(
            Icons.auto_stories_rounded,
            color: Colors.white,
            size: size * 0.56,
          ),
        ),
      ),
    );
  }
}

class RoleBadge extends StatelessWidget {
  final String role;
  final bool verified;

  const RoleBadge({super.key, required this.role, this.verified = false});

  @override
  Widget build(BuildContext context) {
    final lower = role.toLowerCase();
    final isDark = CampusColors.isDark(context);
    final Color bg = switch (lower) {
      'admin' => const Color(0xFF6366F1).withValues(alpha: isDark ? 0.18 : 0.12),
      'teacher' => CampusColors.tealPrimary.withValues(alpha: isDark ? 0.18 : 0.12),
      'cr' => CampusColors.amberAccent.withValues(alpha: isDark ? 0.2 : 0.14),
      _ => CampusColors.cyanAccent.withValues(alpha: isDark ? 0.16 : 0.12),
    };
    final Color fg = switch (lower) {
      'admin' => isDark ? const Color(0xFFA5B4FC) : const Color(0xFF4338CA),
      'teacher' => CampusColors.accent(context),
      'cr' => isDark ? const Color(0xFFFBBF24) : const Color(0xFFB45309),
      _ => isDark ? const Color(0xFF22D3EE) : const Color(0xFF0E7490),
    };
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: fg.withValues(alpha: 0.35), width: 0.8),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            lower.toUpperCase(),
            style: TextStyle(
              fontSize: 10.5,
              fontWeight: FontWeight.w700,
              letterSpacing: 0.4,
              color: fg,
            ),
          ),
          if (verified) ...[
            const SizedBox(width: 4),
            const Icon(Icons.verified_rounded, size: 12, color: Color(0xFF38BDF8)),
          ],
        ],
      ),
    );
  }
}

/// Animated shimmer placeholder box.
class ShimmerBox extends StatefulWidget {
  final double? width;
  final double height;
  final double radius;

  const ShimmerBox({
    super.key,
    this.width,
    required this.height,
    this.radius = 14,
  });

  @override
  State<ShimmerBox> createState() => _ShimmerBoxState();
}

class _ShimmerBoxState extends State<ShimmerBox>
    with SingleTickerProviderStateMixin {
  late final AnimationController _ctrl;

  @override
  void initState() {
    super.initState();
    _ctrl = AnimationController(
      vsync: this,
      duration: const Duration(milliseconds: 1250),
    )..repeat();
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = CampusColors.isDark(context);
    final base = isDark ? const Color(0xFF132226) : const Color(0xFFE4ECEB);
    final highlight = isDark ? const Color(0xFF1D3338) : const Color(0xFFF3F7F6);
    final animate = EffectsController.instance.shouldAnimate(context);

    if (!animate) {
      return Container(
        width: widget.width,
        height: widget.height,
        decoration: BoxDecoration(
          color: base,
          borderRadius: BorderRadius.circular(widget.radius),
        ),
      );
    }

    return AnimatedBuilder(
      animation: _ctrl,
      builder: (_, __) {
        final slide = -1.0 + (_ctrl.value * 3.0);
        return Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(widget.radius),
            gradient: LinearGradient(
              begin: Alignment(slide - 0.6, 0),
              end: Alignment(slide + 0.6, 0),
              colors: [base, highlight, base],
            ),
          ),
        );
      },
    );
  }
}

class ListSkeleton extends StatelessWidget {
  final int count;
  final double itemHeight;

  const ListSkeleton({super.key, this.count = 5, this.itemHeight = 80});

  @override
  Widget build(BuildContext context) {
    return ListView.separated(
      padding: const EdgeInsets.all(16),
      itemCount: count,
      separatorBuilder: (_, __) => const SizedBox(height: 12),
      itemBuilder: (_, __) => ShimmerBox(height: itemHeight, radius: 18),
    );
  }
}

class DashboardSkeleton extends StatelessWidget {
  const DashboardSkeleton({super.key});

  @override
  Widget build(BuildContext context) {
    return ListView(
      padding: const EdgeInsets.all(16),
      children: const [
        ShimmerBox(height: 92, radius: 22),
        SizedBox(height: 14),
        ShimmerBox(height: 108, radius: 20),
        SizedBox(height: 14),
        Row(
          children: [
            Expanded(child: ShimmerBox(height: 104, radius: 18)),
            SizedBox(width: 12),
            Expanded(child: ShimmerBox(height: 104, radius: 18)),
          ],
        ),
        SizedBox(height: 12),
        Row(
          children: [
            Expanded(child: ShimmerBox(height: 104, radius: 18)),
            SizedBox(width: 12),
            Expanded(child: ShimmerBox(height: 104, radius: 18)),
          ],
        ),
        SizedBox(height: 16),
        ShimmerBox(height: 132, radius: 18),
      ],
    );
  }
}

class EmptyStateView extends StatelessWidget {
  final IconData icon;
  final String title;
  final String message;
  final String? actionLabel;
  final VoidCallback? onAction;

  const EmptyStateView({
    super.key,
    required this.icon,
    required this.title,
    required this.message,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 68,
              height: 68,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: accent.withValues(alpha: 0.12),
                border: Border.all(color: accent.withValues(alpha: 0.25)),
              ),
              child: Icon(icon, size: 32, color: accent),
            ),
            const SizedBox(height: 16),
            Text(
              title,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 6),
            Text(
              message,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: CampusColors.mutedText(context),
                  ),
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 18),
              SizedBox(
                width: 180,
                child: FilledButton(
                  onPressed: onAction,
                  child: Text(actionLabel!),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class ErrorRetryView extends StatelessWidget {
  final String message;
  final String? detail;
  final VoidCallback onRetry;

  const ErrorRetryView({
    super.key,
    required this.message,
    this.detail,
    required this.onRetry,
  });

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 68,
              height: 68,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: CampusColors.roseDanger.withValues(alpha: 0.12),
                border: Border.all(
                  color: CampusColors.roseDanger.withValues(alpha: 0.3),
                ),
              ),
              child: const Icon(
                Icons.cloud_off_rounded,
                size: 32,
                color: CampusColors.roseDanger,
              ),
            ),
            const SizedBox(height: 16),
            Text(
              'Something went wrong',
              style: Theme.of(context).textTheme.titleMedium?.copyWith(
                    fontWeight: FontWeight.w700,
                  ),
            ),
            const SizedBox(height: 6),
            Text(
              message,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                    color: CampusColors.mutedText(context),
                  ),
            ),
            if (detail != null && detail!.isNotEmpty) ...[
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: CampusColors.cardBg(context),
                  borderRadius: BorderRadius.circular(8),
                  border: Border.all(color: CampusColors.border(context)),
                ),
                child: Text(
                  detail!,
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        fontFamily: 'monospace',
                        color: CampusColors.mutedText(context),
                      ),
                ),
              ),
            ],
            const SizedBox(height: 18),
            SizedBox(
              width: 160,
              child: FilledButton.icon(
                onPressed: onRetry,
                icon: const Icon(Icons.refresh_rounded, size: 18),
                label: const Text('Try Again'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Small formatting helpers safe against malformed ISO strings.
String formatShortTime(String iso) {
  if (iso.length >= 16 && iso.contains('T')) return iso.substring(11, 16);
  if (iso.length >= 5) return iso.substring(0, 5);
  return iso;
}

String formatShortDateTime(String iso) {
  final parsed = DateTime.tryParse(iso)?.toLocal();
  if (parsed == null) {
    return iso.length >= 16
        ? iso.substring(0, 16).replaceFirst('T', ' ')
        : iso;
  }
  const months = <String>[
    'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
  ];
  final hh = parsed.hour.toString().padLeft(2, '0');
  final mm = parsed.minute.toString().padLeft(2, '0');
  return '${parsed.day} ${months[parsed.month - 1]} · $hh:$mm';
}

String formatRelativeTime(String iso) {
  final parsed = DateTime.tryParse(iso)?.toLocal();
  if (parsed == null) return '';
  final diff = DateTime.now().difference(parsed);
  if (diff.inSeconds < 60) return 'Just now';
  if (diff.inMinutes < 60) return '${diff.inMinutes}m ago';
  if (diff.inHours < 24) return '${diff.inHours}h ago';
  if (diff.inDays < 7) return '${diff.inDays}d ago';
  return formatShortDateTime(iso);
}

Color parseHexColor(String hex) {
  final cleaned = hex.replaceFirst('#', '').trim();
  if (cleaned.length == 6) {
    final val = int.tryParse('FF$cleaned', radix: 16);
    if (val != null) return Color(val);
  }
  return CampusColors.tealPrimary;
}
