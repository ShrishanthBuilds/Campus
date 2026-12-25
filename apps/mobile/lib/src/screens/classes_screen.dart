import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/motion_widgets.dart';
import '../ui/page_transitions.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';

class ClassesScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;

  const ClassesScreen({super.key, required this.api, required this.user});

  @override
  State<ClassesScreen> createState() => _ClassesScreenState();
}

class _ClassesScreenState extends State<ClassesScreen> {
  bool _loading = true;
  List<ClassRoom> _classes = <ClassRoom>[];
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
    final res = await widget.api.getClasses();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _classes = res.data ?? <ClassRoom>[];
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  Future<void> _openJoinDialog() async {
    final codeCtrl = TextEditingController();
    String? inlineError;
    bool joining = false;

    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => SafeArea(
          top: false,
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              20,
              4,
              20,
              MediaQuery.of(ctx).viewInsets.bottom + 24,
            ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(
                'Join a Class',
                style: Theme.of(ctx).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 6),
              Text(
                'Enter the invite code shared by your teacher or CR.',
                style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                      color: CampusColors.mutedText(ctx),
                    ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: codeCtrl,
                textCapitalization: TextCapitalization.characters,
                decoration: const InputDecoration(
                  labelText: 'Invite Code',
                  hintText: 'e.g. AB12CD34',
                  prefixIcon: Icon(Icons.vpn_key_outlined),
                ),
              ),
              if (inlineError != null) ...[
                const SizedBox(height: 10),
                Text(
                  inlineError!,
                  style: const TextStyle(color: CampusColors.roseDanger, fontSize: 13),
                ),
              ],
              const SizedBox(height: 16),
              FilledButton(
                onPressed: joining
                    ? null
                    : () async {
                        final code = codeCtrl.text.trim();
                        if (code.length < 4) {
                          setSheetState(() => inlineError = 'Enter a valid invite code.');
                          return;
                        }
                        setSheetState(() {
                          joining = true;
                          inlineError = null;
                        });
                        final res = await widget.api.joinByInviteCode(code);
                        if (!ctx.mounted) return;
                        if (res.ok) {
                          Navigator.pop(ctx);
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Joined class successfully!')),
                            );
                          }
                          _load();
                        } else {
                          setSheetState(() {
                            joining = false;
                            inlineError = res.errorMessage ?? 'Could not join class.';
                          });
                        }
                      },
                child: joining
                    ? const SizedBox(
                        width: 20,
                        height: 20,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Text('Join Class'),
              ),
            ],
          ),
        ),
        ),
      ),
    );
    codeCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    return Scaffold(
      body: _loading
          ? const ListSkeleton(count: 4, itemHeight: 108)
          : _error != null
              ? ErrorRetryView(
                  message: _error!,
                  detail: _errorRef,
                  onRetry: _load,
                )
              : _classes.isEmpty
                  ? EmptyStateView(
                      icon: Icons.groups_outlined,
                      title: 'No classes yet',
                      message:
                          'Join a classroom using an invite code to see messages, notes, and schedules.',
                      actionLabel: 'Join Class',
                      onAction: _openJoinDialog,
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        padding: const EdgeInsets.fromLTRB(16, 12, 16, 92),
                        itemCount: _classes.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 12),
                        itemBuilder: (context, index) {
                          final cls = _classes[index];
                          return FadeSlideIn(
                            index: index,
                            child: Card(
                              child: InkWell(
                                borderRadius: BorderRadius.circular(18),
                                onTap: () {
                                  Navigator.of(context).push(
                                    CardSwingPageRoute<void>(
                                      builder: (_) => ClassRoomDetailScreen(
                                        api: widget.api,
                                        user: widget.user,
                                        classRoom: cls,
                                      ),
                                    ),
                                  );
                                },
                                child: Padding(
                                  padding: const EdgeInsets.all(16),
                                  child: Column(
                                    crossAxisAlignment: CrossAxisAlignment.start,
                                    children: [
                                      Row(
                                        children: [
                                          Container(
                                            width: 44,
                                            height: 44,
                                            decoration: BoxDecoration(
                                              borderRadius: BorderRadius.circular(14),
                                              color: accent.withValues(alpha: 0.14),
                                            ),
                                            child: Icon(Icons.class_rounded, color: accent),
                                          ),
                                          const SizedBox(width: 12),
                                          Expanded(
                                            child: Column(
                                              crossAxisAlignment:
                                                  CrossAxisAlignment.start,
                                              children: [
                                                Text(
                                                  cls.name,
                                                  maxLines: 1,
                                                  overflow: TextOverflow.ellipsis,
                                                  style: Theme.of(context)
                                                      .textTheme
                                                      .titleMedium
                                                      ?.copyWith(
                                                        fontWeight: FontWeight.w700,
                                                      ),
                                                ),
                                                if (cls.semesterName != null &&
                                                    cls.semesterName!.isNotEmpty)
                                                  Text(
                                                    cls.semesterName!,
                                                    style: Theme.of(context)
                                                        .textTheme
                                                        .bodySmall
                                                        ?.copyWith(
                                                          color: CampusColors.mutedText(
                                                              context),
                                                        ),
                                                  ),
                                              ],
                                            ),
                                          ),
                                          const Icon(Icons.chevron_right_rounded),
                                        ],
                                      ),
                                      const SizedBox(height: 12),
                                      Wrap(
                                        spacing: 8,
                                        runSpacing: 6,
                                        children: [
                                          _MiniPill(
                                            icon: Icons.people_outline_rounded,
                                            label: '${cls.studentCount} students',
                                          ),
                                          _MiniPill(
                                            icon: Icons.description_outlined,
                                            label: '${cls.fileCount} notes',
                                          ),
                                          if (cls.inviteCode != null &&
                                              cls.inviteCode!.isNotEmpty &&
                                              cls.canManageClass)
                                            InkWell(
                                              onTap: () {
                                                Clipboard.setData(
                                                  ClipboardData(text: cls.inviteCode!),
                                                );
                                                ScaffoldMessenger.of(context)
                                                    .showSnackBar(
                                                  SnackBar(
                                                    content: Text(
                                                      'Copied invite code ${cls.inviteCode}',
                                                    ),
                                                  ),
                                                );
                                              },
                                              child: _MiniPill(
                                                icon: Icons.copy_rounded,
                                                label: cls.inviteCode!,
                                              ),
                                            ),
                                        ],
                                      ),
                                    ],
                                  ),
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openJoinDialog,
        icon: const Icon(Icons.add_rounded),
        label: const Text('Join Class'),
      ),
    );
  }
}

class _MiniPill extends StatelessWidget {
  final IconData icon;
  final String label;

  const _MiniPill({required this.icon, required this.label});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: CampusColors.accent(context).withValues(alpha: 0.09),
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 13, color: CampusColors.accent(context)),
          const SizedBox(width: 4),
          Flexible(
            child: Text(
              label,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                fontSize: 11.5,
                fontWeight: FontWeight.w600,
                color: CampusColors.mutedText(context),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class ClassRoomDetailScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;
  final ClassRoom classRoom;

  const ClassRoomDetailScreen({
    super.key,
    required this.api,
    required this.user,
    required this.classRoom,
  });

  @override
  State<ClassRoomDetailScreen> createState() => _ClassRoomDetailScreenState();
}

class _ClassRoomDetailScreenState extends State<ClassRoomDetailScreen> {
  final _msgController = TextEditingController();
  bool _loading = true;
  bool _sending = false;
  bool _canSend = true;
  List<ClassMessageItem> _messages = <ClassMessageItem>[];
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _msgController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await widget.api.getClassMessages(widget.classRoom.id);
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok && res.data != null) {
        _messages = res.data!.messages;
        _canSend = res.data!.canSend;
      } else {
        _error = res.errorMessage;
      }
    });
  }

  Future<void> _send() async {
    final text = _msgController.text.trim();
    if (text.isEmpty || _sending) return;
    setState(() => _sending = true);
    final res = await widget.api.sendClassMessage(widget.classRoom.id, text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (res.ok && res.data != null) {
      _msgController.clear();
      setState(() => _messages = [..._messages, res.data!]);
    } else {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res.errorMessage ?? 'Could not send message')),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    return Scaffold(
      appBar: AppBar(
        title: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(widget.classRoom.name, overflow: TextOverflow.ellipsis),
            Text(
              '${widget.classRoom.studentCount} members · Chat',
              style: Theme.of(context).textTheme.labelSmall?.copyWith(
                    color: CampusColors.mutedText(context),
                  ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Refresh messages',
            icon: const Icon(Icons.refresh_rounded),
            onPressed: _load,
          ),
        ],
      ),
      body: Column(
        children: [
          Expanded(
            child: _loading
                ? const ListSkeleton(count: 5, itemHeight: 68)
                : _error != null
                    ? ErrorRetryView(message: _error!, onRetry: _load)
                    : _messages.isEmpty
                        ? const EmptyStateView(
                            icon: Icons.chat_bubble_outline_rounded,
                            title: 'No messages yet',
                            message: 'Start the conversation with your class.',
                          )
                        : RefreshIndicator(
                            onRefresh: _load,
                            child: ListView.builder(
                              padding: const EdgeInsets.all(16),
                              itemCount: _messages.length,
                              itemBuilder: (context, index) {
                                final m = _messages[index];
                                final isMe = m.senderId == widget.user.id;
                                return Align(
                                  alignment: isMe
                                      ? Alignment.centerRight
                                      : Alignment.centerLeft,
                                  child: Container(
                                    margin: const EdgeInsets.only(bottom: 10),
                                    padding: const EdgeInsets.symmetric(
                                      horizontal: 14,
                                      vertical: 10,
                                    ),
                                    constraints: BoxConstraints(
                                      maxWidth:
                                          MediaQuery.of(context).size.width *
                                              0.78,
                                    ),
                                    decoration: BoxDecoration(
                                      color: isMe
                                          ? accent.withValues(alpha: 0.16)
                                          : CampusColors.cardBg(context),
                                      borderRadius: BorderRadius.circular(16),
                                      border: Border.all(
                                        color: isMe
                                            ? accent.withValues(alpha: 0.35)
                                            : CampusColors.border(context),
                                      ),
                                    ),
                                    child: Column(
                                      crossAxisAlignment:
                                          CrossAxisAlignment.start,
                                      children: [
                                        Row(
                                          mainAxisSize: MainAxisSize.min,
                                          children: [
                                            Flexible(
                                              child: Text(
                                                isMe ? 'You' : m.senderName,
                                                maxLines: 1,
                                                overflow: TextOverflow.ellipsis,
                                                style: TextStyle(
                                                  fontSize: 11.5,
                                                  fontWeight: FontWeight.w700,
                                                  color: accent,
                                                ),
                                              ),
                                            ),
                                            const SizedBox(width: 6),
                                            Text(
                                              formatRelativeTime(m.createdAt),
                                              style: TextStyle(
                                                fontSize: 10.5,
                                                color: CampusColors.mutedText(
                                                    context),
                                              ),
                                            ),
                                          ],
                                        ),
                                        const SizedBox(height: 4),
                                        Text(m.body),
                                      ],
                                    ),
                                  ),
                                );
                              },
                            ),
                          ),
          ),
          if (_canSend)
            SafeArea(
              top: false,
              child: Container(
                padding: const EdgeInsets.fromLTRB(12, 8, 12, 10),
                decoration: BoxDecoration(
                  color: CampusColors.cardBg(context),
                  border: Border(
                    top: BorderSide(color: CampusColors.border(context)),
                  ),
                ),
                child: Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _msgController,
                        textInputAction: TextInputAction.send,
                        onSubmitted: (_) => _send(),
                        decoration: const InputDecoration(
                          hintText: 'Message your class…',
                          isDense: true,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    IconButton.filled(
                      onPressed: _sending ? null : _send,
                      icon: _sending
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.send_rounded),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ),
    );
  }
}
