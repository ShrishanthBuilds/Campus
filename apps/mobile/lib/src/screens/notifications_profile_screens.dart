import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/effects_controller.dart';
import '../ui/legal_links.dart';
import '../ui/motion_widgets.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';

class NotificationsScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const NotificationsScreen({super.key, required this.api});

  @override
  State<NotificationsScreen> createState() => _NotificationsScreenState();
}

class _NotificationsScreenState extends State<NotificationsScreen> {
  bool _loading = true;
  List<NotificationItem> _items = <NotificationItem>[];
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
    final res = await widget.api.getNotifications();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok && res.data != null) {
        _items = res.data!.items;
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  Future<void> _markRead(NotificationItem item) async {
    if (!item.isUnread) return;
    final previous = _items;
    setState(() {
      _items = _items
          .map(
            (n) => n.id == item.id
                ? n.copyWith(readAt: DateTime.now().toIso8601String())
                : n,
          )
          .toList();
    });
    final res = await widget.api.markNotificationRead(item.id);
    if (!mounted) return;
    if (!res.ok) {
      setState(() => _items = previous);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res.errorMessage ?? 'Could not mark notification read')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Notifications')),
      body: _loading
          ? const ListSkeleton(count: 5, itemHeight: 78)
          : _error != null
              ? ErrorRetryView(
                  message: _error!,
                  detail: _errorRef,
                  onRetry: _load,
                )
              : _items.isEmpty
                  ? const EmptyStateView(
                      icon: Icons.notifications_none_rounded,
                      title: 'All caught up',
                      message: 'New class updates, events, and assignment alerts will show up here.',
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 10),
                        itemBuilder: (context, index) {
                          final item = _items[index];
                          return FadeSlideIn(
                            index: index,
                            child: Card(
                              child: ListTile(
                                contentPadding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 8,
                                ),
                                leading: Container(
                                  width: 40,
                                  height: 40,
                                  decoration: BoxDecoration(
                                    color: (item.isUnread
                                            ? accent
                                            : CampusColors.mutedText(context))
                                        .withValues(alpha: 0.14),
                                    borderRadius: BorderRadius.circular(12),
                                  ),
                                  child: Icon(
                                    item.isUnread
                                        ? Icons.notifications_active_rounded
                                        : Icons.notifications_none_rounded,
                                    color: item.isUnread
                                        ? accent
                                        : CampusColors.mutedText(context),
                                    size: 20,
                                  ),
                                ),
                                title: Text(
                                  item.title,
                                  style: TextStyle(
                                    fontWeight: item.isUnread
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                  ),
                                ),
                                subtitle: Padding(
                                  padding: const EdgeInsets.only(top: 3),
                                  child: Text(
                                    item.body,
                                    style: TextStyle(
                                      color: CampusColors.mutedText(context),
                                      fontSize: 13,
                                    ),
                                  ),
                                ),
                                trailing: Text(
                                  formatRelativeTime(item.createdAt),
                                  style: Theme.of(context)
                                      .textTheme
                                      .labelSmall
                                      ?.copyWith(
                                        color: CampusColors.mutedText(context),
                                      ),
                                ),
                                onTap: () => _markRead(item),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
    );
  }
}

/// Profile, Appearance, Effects & Server Status screen (keeps class name for existing tests).
class ProfileWhatsAppScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;
  final Future<void> Function()? onLogout;
  final bool showAppBar;

  const ProfileWhatsAppScreen({
    super.key,
    required this.api,
    required this.user,
    this.onLogout,
    this.showAppBar = true,
  });

  @override
  State<ProfileWhatsAppScreen> createState() => _ProfileWhatsAppScreenState();
}

class _ProfileWhatsAppScreenState extends State<ProfileWhatsAppScreen> {
  HealthStatus? _health;
  bool _pinging = false;

  @override
  void initState() {
    super.initState();
    _ping();
  }

  Future<void> _ping() async {
    setState(() => _pinging = true);
    final res = await widget.api.checkHealth();
    if (!mounted) return;
    setState(() {
      _health = res;
      _pinging = false;
    });
  }

  Future<void> _confirmSignOut() async {
    if (widget.onLogout == null) return;
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Sign out of CampusArc?'),
        content: const Text('You can sign back in anytime with your email or Google account.'),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx, false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, true),
            child: const Text('Sign Out'),
          ),
        ],
      ),
    );
    if (ok == true) {
      await widget.onLogout!();
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    final body = ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Row(
              children: [
                Container(
                  width: 58,
                  height: 58,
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
                        fontSize: 20,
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
                        widget.user.name,
                        style: Theme.of(context)
                            .textTheme
                            .titleMedium
                            ?.copyWith(fontWeight: FontWeight.w800),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        widget.user.email,
                        style: TextStyle(
                          fontSize: 13,
                          color: CampusColors.mutedText(context),
                        ),
                      ),
                      const SizedBox(height: 8),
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
        const SizedBox(height: 14),
        // Theme mode selector
        ListenableBuilder(
          listenable: ThemeController.instance,
          builder: (context, _) {
            final themeCtrl = ThemeController.instance;
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Appearance',
                      style: Theme.of(context)
                          .textTheme
                          .titleMedium
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 10),
                    SegmentedButton<ThemeMode>(
                      showSelectedIcon: false,
                      segments: const [
                        ButtonSegment(value: ThemeMode.system, label: Text('System')),
                        ButtonSegment(value: ThemeMode.light, label: Text('Light')),
                        ButtonSegment(value: ThemeMode.dark, label: Text('Dark')),
                      ],
                      selected: <ThemeMode>{themeCtrl.mode},
                      onSelectionChanged: (sel) => themeCtrl.setMode(sel.first),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 14),
        // Motion effects selector
        ListenableBuilder(
          listenable: EffectsController.instance,
          builder: (context, _) {
            final ctrl = EffectsController.instance;
            return Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Effects',
                      style: Theme.of(context)
                          .textTheme
                          .titleMedium
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      ctrl.isAutoDowngraded
                          ? 'Automatically switched to Lite after detecting slow frames.'
                          : 'Choose animation smoothness for cards, transitions, and loaders.',
                      style: Theme.of(context).textTheme.bodySmall?.copyWith(
                            color: CampusColors.mutedText(context),
                          ),
                    ),
                    const SizedBox(height: 12),
                    SegmentedButton<EffectsMode>(
                      showSelectedIcon: false,
                      segments: EffectsMode.values
                          .map(
                            (m) => ButtonSegment<EffectsMode>(
                              value: m,
                              label: Text(m.label),
                            ),
                          )
                          .toList(),
                      selected: <EffectsMode>{ctrl.mode},
                      onSelectionChanged: (sel) => ctrl.setMode(sel.first),
                    ),
                  ],
                ),
              ),
            );
          },
        ),
        const SizedBox(height: 14),
        // Connection status card
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Text(
                      'Server Status',
                      style: Theme.of(context)
                          .textTheme
                          .titleMedium
                          ?.copyWith(fontWeight: FontWeight.w700),
                    ),
                    const Spacer(),
                    IconButton(
                      tooltip: 'Test connection',
                      onPressed: _pinging ? null : _ping,
                      icon: const Icon(Icons.refresh_rounded, size: 20),
                    ),
                  ],
                ),
                Text(
                  widget.api.baseUrl,
                  style: TextStyle(
                    fontSize: 12,
                    fontFamily: 'monospace',
                    color: CampusColors.mutedText(context),
                  ),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Container(
                      width: 9,
                      height: 9,
                      decoration: BoxDecoration(
                        shape: BoxShape.circle,
                        color: _health == null
                            ? CampusColors.amberAccent
                            : _health!.ok
                                ? CampusColors.emeraldOk
                                : CampusColors.roseDanger,
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        _pinging
                            ? 'Checking backend…'
                            : _health?.ok == true
                                ? 'Connected (${_health!.latencyMs}ms) · DB ${_health!.database ?? 'ok'} · AI ${_health!.aiService ?? 'ok'}'
                                : (_health?.message ?? 'Disconnected'),
                        style: const TextStyle(fontSize: 13),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        // Legal & About card
        Card(
          child: Column(
            children: [
              ListTile(
                leading: const Icon(Icons.privacy_tip_outlined),
                title: const Text('Privacy Policy'),
                trailing: const Icon(Icons.open_in_new_rounded, size: 18),
                onTap: () => CampusLegalLinks.open(
                  context,
                  CampusLegalLinks.privacyUrl,
                  label: 'Privacy Policy',
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.description_outlined),
                title: const Text('Terms of Service'),
                trailing: const Icon(Icons.open_in_new_rounded, size: 18),
                onTap: () => CampusLegalLinks.open(
                  context,
                  CampusLegalLinks.termsUrl,
                  label: 'Terms of Service',
                ),
              ),
              const Divider(height: 1),
              ListTile(
                leading: const Icon(Icons.public_rounded),
                title: const Text('CampusArc Web'),
                trailing: const Icon(Icons.open_in_new_rounded, size: 18),
                onTap: () => CampusLegalLinks.open(
                  context,
                  CampusLegalLinks.homeUrl,
                  label: 'CampusArc Web',
                ),
              ),
            ],
          ),
        ),
        if (widget.onLogout != null) ...[
          const SizedBox(height: 20),
          OutlinedButton.icon(
            onPressed: _confirmSignOut,
            icon: const Icon(Icons.logout_rounded, color: CampusColors.roseDanger),
            label: const Text(
              'Sign Out',
              style: TextStyle(color: CampusColors.roseDanger),
            ),
          ),
        ],
        const SizedBox(height: 20),
        Center(
          child: Text(
            'CampusArc v0.3.0',
            style: Theme.of(context).textTheme.labelSmall?.copyWith(
                  color: CampusColors.mutedText(context),
                ),
          ),
        ),
      ],
    );

    if (!widget.showAppBar) return body;
    return Scaffold(
      appBar: AppBar(title: const Text('Profile & Settings')),
      body: body,
    );
  }
}
