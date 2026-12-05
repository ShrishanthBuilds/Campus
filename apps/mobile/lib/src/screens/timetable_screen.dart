import 'package:flutter/material.dart';

import '../ui/motion_widgets.dart';

import '../api_client.dart';
import '../models.dart';

class TimetableScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const TimetableScreen({super.key, required this.api});

  @override
  State<TimetableScreen> createState() => _TimetableScreenState();
}

class _TimetableScreenState extends State<TimetableScreen> {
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

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await widget.api.getTimetable();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _cells = res.data ?? <TimetableCell>[];
      } else {
        _error = res.errorMessage;
      }
    });
  }

  Color _parseColor(String hex) {
    final cleaned = hex.replaceFirst('#', '');
    if (cleaned.length == 6) {
      return Color(int.parse('FF$cleaned', radix: 16));
    }
    return const Color(0xFF0D9488);
  }

  String _hhmm(String iso) => iso.length >= 16 ? iso.substring(11, 16) : iso;

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!));
    if (_cells.isEmpty) return const Center(child: Text('No timetable entries found.'));

    final byDay = <int, List<TimetableCell>>{};
    for (final cell in _cells) {
      byDay.putIfAbsent(cell.dayOfWeek, () => <TimetableCell>[]).add(cell);
    }
    final days = byDay.keys.toList()..sort();

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.all(16),
        itemCount: days.length,
        itemBuilder: (context, index) {
          final day = days[index];
          final items = byDay[day]!;
          return Card(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    _dayNames[day] ?? 'Day $day',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const Divider(),
                  ...items.map(
                    (c) => PressScale(
                      child: ListTile(
                        dense: true,
                        contentPadding: EdgeInsets.zero,
                        leading: _ClassTimeRing(
                          color: _parseColor(c.subject.hexColor),
                          startsAt: c.startsAt,
                          endsAt: c.endsAt,
                        ),
                        // Subject name only — never display room numbers (AGENTS.md §8)
                        title: Text(c.subject.name),
                        subtitle: Text('${_hhmm(c.startsAt)} – ${_hhmm(c.endsAt)}'),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          );
        },
      ),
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
        width: 24,
        height: 24,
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
    final dotPaint = Paint()..color = color;
    canvas.drawCircle(center, 6, dotPaint);
    if (progress > 0) {
      final ringPaint = Paint()
        ..color = color
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2.2
        ..strokeCap = StrokeCap.round;
      canvas.drawArc(
        Rect.fromCircle(center: center, radius: 10),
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
