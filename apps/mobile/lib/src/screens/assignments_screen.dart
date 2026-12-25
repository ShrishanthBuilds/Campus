import 'package:flutter/material.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/motion_widgets.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';

class AssignmentsScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;

  const AssignmentsScreen({
    super.key,
    required this.api,
    required this.user,
  });

  @override
  State<AssignmentsScreen> createState() => _AssignmentsScreenState();
}

class _AssignmentsScreenState extends State<AssignmentsScreen> {
  bool _loading = true;
  List<AssignmentItem> _items = <AssignmentItem>[];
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
    final res = await widget.api.getAssignments();
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _items = res.data ?? <AssignmentItem>[];
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  Future<void> _openSubmitSheet(AssignmentItem item) async {
    final textCtrl = TextEditingController();
    bool submitting = false;
    String? error;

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
                item.title,
                style: Theme.of(ctx).textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w700,
                    ),
              ),
              const SizedBox(height: 6),
              Text(
                'Add your submission notes or link.',
                style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                      color: CampusColors.mutedText(ctx),
                    ),
              ),
              const SizedBox(height: 14),
              TextField(
                controller: textCtrl,
                maxLines: 3,
                decoration: const InputDecoration(
                  labelText: 'Submission response',
                  hintText: 'Write your answer or paste link…',
                ),
              ),
              if (error != null) ...[
                const SizedBox(height: 8),
                Text(
                  error!,
                  style: const TextStyle(color: CampusColors.roseDanger, fontSize: 13),
                ),
              ],
              const SizedBox(height: 14),
              FilledButton(
                onPressed: submitting
                    ? null
                    : () async {
                        final content = textCtrl.text.trim();
                        if (content.isEmpty) {
                          setSheetState(() => error = 'Enter your submission text.');
                          return;
                        }
                        setSheetState(() {
                          submitting = true;
                          error = null;
                        });
                        final res = await widget.api.submitAssignment(
                          item.id,
                          content: content,
                        );
                        if (!ctx.mounted) return;
                        if (res.ok) {
                          Navigator.pop(ctx);
                          if (mounted) {
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text('Assignment submitted!')),
                            );
                          }
                          _load();
                        } else {
                          setSheetState(() {
                            submitting = false;
                            error = res.errorMessage ?? 'Submission failed.';
                          });
                        }
                      },
                child: Text(submitting ? 'Submitting…' : 'Submit Assignment'),
              ),
            ],
          ),
        ),
        ),
      ),
    );
    textCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    return Scaffold(
      appBar: AppBar(title: const Text('Assignments')),
      body: _loading
          ? const ListSkeleton(count: 4, itemHeight: 100)
          : _error != null
              ? ErrorRetryView(
                  message: _error!,
                  detail: _errorRef,
                  onRetry: _load,
                )
              : _items.isEmpty
                  ? const EmptyStateView(
                      icon: Icons.assignment_outlined,
                      title: 'No assignments yet',
                      message: 'New assignments published by your teachers will appear here.',
                    )
                  : RefreshIndicator(
                      onRefresh: _load,
                      child: ListView.separated(
                        padding: const EdgeInsets.all(16),
                        itemCount: _items.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 12),
                        itemBuilder: (context, index) {
                          final a = _items[index];
                          return FadeSlideIn(
                            index: index,
                            child: Card(
                              child: Padding(
                                padding: const EdgeInsets.all(16),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      children: [
                                        Expanded(
                                          child: Text(
                                            a.title,
                                            style: Theme.of(context)
                                                .textTheme
                                                .titleMedium
                                                ?.copyWith(
                                                  fontWeight: FontWeight.w700,
                                                ),
                                          ),
                                        ),
                                        if (widget.user.isStaff && a.totalStudents > 0)
                                          Chip(
                                            label: Text(
                                              '${a.submissionCount}/${a.totalStudents}',
                                            ),
                                          )
                                        else if (a.submitted)
                                          const Icon(
                                            Icons.check_circle_rounded,
                                            color: CampusColors.emeraldOk,
                                          ),
                                      ],
                                    ),
                                    if (a.subjectName != null &&
                                        a.subjectName!.isNotEmpty) ...[
                                      const SizedBox(height: 4),
                                      Text(
                                        a.subjectName!,
                                        style: TextStyle(
                                          fontSize: 12.5,
                                          fontWeight: FontWeight.w600,
                                          color: accent,
                                        ),
                                      ),
                                    ],
                                    if (a.description != null &&
                                        a.description!.isNotEmpty) ...[
                                      const SizedBox(height: 6),
                                      Text(
                                        a.description!,
                                        maxLines: 3,
                                        overflow: TextOverflow.ellipsis,
                                        style: TextStyle(
                                          color: CampusColors.mutedText(context),
                                        ),
                                      ),
                                    ],
                                    const SizedBox(height: 10),
                                    Row(
                                      mainAxisAlignment:
                                          MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text(
                                          a.dueAt != null
                                              ? 'Due ${formatShortDateTime(a.dueAt!)}'
                                              : 'No due date',
                                          style: Theme.of(context)
                                              .textTheme
                                              .labelSmall
                                              ?.copyWith(
                                                color: CampusColors.mutedText(
                                                    context),
                                              ),
                                        ),
                                        if (!widget.user.isStaff && !a.submitted)
                                          TextButton.icon(
                                            onPressed: () => _openSubmitSheet(a),
                                            icon: const Icon(
                                                Icons.upload_rounded,
                                                size: 16),
                                            label: const Text('Submit'),
                                          ),
                                      ],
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
