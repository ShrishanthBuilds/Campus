import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/motion_widgets.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';
import '../ui/tilt_card.dart';

class EventsScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final bool showAppBar;

  const EventsScreen({
    super.key,
    required this.api,
    this.showAppBar = false,
  });

  @override
  State<EventsScreen> createState() => _EventsScreenState();
}

class _EventsScreenState extends State<EventsScreen> {
  static const _filters = <({String value, String label})>[
    (value: '', label: 'All'),
    (value: 'hackathon', label: 'Hackathon'),
    (value: 'workshop', label: 'Workshop'),
    (value: 'exam', label: 'Exam'),
    (value: 'assignment', label: 'Assignment'),
    (value: 'holiday', label: 'Holiday'),
  ];

  String _selectedType = '';
  bool _loading = true;
  List<EventItem> _events = <EventItem>[];
  String? _error;
  String? _errorRef;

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
    final res = await widget.api.getEvents(
      type: _selectedType.isEmpty ? null : _selectedType,
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _events = res.data ?? <EventItem>[];
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  Color _typeColor(String type) {
    return switch (type.toLowerCase()) {
      'hackathon' => CampusColors.indigoAccent,
      'workshop' => CampusColors.cyanAccent,
      'exam' => CampusColors.roseDanger,
      'holiday' => CampusColors.emeraldOk,
      'assignment' => CampusColors.amberAccent,
      _ => CampusColors.tealPrimary,
    };
  }

  @override
  Widget build(BuildContext context) {
    final content = Column(
      children: [
        SizedBox(
          height: 52,
          child: ListView(
            scrollDirection: Axis.horizontal,
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            children: _filters.map((f) {
              return Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(f.label),
                  selected: _selectedType == f.value,
                  onSelected: (_) {
                    setState(() => _selectedType = f.value);
                    _load();
                  },
                ),
              );
            }).toList(),
          ),
        ),
        Expanded(
          child: _loading
              ? const ListSkeleton(count: 4, itemHeight: 92)
              : _error != null
                  ? ErrorRetryView(
                      message: _error!,
                      detail: _errorRef,
                      onRetry: _load,
                    )
                  : _events.isEmpty
                      ? const EmptyStateView(
                          icon: Icons.event_busy_outlined,
                          title: 'No upcoming events',
                          message: 'Check back soon for workshops, exams, and campus activities.',
                        )
                      : RefreshIndicator(
                          onRefresh: _load,
                          child: ListView.separated(
                            padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
                            itemCount: _events.length,
                            separatorBuilder: (_, __) =>
                                const SizedBox(height: 12),
                            itemBuilder: (context, index) {
                              final ev = _events[index];
                              final color = _typeColor(ev.type);
                              return FadeSlideIn(
                                index: index,
                                child: Card(
                                  child: ListTile(
                                    contentPadding: const EdgeInsets.all(14),
                                    leading: Container(
                                      width: 46,
                                      height: 46,
                                      decoration: BoxDecoration(
                                        color: color.withValues(alpha: 0.14),
                                        borderRadius: BorderRadius.circular(14),
                                      ),
                                      child: Icon(Icons.event_rounded,
                                          color: color),
                                    ),
                                    title: Text(
                                      ev.title,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    subtitle: Padding(
                                      padding: const EdgeInsets.only(top: 4),
                                      child: Text(
                                        '${ev.type.toUpperCase()} · ${formatShortDateTime(ev.startsAt)}'
                                        '${ev.location != null && ev.location!.isNotEmpty ? ' · ${ev.location}' : ''}',
                                        style: TextStyle(
                                          fontSize: 12.5,
                                          color:
                                              CampusColors.mutedText(context),
                                        ),
                                      ),
                                    ),
                                    trailing: ev.isPostponed
                                        ? Chip(
                                            label: const Text('Postponed'),
                                            backgroundColor: CampusColors
                                                .amberAccent
                                                .withValues(alpha: 0.18),
                                          )
                                        : null,
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
        ),
      ],
    );

    if (!widget.showAppBar) return content;
    return Scaffold(
      appBar: AppBar(title: const Text('Events')),
      body: content,
    );
  }
}

class CalendarScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const CalendarScreen({super.key, required this.api});

  @override
  State<CalendarScreen> createState() => _CalendarScreenState();
}

class _CalendarScreenState extends State<CalendarScreen> {
  bool _loading = true;
  Map<String, List<EventItem>> _byDate = <String, List<EventItem>>{};
  String? _error;
  String? _errorRef;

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
    final res = await widget.api.getCalendarEvents();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _byDate = res.data ?? <String, List<EventItem>>{};
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final dates = _byDate.keys.toList()..sort();
    return Scaffold(
      appBar: AppBar(title: const Text('Academic Calendar')),
      body: _loading
          ? const ListSkeleton(count: 4, itemHeight: 100)
          : _error != null
              ? ErrorRetryView(
                  message: _error!,
                  detail: _errorRef,
                  onRetry: _load,
                )
              : dates.isEmpty
                  ? const EmptyStateView(
                      icon: Icons.calendar_month_outlined,
                      title: 'No scheduled dates',
                      message: 'Upcoming academic calendar milestones will appear here.',
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: dates.length,
                        itemBuilder: (context, index) {
                          final day = dates[index];
                          final items = _byDate[day] ?? <EventItem>[];
                          return FadeSlideIn(
                            index: index,
                            child: TiltCard(
                              maxTiltRadians: 0.05,
                              margin: const EdgeInsets.only(bottom: 12),
                              child: Padding(
                                padding: const EdgeInsets.all(14),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      day,
                                      style: Theme.of(context)
                                          .textTheme
                                          .titleMedium
                                          ?.copyWith(fontWeight: FontWeight.w700),
                                    ),
                                    const Divider(),
                                    ...items.map(
                                      (e) => ListTile(
                                        dense: true,
                                        contentPadding: EdgeInsets.zero,
                                        title: Text(
                                          e.title,
                                          style: const TextStyle(
                                            fontWeight: FontWeight.w600,
                                          ),
                                        ),
                                        subtitle: Text(e.type.toUpperCase()),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
    );
  }
}
