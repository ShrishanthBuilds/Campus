import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/motion_widgets.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';

class TimetableScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const TimetableScreen({super.key, required this.api});

  @override
  State<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends State<TimetableScreen> {
  static const _dayShort = <int, String>{
    1: 'Mon',
    2: 'Tue',
    3: 'Wed',
    4: 'Thu',
    5: 'Fri',
    6: 'Sat',
    7: 'Sun',
  };

  static const _dayNames = <int, String>{
    1: 'Monday',
    2: 'Tuesday',
    3: 'Wednesday',
    4: 'Thursday',
    5: 'Friday',
    6: 'Saturday',
    7: 'Sunday',
  };

  bool _loading = true;
  List<TimetableCell> _cells = <TimetableCell>[];
  String? _error;
  String? _errorRef;
  int _selectedDay = 0; // 0 = All days

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _errorRef = null;
    });
    final res = await widget.api.getTimetable();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _cells = res.data ?? <TimetableCell>[];
        final today = DateTime.now().weekday;
        if (_selectedDay == 0 && _cells.any((c) => c.dayOfWeek == today)) {
          _selectedDay = today;
        }
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const ListSkeleton(count: 5, itemHeight: 78);
    if (_error != null) {
      return ErrorRetryView(
        message: _error!,
        detail: _errorRef,
        onRetry: _load,
      );
    }
    if (_cells.isEmpty) {
      return const EmptyStateView(
        icon: Icons.schedule_rounded,
        title: 'No schedule yet',
        message: 'Once your class schedule is added, your weekly periods will appear here.',
      );
    }

    final byDay = <int, List<TimetableCell>>{};
    for (final cell in _cells) {
      byDay.putIfAbsent(cell.dayOfWeek, () => <TimetableCell>[]).add(cell);
    }
    final availableDays = byDay.keys.toList()..sort();
    for (final day in availableDays) {
      byDay[day]!.sort((a, b) => a.startsAt.compareTo(b.startsAt));
    }

    final shownDays = _selectedDay == 0
        ? availableDays
        : (byDay.containsKey(_selectedDay) ? <int>[_selectedDay] : availableDays);
    final accent = CampusColors.accent(context);

    return Column(
      children: [
        // Smooth Day Selector Pills
        SizedBox(
          height: 52,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            children: [
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: const Text('All'),
                  selected: _selectedDay == 0,
                  onSelected: (_) => setState(() => _selectedDay = 0),
                ),
              ),
              ...availableDays.map((day) {
                final selected = _selectedDay == day;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(_dayShort[day] ?? 'D$day'),
                    selected: selected,
                    onSelected: (_) => setState(() => _selectedDay = day),
                  ),
                );
              }),
            ],
          ),
        ),
        Expanded(
          child: RefreshIndicator(
            onRefresh: _load,
            child: AnimatedSwitcher(
              duration: const Duration(milliseconds: 220),
              child: ListView.builder(
                key: ValueKey<int>(_selectedDay),
                padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
                itemCount: shownDays.length,
                itemBuilder: (context, index) {
                  final day = shownDays[index];
                  final items = byDay[day] ?? <TimetableCell>[];
                  final isToday = DateTime.now().weekday == day;

                  return FadeSlideIn(
                    index: index,
                    child: Card(
                      margin: const EdgeInsets.only(bottom: 14),
                      child: Padding(
                        padding: const EdgeInsets.all(14),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    _dayNames[day] ?? 'Day $day',
                                    maxLines: 1,
                                    overflow: TextOverflow.ellipsis,
                                    style: Theme.of(context)
                                        .textTheme
                                        .titleMedium
                                        ?.copyWith(fontWeight: FontWeight.w700),
                                  ),
                                ),
                                if (isToday) ...[
                                  const SizedBox(width: 8),
                                  Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 8,
                                      vertical: 2,
                                    ),
                                    decoration: BoxDecoration(
                                      color: accent.withValues(alpha: 0.14),
                                      borderRadius: BorderRadius.circular(999),
                                    ),
                                    child: Text(
                                      'TODAY',
                                      style: TextStyle(
                                        fontSize: 10,
                                        fontWeight: FontWeight.w700,
                                        color: accent,
                                      ),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                            const SizedBox(height: 10),
                            ...items.map((c) {
                              final color = parseHexColor(c.subject.hexColor);
                              return Padding(
                                padding: const EdgeInsets.only(bottom: 8),
                                child: PressScale(
                                  child: Container(
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 12,
                                      vertical: 11,
                                    ),
                                    decoration: BoxDecoration(
                                      color: color.withValues(alpha: 0.08),
                                      borderRadius: BorderRadius.circular(14),
                                      border: Border.all(
                                        color: color.withValues(alpha: 0.25),
                                      ),
                                    ),
                                    child: Row(
                                      children: [
                                        _ClassTimeRing(
                                          color: color,
                                          startsAt: c.startsAt,
                                          endsAt: c.endsAt,
                                        ),
                                        const SizedBox(width: 12),
                                        Expanded(
                                          child: Column(
                                            crossAxisAlignment:
                                                CrossAxisAlignment.start,
                                            children: [
                                              // Subject name only — never display room numbers
                                              Text(
                                                c.subject.name,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: const TextStyle(
                                                  fontWeight: FontWeight.w700,
                                                  fontSize: 14.5,
                                                ),
                                              ),
                                              const SizedBox(height: 2),
                                              Text(
                                                '${formatShortTime(c.startsAt)} – ${formatShortTime(c.endsAt)}',
                                                style: TextStyle(
                                                  fontSize: 12.5,
                                                  color: CampusColors.mutedText(
                                                      context),
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ),
                              );
                            }),
                          ],
                        ),
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _ClassTimeRing extends StatelessWidget {
  const _ClassTimeRing({
    required this.color,
    required this.startsAt,
    required this.endsAt,
  });

  final Color color;
  final String startsAt;
  final String endsAt;

  double _computeProgress() {
    final start = DateTime.tryParse(startsAt)?.toLocal();
    final end = DateTime.tryParse(endsAt)?.toLocal();
    if (start == null || end == null || !end.isAfter(start)) return 0;
    final now = DateTime.now();
    if (now.isBefore(start) || now.isAfter(end)) return 0;
    return (now.difference(start).inSeconds / end.difference(start).inSeconds)
        .clamp(0.05, 1.0);
  }

  @override
  Widget build(BuildContext context) {
    final progress = _computeProgress();
    return RepaintBoundary(
      child: SizedBox(
        width: 26,
        height: 26,
        child: CustomPaint(
          painter: _ClassTimeRingPainter(color: color, progress: progress),
        ),
      ),
    );
  }
}

class _ClassTimeRingPainter extends CustomPainter {
  const _ClassTimeRingPainter({required this.color, required this.progress});

  final Color color;
  final double progress;

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    canvas.drawCircle(center, 6.5, Paint()..color = color);
    if (progress > 0) {
      final ringPaint = Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.4
        ..strokeCap = StrokeCap.round;
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: 10.5),
        -1.5707963,
        6.2831853 * progress,
        false,
        ringPaint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _ClassTimeRingPainter oldDelegate) {
    return oldDelegate.color != color || oldDelegate.progress != progress;
  }
}
