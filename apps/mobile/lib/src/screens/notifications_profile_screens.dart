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
        actions: [
          TextButton(
            onPressed: () async {
              await widget.api.markAllNotificationsRead();
              await _load();
            },
            child: const Text('Mark all read'),
          ),
        ],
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
                                  ? TextButton(
                                      onPressed: () async {
                                        await widget.api.markNotificationRead(item.id);
                                        await _load();
                                      },
                                      child: const Text('Read'),
                                    )
                                  : const Icon(Icons.done, size: 18),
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

const List<({String iso, String name, String dial})> _worldCountryCodes = [
  (iso: 'IN', name: 'India', dial: '+91'),
  (iso: 'US', name: 'United States', dial: '+1'),
  (iso: 'GB', name: 'United Kingdom', dial: '+44'),
  (iso: 'CA', name: 'Canada', dial: '+1'),
  (iso: 'AU', name: 'Australia', dial: '+61'),
  (iso: 'AE', name: 'United Arab Emirates', dial: '+971'),
  (iso: 'SG', name: 'Singapore', dial: '+65'),
  (iso: 'DE', name: 'Germany', dial: '+49'),
  (iso: 'FR', name: 'France', dial: '+33'),
  (iso: 'JP', name: 'Japan', dial: '+81'),
  (iso: 'KR', name: 'South Korea', dial: '+82'),
  (iso: 'SA', name: 'Saudi Arabia', dial: '+966'),
  (iso: 'NP', name: 'Nepal', dial: '+977'),
  (iso: 'BD', name: 'Bangladesh', dial: '+880'),
  (iso: 'LK', name: 'Sri Lanka', dial: '+94'),
  (iso: 'MY', name: 'Malaysia', dial: '+60'),
  (iso: 'ID', name: 'Indonesia', dial: '+62'),
  (iso: 'BR', name: 'Brazil', dial: '+55'),
  (iso: 'ZA', name: 'South Africa', dial: '+27'),
  (iso: 'NG', name: 'Nigeria', dial: '+234'),
];

class _ProfileWhatsAppScreenState extends State<ProfileWhatsAppScreen> {
  final _phoneCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  String _selectedDial = '+91';
  String? _linkedPhone;
  String? _statusMessage;
  bool _busy = false;

  String _fullPhoneE164() {
    final raw = _phoneCtrl.text.trim();
    if (raw.startsWith('+')) return raw;
    final digits = raw.replaceAll(RegExp(r'[^0-9]'), '');
    return '$_selectedDial$digits';
  }

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _phoneCtrl.dispose();
    _otpCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final res = await widget.api.getWhatsAppPhone();
    if (!mounted) return;
    setState(() {
      _linkedPhone = res.ok ? res.data : null;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Profile & WhatsApp')),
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
          const SizedBox(height: 12),
          Card(
            child: Padding(
              padding: const EdgeInsets.all(16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text('WhatsApp Linking', style: Theme.of(context).textTheme.titleMedium),
                  const SizedBox(height: 8),
                  Text(
                    _linkedPhone != null
                        ? 'Verified number: $_linkedPhone'
                        : 'No verified WhatsApp number linked yet.',
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      SizedBox(
                        width: 128,
                        child: DropdownButtonFormField<String>(
                          value: _selectedDial,
                          isExpanded: true,
                          decoration: const InputDecoration(
                            labelText: 'Code',
                            border: OutlineInputBorder(),
                          ),
                          items: _worldCountryCodes
                              .map(
                                (c) => DropdownMenuItem<String>(
                                  value: c.dial,
                                  child: Text('${c.iso} ${c.dial}'),
                                ),
                              )
                              .toList(),
                          onChanged: (v) {
                            if (v != null) setState(() => _selectedDial = v);
                          },
                        ),
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: TextField(
                          controller: _phoneCtrl,
                          keyboardType: TextInputType.phone,
                          decoration: const InputDecoration(
                            labelText: 'Phone Number',
                            hintText: '9876543210',
                            border: OutlineInputBorder(),
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  FilledButton(
                    onPressed: _busy
                        ? null
                        : () async {
                            setState(() => _busy = true);
                            final res = await widget.api.requestWhatsAppOtp(_fullPhoneE164());
                            if (!mounted) return;
                            setState(() {
                              _busy = false;
                              _statusMessage =
                                  res.ok ? 'OTP sent! Enter the code below.' : res.errorMessage;
                            });
                          },
                    child: const Text('Send OTP'),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _otpCtrl,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: '6-digit OTP',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 8),
                  OutlinedButton(
                    onPressed: _busy
                        ? null
                        : () async {
                            setState(() => _busy = true);
                            final res = await widget.api.verifyWhatsAppOtp(
                              _fullPhoneE164(),
                              _otpCtrl.text.trim(),
                            );
                            if (!mounted) return;
                            setState(() {
                              _busy = false;
                              _statusMessage =
                                  res.ok ? 'WhatsApp number verified!' : res.errorMessage;
                            });
                            if (res.ok) await _load();
                          },
                    child: const Text('Verify OTP'),
                  ),
                  if (_statusMessage != null) ...[
                    const SizedBox(height: 8),
                    Text(_statusMessage!),
                  ],
                ],
              ),
            ),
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
