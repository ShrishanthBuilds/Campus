import 'package:flutter/material.dart';

import '../ui/effects_controller.dart';
import '../ui/motion_widgets.dart';

import '../api_client.dart';
import '../models.dart';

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
    final res = await widget.api.getNotifications();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok && res.data != null) {
        _items = res.data!.items;
      } else {
        _error = res.errorMessage;
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Notifications'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _error != null
              ? Center(child: Text(_error!))
              : _items.isEmpty
                  ? const Center(child: Text('No notifications yet.'))
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.builder(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        itemBuilder: (context, index) {
                          final item = _items[index];
                          return Card(
                            child: ListTile(
                              title: Text(item.title),
                              subtitle: Text(item.body),
                              trailing: item.readAt == null
                                  ? const Icon(Icons.circle, size: 10, color: Color(0xFF14B8A6))
                                  : const Icon(Icons.done, size: 18),
                              onTap: () async {
                                if (item.readAt == null) {
                                  await widget.api.markNotificationRead(item.id);
                                  await _load();
                                }
                              },
                            ),
                          );
                        },
                      ),
                    ),
    );
  }
}

class ProfileWhatsAppScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;

  const ProfileWhatsAppScreen({super.key, required this.api, required this.user});

  @override
  State<ProfileWhatsAppScreen> createState() => _ProfileWhatsAppScreenState();
}

class _ProfileWhatsAppScreenState extends State<ProfileWhatsAppScreen> {
  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Profile & Effects')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          Card(
            child: ListTile(
              title: Row(
                children: [
                  Flexible(child: Text(widget.user.name)),
                  if (widget.user.role == 'teacher' && widget.user.isVerifiedTeacher)
                    const Padding(
                      padding: EdgeInsets.only(left: 6),
                      child: Icon(Icons.verified, color: Color(0xFF1D9BF0), size: 18),
                    ),
                ],
              ),
              subtitle: Text(
                widget.user.role == 'teacher'
                    ? '${widget.user.email} · TEACHER (${widget.user.isVerifiedTeacher ? "Verified" : "Not verified"})'
                    : '${widget.user.email} · ${widget.user.role.toUpperCase()}',
              ),
            ),
          ),
          const SizedBox(height: 12),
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
                      Text('Effects', style: Theme.of(context).textTheme.titleMedium),
                      const SizedBox(height: 6),
                      Text(
                        ctrl.isAutoDowngraded
                            ? 'Automatically switched to Lite after detecting slow frames.'
                            : 'Choose visual motion level for 3D tilt, transitions, and AI orb.',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(height: 12),
                      SegmentedButton<EffectsMode>(
                        segments: EffectsMode.values
                            .map(
                              (m) => ButtonSegment<EffectsMode>(
                                value: m,
                                label: Text(m.label),
                              ),
                            )
                            .toList(),
                        selected: <EffectsMode>{ctrl.mode},
                        onSelectionChanged: (sel) {
                          ctrl.setMode(sel.first);
                        },
                      ),
                    ],
                  ),
                ),
              );
            },
          ),
        ],
      ),
    );
  }
}

class ApprovalsScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const ApprovalsScreen({super.key, required this.api});

  @override
  State<ApprovalsScreen> createState() => _ApprovalsScreenState();
}

class _ApprovalsScreenState extends State<ApprovalsScreen> {
  bool _loading = true;
  List<PendingStudentItem> _pending = <PendingStudentItem>[];

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    final res = await widget.api.getPendingStudents();
    if (!mounted) return;
    setState(() {
      _loading = false;
      _pending = res.ok ? (res.data ?? <PendingStudentItem>[]) : <PendingStudentItem>[];
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Student Verifications')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _pending.isEmpty
              ? const Center(child: Text('No pending student verifications.'))
              : ListView.builder(
                  padding: const EdgeInsets.all(16),
                  itemCount: _pending.length,
                  itemBuilder: (context, index) {
                    final item = _pending[index];
                    return FadeSlideIn(
                      index: index,
                      child: Card(
                        child: ListTile(
                          title: Text(item.studentName),
                          subtitle: Text('${item.sectionName} · ${item.rollNumber ?? ''}'),
                          trailing: Row(
                            mainAxisSize: MainAxisSize.min,
                            children: [
                              IconButton(
                                icon: const Icon(Icons.check, color: Colors.teal),
                                onPressed: () async {
                                  await widget.api.decideStudentVerification(
                                    item.enrollmentId,
                                    'approve',
                                  );
                                  await _load();
                                },
                              ),
                              IconButton(
                                icon: const Icon(Icons.close, color: Colors.red),
                                onPressed: () async {
                                  await widget.api.decideStudentVerification(
                                    item.enrollmentId,
                                    'reject',
                                  );
                                  await _load();
                                },
                              ),
                            ],
                          ),
                        ),
                      ),
                    );
                  },
                ),
    );
  }
}
