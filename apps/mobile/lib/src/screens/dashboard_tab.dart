import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/floating_shapes.dart';
import '../ui/motion_widgets.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';
import '../ui/tilt_card.dart';

class DashboardTab extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;
  final VoidCallback onOpenNotes;
  final VoidCallback onOpenEvents;
  final VoidCallback onOpenTimetable;
  final VoidCallback onOpenNotifications;
  final VoidCallback? onOpenClasses;
  final VoidCallback? onOpenAssignments;

  const DashboardTab({
    super.key,
    required this.api,
    required this.user,
    required this.onOpenNotes,
    required this.onOpenEvents,
    required this.onOpenTimetable,
    required this.onOpenNotifications,
    this.onOpenClasses,
    this.onOpenAssignments,
  });

  @override
  State<DashboardTab> createState() => _DashboardTabState();
}

class _DashboardTabState extends State<DashboardTab> {
  bool _loading = true;
  String? _partialError;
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
    if (!_loading) {
      setState(() => _partialError = null);
    }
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
    final notif = results[3]
        as ApiResponse<({List<NotificationItem> items, int unreadCount})>;

    final failures = <String>[];
    if (!tt.ok && !tt.isUnauthorized) failures.add('Schedule');
    if (!ev.ok && !ev.isUnauthorized) failures.add('Events');
    if (!notes.ok && !notes.isUnauthorized) failures.add('Notes');
    if (!notif.ok && !notif.isUnauthorized) failures.add('Alerts');

