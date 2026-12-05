import 'package:flutter/material.dart';

import '../ui/floating_shapes.dart';
import '../ui/motion_widgets.dart';
import '../ui/tilt_card.dart';

import '../api_client.dart';
import '../models.dart';

class DashboardTab extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;
  final VoidCallback onOpenNotes;
  final VoidCallback onOpenEvents;
  final VoidCallback onOpenTimetable;
  final VoidCallback onOpenNotifications;

  const DashboardTab({
    super.key,
    required this.api,
    required this.user,
    required this.onOpenNotes,
    required this.onOpenEvents,
    required this.onOpenTimetable,
    required this.onOpenNotifications,
  });

  @override
  State<DashboardTab> createState() => _DashboardTabState();
}

class _DashboardTabState extends State<DashboardTab> {
  bool _loading = true;
  CurrentNextClasses? _nowClasses;
  List<EventItem> _events = <EventItem>[];
  List<LibraryResource> _notes = <LibraryResource>[];
  List<NotificationItem> _notifications = <NotificationItem>[];
  int _unreadCount = 0;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final results = await Future.wait<dynamic>(<Future<dynamic>>[
      widget.api.getCurrentAndNextClass(),
      widget.api.getEvents(limit: 4),
      widget.api.getRelevantResources(),
      widget.api.getNotifications(),
    ]);

    if (!mounted) return;
    final tt = results[0] as ApiResponse<CurrentNextClasses>;
    final ev = results[1] as ApiResponse<List<EventItem>>;
    final notes = results[2] as ApiResponse<List<LibraryResource>>;
    final notif = results[3] as ApiResponse<({List<NotificationItem> items, int unreadCount})>;

    setState(() {
      _nowClasses = tt.ok ? tt.data : null;
      _events = ev.ok ? (ev.data ?? <EventItem>[]) : <EventItem>[];
      _notes = notes.ok ? (notes.data ?? <LibraryResource>[]).take(4).toList() : <LibraryResource>[];
      _notifications = notif.ok && notif.data != null
          ? notif.data!.items.take(4).toList()
          : <NotificationItem>[];
      _unreadCount = notif.ok && notif.data != null ? notif.data!.unreadCount : 0;
      _loading = false;
    });
  }

  String _hhmm(String iso) => iso.length >= 16 ? iso.substring(11, 16) : iso;

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Center(child: CircularProgressIndicator());
    }

    final isStudent = widget.user.role == 'student' || widget.user.role == 'cr';
    final activeClasses =
        (_nowClasses?.currentClass != null ? 1 : 0) + (_nowClasses?.nextClass != null ? 1 : 0);

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          FadeSlideIn(
            index: 0,
            child: Card(
              clipBehavior: Clip.antiAlias,
              child: FloatingShapes(
                borderRadius: 12,
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Welcome, ${widget.user.name}',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 2),
                      Text(
                        '${widget.user.email} · ${widget.user.role.toUpperCase()}',
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 12),
          if (isStudent) ...[
            FadeSlideIn(
              index: 1,
              child: Text(
                'Your Academic Statistics',
                style: Theme.of(context).textTheme.titleMedium,
              ),
            ),
            const SizedBox(height: 8),
            GridView.count(
              crossAxisCount: 2,
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
              childAspectRatio: 1.45,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              children: [
                _StatTile(
                  index: 1,
                  value: activeClasses,
                  label: 'Live / Upcoming Classes',
                  onTap: widget.onOpenTimetable,
                ),
                _StatTile(
                  index: 2,
                  value: _events.length,
                  label: 'Upcoming Events',
                  onTap: widget.onOpenEvents,
                ),
                _StatTile(
                  index: 3,
                  value: _notes.length,
                  label: 'Class Notes Available',
                  onTap: widget.onOpenNotes,
                ),
                _StatTile(
                  index: 4,
                  value: _unreadCount,
                  label: 'Unread Alerts',
                  onTap: widget.onOpenNotifications,
                ),
              ],
            ),
          ] else ...[
            _SectionCard(
            title: 'Current & Next Class',
            actionLabel: 'Timetable',
            onAction: widget.onOpenTimetable,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  _nowClasses?.currentClass != null
                      ? 'Now: ${_nowClasses!.currentClass!.subject.name} (${_hhmm(_nowClasses!.currentClass!.startsAt)} - ${_hhmm(_nowClasses!.currentClass!.endsAt)})'
                      : 'Now: No active class',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
                const SizedBox(height: 6),
                Text(
                  _nowClasses?.nextClass != null
                      ? 'Next: ${_nowClasses!.nextClass!.subject.name} (${_hhmm(_nowClasses!.nextClass!.startsAt)} - ${_hhmm(_nowClasses!.nextClass!.endsAt)})'
                      : 'Next: No upcoming class today',
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
          _SectionCard(
            title: 'Upcoming Events',
            actionLabel: 'All events',
            onAction: widget.onOpenEvents,
            child: _events.isEmpty
                ? const Text('No active upcoming events.')
                : Column(
                    children: _events
                        .map(
                          (e) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(e.title),
                            subtitle: Text('${e.type} · ${e.startsAt.substring(0, 16).replaceFirst('T', ' ')}'),
                          ),
                        )
                        .toList(),
                  ),
          ),
          const SizedBox(height: 12),
          _SectionCard(
            index: 2,
            title: 'Relevant Notes',
            actionLabel: 'Library',
            onAction: widget.onOpenNotes,
            child: _notes.isEmpty
                ? const Text('No accepted notes yet.')
                : Column(
                    children: _notes
                        .map(
                          (n) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(n.generatedName ?? n.originalName),
                            subtitle: Text('${n.subjectName ?? 'General'} · ${n.category ?? 'notes'}'),
                          ),
                        )
                        .toList(),
                  ),
          ),
          const SizedBox(height: 12),
          _SectionCard(
            index: 3,
            title: 'Recent Notifications',
            actionLabel: 'Inbox',
            onAction: widget.onOpenNotifications,
            child: _notifications.isEmpty
                ? const Text('All caught up.')
                : Column(
                    children: _notifications
                        .map(
                          (n) => ListTile(
                            dense: true,
                            contentPadding: EdgeInsets.zero,
                            title: Text(n.title),
                            subtitle: Text(n.body),
                          ),
                        )
                        .toList(),
                  ),
          ),
          ],
        ],
      ),
    );
  }
}

class _StatTile extends StatelessWidget {
  final int index;
  final int value;
  final String label;
  final VoidCallback onTap;

  const _StatTile({
    required this.index,
    required this.value,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return FadeSlideIn(
      index: index,
      child: TiltCard(
        maxTiltRadians: 0.08,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              CountUpText(
                value: value,
                style: theme.textTheme.headlineSmall?.copyWith(
                  fontWeight: FontWeight.bold,
                  color: theme.colorScheme.primary,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: theme.textTheme.bodySmall,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SectionCard extends StatelessWidget {
  final String title;
  final String actionLabel;
  final VoidCallback onAction;
  final Widget child;
  final int index;

  const _SectionCard({
    required this.title,
    required this.actionLabel,
    required this.onAction,
    required this.child,
    this.index = 1,
  });

  @override
  Widget build(BuildContext context) {
    return FadeSlideIn(
      index: index,
      child: TiltCard(
        maxTiltRadians: 0.08,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(title, style: Theme.of(context).textTheme.titleMedium),
                  TextButton(onPressed: onAction, child: Text(actionLabel)),
                ],
              ),
              const SizedBox(height: 6),
              child,
            ],
          ),
        ),
      ),
    );
  }
}