    setState(() {
      _nowClasses = tt.ok ? tt.data : null;
      _events = ev.ok ? (ev.data ?? <EventItem>[]) : <EventItem>[];
      _notes = notes.ok
          ? (notes.data ?? <LibraryResource>[]).take(4).toList()
          : <LibraryResource>[];
      _notifications = notif.ok && notif.data != null
          ? notif.data!.items.take(3).toList()
          : <NotificationItem>[];
      _unreadCount =
          notif.ok && notif.data != null ? notif.data!.unreadCount : 0;
      _partialError = failures.isEmpty
          ? null
          : 'Could not refresh: ${failures.join(', ')}. Pull down to retry.';
      _loading = false;
    });
  }

  String _greetingPrefix() {
    final hour = DateTime.now().hour;
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const DashboardSkeleton();

    final accent = CampusColors.accent(context);
    final activeClasses =
        (_nowClasses?.currentClass != null ? 1 : 0) +
            (_nowClasses?.nextClass != null ? 1 : 0);
    final featuredClass = _nowClasses?.currentClass ?? _nowClasses?.nextClass;
    final isCurrent = _nowClasses?.currentClass != null;

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 28),
        children: [
          if (_partialError != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                decoration: BoxDecoration(
                  color: CampusColors.amberAccent.withValues(alpha: 0.14),
                  borderRadius: BorderRadius.circular(14),
                  border: Border.all(
                    color: CampusColors.amberAccent.withValues(alpha: 0.4),
                  ),
                ),
                child: Row(
                  children: [
                    const Icon(Icons.wifi_off_rounded,
                        size: 18, color: Color(0xFFD97706)),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _partialError!,
                        style: const TextStyle(fontSize: 12.5),
                      ),
                    ),
                    TextButton(
                      onPressed: _load,
                      child: const Text('Retry'),
                    ),
                  ],
                ),
              ),
            ),
          // Hero greeting card
          FadeSlideIn(
            index: 0,
            child: Card(
              clipBehavior: Clip.antiAlias,
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(22),
                side: BorderSide(color: CampusColors.border(context)),
              ),
              child: FloatingShapes(
                borderRadius: 22,
                child: Padding(
                  padding: const EdgeInsets.all(18),
                  child: Row(
                    children: [
                      Container(
                        width: 52,
                        height: 52,
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          gradient: LinearGradient(
                            colors: [accent, CampusColors.cyanAccent],
                          ),
                        ),
                        child: Center(
                          child: Text(
                            widget.user.initials,
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w800,
                              fontSize: 18,
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 14),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              _greetingPrefix(),
                              style: Theme.of(context)
                                  .textTheme
                                  .labelMedium
                                  ?.copyWith(
                                    color: CampusColors.mutedText(context),
                                  ),
                            ),
                            const SizedBox(height: 2),
                            Text(
                              'Welcome, ${widget.user.name}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context)
                                  .textTheme
                                  .titleLarge
                                  ?.copyWith(fontWeight: FontWeight.w800),
                            ),
                            const SizedBox(height: 6),
                            RoleBadge(
                              role: widget.user.role,
                              verified: widget.user.isVerifiedTeacher,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 14),
          // Up next compact schedule strip
          FadeSlideIn(
            index: 1,
            child: Card(
              child: InkWell(
                borderRadius: BorderRadius.circular(18),
                onTap: widget.onOpenTimetable,
                child: Padding(
                  padding: const EdgeInsets.all(15),
                  child: Row(
                    children: [
                      Container(
                        width: 44,
                        height: 44,
                        decoration: BoxDecoration(
                          color: (featuredClass != null
                                  ? parseHexColor(featuredClass.subject.hexColor)
                                  : accent)
                              .withValues(alpha: 0.16),
                          borderRadius: BorderRadius.circular(14),
                        ),
                        child: Icon(
                          isCurrent
                              ? Icons.play_circle_fill_rounded
                              : Icons.schedule_rounded,
                          color: featuredClass != null
                              ? parseHexColor(featuredClass.subject.hexColor)
                              : accent,
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isCurrent
                                  ? 'HAPPENING NOW'
                                  : 'UP NEXT IN SCHEDULE',
                              style: TextStyle(
                                fontSize: 10.5,
                                fontWeight: FontWeight.w700,
                                letterSpacing: 0.6,
                                color: accent,
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              featuredClass != null
                                  ? featuredClass.subject.name
                                  : 'No upcoming classes today',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context)
                                  .textTheme
                                  .titleSmall
                                  ?.copyWith(fontWeight: FontWeight.w700),
                            ),
                            if (featuredClass != null)
                              Text(
                                '${formatShortTime(featuredClass.startsAt)} – ${formatShortTime(featuredClass.endsAt)}',
                                style: Theme.of(context)
                                    .textTheme
                                    .bodySmall
                                    ?.copyWith(
                                      color: CampusColors.mutedText(context),
                                    ),
                              ),
                          ],
                        ),
                      ),
                      const Icon(Icons.chevron_right_rounded),
                    ],
                  ),
                ),
              ),
            ),
          ),
          const SizedBox(height: 16),
          // 2x2 Academic overview stats
          Text(
            'Your Academic Statistics',
            style: Theme.of(context).textTheme.titleMedium?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
          ),
          const SizedBox(height: 10),
          GridView.count(
            crossAxisCount: 2,
            crossAxisSpacing: 10,
            mainAxisSpacing: 10,
            childAspectRatio: 1.32,
            shrinkWrap: true,
            physics: const NeverScrollableScrollPhysics(),
            children: [
              _StatTile(
                index: 2,
                value: activeClasses,
                label: 'Live / Upcoming Classes',
                icon: Icons.schedule_rounded,
                tint: CampusColors.isDark(context)
                    ? CampusColors.tealBright
                    : const Color(0xFF0F766E),
                onTap: widget.onOpenTimetable,
              ),
              _StatTile(
                index: 3,
                value: _events.length,
                label: 'Upcoming Events',
                icon: Icons.event_rounded,
                tint: CampusColors.isDark(context)
                    ? const Color(0xFFA5B4FC)
                    : const Color(0xFF4338CA),
                onTap: widget.onOpenEvents,
              ),
              _StatTile(
                index: 4,
                value: _notes.length,
                label: 'Class Notes Available',
                icon: Icons.menu_book_rounded,
                tint: CampusColors.isDark(context)
                    ? const Color(0xFF22D3EE)
                    : const Color(0xFF0E7490),
                onTap: widget.onOpenNotes,
              ),
              _StatTile(
                index: 5,
                value: _unreadCount,
                label: 'Unread Alerts',
                icon: Icons.notifications_active_rounded,
                tint: CampusColors.isDark(context)
                    ? const Color(0xFFFBBF24)
                    : const Color(0xFFB45309),
                onTap: widget.onOpenNotifications,
              ),
            ],
          ),
          const SizedBox(height: 16),
          // Quick actions row
          Row(
            children: [
              if (widget.onOpenClasses != null)
                Expanded(
                  child: _QuickChipButton(
                    icon: Icons.groups_rounded,
                    label: 'Classes',
                    onTap: widget.onOpenClasses!,
                  ),
                ),
              if (widget.onOpenClasses != null &&
                  widget.onOpenAssignments != null)
                const SizedBox(width: 10),
              if (widget.onOpenAssignments != null)
                Expanded(
                  child: _QuickChipButton(
                    icon: Icons.assignment_outlined,
                    label: 'Assignments',
                    onTap: widget.onOpenAssignments!,
                  ),
                ),
            ],
          ),
          if (_events.isNotEmpty) ...[
            const SizedBox(height: 18),
            _SectionHeader(
              title: 'Upcoming Events',
              actionLabel: 'See all',
              onAction: widget.onOpenEvents,
            ),
            const SizedBox(height: 8),
            ..._events.take(2).map(
                  (e) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            color:
                                CampusColors.indigoAccent.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Icon(
                            Icons.event_rounded,
                            color: CampusColors.indigoAccent,
                            size: 20,
                          ),
                        ),
                        title: Text(
                          e.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          '${e.type.toUpperCase()} · ${formatShortDateTime(e.startsAt)}',
                          style: TextStyle(
                            fontSize: 12,
                            color: CampusColors.mutedText(context),
                          ),
                        ),
                        onTap: widget.onOpenEvents,
                      ),
                    ),
                  ),
                ),
          ],
          if (_notes.isNotEmpty) ...[
            const SizedBox(height: 14),
            _SectionHeader(
              title: 'Recent Notes',
              actionLabel: 'Library',
              onAction: widget.onOpenNotes,
            ),
            const SizedBox(height: 8),
            ..._notes.take(2).map(
                  (n) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: Container(
                          width: 40,
                          height: 40,
                          decoration: BoxDecoration(
                            color:
                                CampusColors.cyanAccent.withValues(alpha: 0.14),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: const Icon(
                            Icons.description_outlined,
                            color: CampusColors.cyanAccent,
                            size: 20,
                          ),
                        ),
                        title: Text(
                          n.displayTitle,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        subtitle: Text(
                          '${n.subjectName ?? 'General'} · v${n.version}',
                          style: TextStyle(
                            fontSize: 12,
                            color: CampusColors.mutedText(context),
                          ),
                        ),
                        onTap: widget.onOpenNotes,
                      ),
                    ),
                  ),
                ),
          ],
          if (_notifications.isNotEmpty) ...[
            const SizedBox(height: 14),
            _SectionHeader(
              title: 'Recent Alerts',
              actionLabel: 'Inbox',
              onAction: widget.onOpenNotifications,
            ),
            const SizedBox(height: 8),
            ..._notifications.take(2).map(
                  (n) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: Card(
                      child: ListTile(
                        leading: Icon(
                          n.isUnread
                              ? Icons.mark_email_unread_rounded
                              : Icons.notifications_none_rounded,
                          color: n.isUnread
                              ? accent
                              : CampusColors.mutedText(context),
                        ),
                        title: Text(
                          n.title,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontWeight:
                                n.isUnread ? FontWeight.w700 : FontWeight.w500,
                          ),
                        ),
                        subtitle: Text(
                          n.body,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            fontSize: 12,
                            color: CampusColors.mutedText(context),
                          ),
                        ),
                        onTap: widget.onOpenNotifications,
                      ),
                    ),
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
  final IconData icon;
  final Color tint;
  final VoidCallback onTap;

  const _StatTile({
    required this.index,
    required this.value,
    required this.label,
    required this.icon,
    required this.tint,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return FadeSlideIn(
      index: index,
      child: TiltCard(
        borderRadius: 18,
        maxTiltRadians: 0.06,
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  CountUpText(
                    value: value,
                    style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                          fontWeight: FontWeight.w800,
                          color: tint,
                        ),
                  ),
                  Container(
                    width: 32,
                    height: 32,
                    decoration: BoxDecoration(
                      color: tint.withValues(alpha: 0.14),
                      borderRadius: BorderRadius.circular(10),
                    ),
                    child: Icon(icon, size: 17, color: tint),
                  ),
                ],
              ),
              Text(
                label,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: Theme.of(context).textTheme.bodySmall?.copyWith(
                      fontWeight: FontWeight.w600,
                      color: CampusColors.mutedText(context),
                    ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _QuickChipButton extends StatelessWidget {
  final IconData icon;
  final String label;
  final VoidCallback onTap;

  const _QuickChipButton({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return Card(
      child: InkWell(
        borderRadius: BorderRadius.circular(18),
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 13),
          child: Row(
            mainAxisAlignment: MainAxisAlignment.center,
            children: [
              Icon(icon, size: 19, color: CampusColors.accent(context)),
              const SizedBox(width: 8),
              Flexible(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13.5),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _SectionHeader extends StatelessWidget {
  final String title;
  final String actionLabel;
  final VoidCallback onAction;

  const _SectionHeader({
    required this.title,
    required this.actionLabel,
    required this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          title,
          style: Theme.of(context).textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w700,
              ),
        ),
        TextButton(onPressed: onAction, child: Text(actionLabel)),
      ],
    );
  }
}
