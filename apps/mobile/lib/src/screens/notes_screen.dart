import 'dart:async';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/motion_widgets.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';

class NotesScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const NotesScreen({super.key, required this.api});

  @override
  State<NotesScreen> createState() => _NotesScreenState();
}

class _NotesScreenState extends State<NotesScreen> {
  final TextEditingController _searchController = TextEditingController();
  Timer? _debounce;
  bool _loading = true;
  bool _onlyBookmarked = false;
  String? _openSubject;
  List<LibraryResource> _resources = <LibraryResource>[];
  String? _error;
  String? _errorRef;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _debounce?.cancel();
    _searchController.dispose();
    super.dispose();
  }

  void _onSearchChanged(String _) {
    _debounce?.cancel();
    _debounce = Timer(const Duration(milliseconds: 280), _load);
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
      _errorRef = null;
    });
    final res = await widget.api.getLibraryResources(
      query: _searchController.text.trim(),
      bookmarked: _onlyBookmarked,
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _resources = res.data ?? <LibraryResource>[];
        if (_resources.isNotEmpty && _openSubject == null) {
          _openSubject = _resources.first.subjectName?.trim().isNotEmpty == true
              ? _resources.first.subjectName!.trim()
              : 'General';
        }
      } else {
        _error = res.errorMessage;
        _errorRef = res.debugRef;
      }
    });
  }

  Future<void> _toggleBookmark(LibraryResource item) async {
    final nextVal = !item.isBookmarked;
    final previous = _resources;
    setState(() {
      _resources = _resources
          .map((r) => r.id == item.id ? r.copyWith(isBookmarked: nextVal) : r)
          .toList();
    });
    final res = await widget.api.toggleBookmark(item.id, nextVal);
    if (!mounted) return;
    if (!res.ok) {
      setState(() => _resources = previous);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(res.errorMessage ?? 'Could not update bookmark')),
      );
    }
  }

  Future<void> _openExternalNote(LibraryResource item) async {
    String raw = '';
    if (item.downloadUrl != null && item.downloadUrl!.isNotEmpty) {
      raw = item.downloadUrl!;
    } else {
      final signed = await widget.api.getSignedFileUrl(item.id, mode: 'attachment');
      if (!mounted) return;
      if (signed.ok && signed.data != null && signed.data!.isNotEmpty) {
        raw = signed.data!;
      } else {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(signed.errorMessage ?? 'Could not prepare download link.')),
        );
        return;
      }
    }
    final uri = Uri.tryParse(raw);
    if (uri == null || (uri.scheme != 'https' && uri.scheme != 'http')) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Invalid file download link.')),
        );
      }
      return;
    }
    try {
      final launched = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!launched && mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('No app found to open this file.')),
        );
      }
    } catch (_) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(content: Text('Unable to open file link.')),
        );
      }
    }
  }

  void _showNoteSheet(LibraryResource item) {
    final accent = CampusColors.accent(context);
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(20, 4, 20, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Container(
                  width: 44,
                  height: 44,
                  decoration: BoxDecoration(
                    color: accent.withValues(alpha: 0.14),
                    borderRadius: BorderRadius.circular(14),
                  ),
                  child: Icon(Icons.description_rounded, color: accent),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        item.displayTitle,
                        maxLines: 2,
                        overflow: TextOverflow.ellipsis,
                        style: Theme.of(ctx).textTheme.titleMedium?.copyWith(
                              fontWeight: FontWeight.w700,
                            ),
                      ),
                      Text(
                        '${item.subjectName ?? 'General'} · v${item.version}',
                        style: TextStyle(
                          fontSize: 12.5,
                          color: CampusColors.mutedText(ctx),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            if (item.summary != null && item.summary!.trim().isNotEmpty) ...[
              const SizedBox(height: 14),
              Text(
                item.summary!,
                style: Theme.of(ctx).textTheme.bodyMedium?.copyWith(
                      color: CampusColors.mutedText(ctx),
                    ),
              ),
            ],
            const SizedBox(height: 18),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: () {
                      Navigator.pop(ctx);
                      _toggleBookmark(item);
                    },
                    icon: Icon(
                      item.isBookmarked
                          ? Icons.bookmark_rounded
                          : Icons.bookmark_border_rounded,
                    ),
                    label: Text(item.isBookmarked ? 'Saved' : 'Bookmark'),
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: FilledButton.icon(
                    onPressed: () {
                      Navigator.pop(ctx);
                      _openExternalNote(item);
                    },
                    icon: const Icon(Icons.download_rounded),
                    label: const Text('Open / Save'),
                  ),
                ),
              ],
            ),
          ],
        ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final grouped = <String, List<LibraryResource>>{};
    for (final item in _resources) {
      final key = (item.subjectName != null && item.subjectName!.trim().isNotEmpty)
          ? item.subjectName!.trim()
          : 'General';
      grouped.putIfAbsent(key, () => <LibraryResource>[]).add(item);
    }
    final subjects = grouped.keys.toList()..sort();
    final accent = CampusColors.accent(context);

    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _searchController,
                  decoration: InputDecoration(
                    hintText: 'Search notes, subject, module…',
                    prefixIcon: const Icon(Icons.search_rounded),
                    isDense: true,
                    suffixIcon: _searchController.text.isEmpty
                        ? null
                        : IconButton(
                            icon: const Icon(Icons.close_rounded, size: 18),
                            onPressed: () {
                              _searchController.clear();
                              _load();
                            },
                          ),
                  ),
                  onChanged: _onSearchChanged,
                  onSubmitted: (_) => _load(),
                ),
              ),
              const SizedBox(width: 8),
              FilterChip(
                selected: _onlyBookmarked,
                label: const Icon(Icons.bookmark_rounded, size: 18),
                tooltip: 'Saved notes only',
                onSelected: (v) {
                  setState(() => _onlyBookmarked = v);
                  _load();
                },
              ),
            ],
          ),
        ),
        Expanded(
          child: _loading
              ? const ListSkeleton(count: 5, itemHeight: 74)
              : _error != null
                  ? ErrorRetryView(
                      message: _error!,
                      detail: _errorRef,
                      onRetry: _load,
                    )
                  : subjects.isEmpty
                      ? EmptyStateView(
                          icon: Icons.menu_book_outlined,
                          title: _onlyBookmarked
                              ? 'No saved notes'
                              : 'No notes available',
                          message: _onlyBookmarked
                              ? 'Bookmark any note to keep it handy offline in this list.'
                              : 'Notes uploaded for your classes will appear here grouped by subject.',
                        )
                      : RefreshIndicator(
                          onRefresh: _load,
                          child: ListView.builder(
                            padding: const EdgeInsets.fromLTRB(16, 6, 16, 28),
                            itemCount: subjects.length,
                            itemBuilder: (context, index) {
                              final subject = subjects[index];
                              final items = grouped[subject]!;
                              final expanded = _openSubject == subject;

                              return FadeSlideIn(
                                index: index,
                                child: Card(
                                  margin: const EdgeInsets.only(bottom: 12),
                                  clipBehavior: Clip.antiAlias,
                                  child: Column(
                                    children: [
                                      InkWell(
                                        onTap: () {
                                          setState(() {
                                            _openSubject =
                                                expanded ? null : subject;
                                          });
                                        },
                                        child: Padding(
                                          padding: const EdgeInsets.symmetric(
                                            horizontal: 16,
                                            vertical: 14,
                                          ),
                                          child: Row(
                                            children: [
                                              Container(
                                                width: 10,
                                                height: 10,
                                                decoration: BoxDecoration(
                                                  shape: BoxShape.circle,
                                                  color: accent,
                                                ),
                                              ),
                                              const SizedBox(width: 12),
                                              Expanded(
                                                child: Text(
                                                  subject,
                                                  style: Theme.of(context)
                                                      .textTheme
                                                      .titleSmall
                                                      ?.copyWith(
                                                        fontWeight:
                                                            FontWeight.w700,
                                                      ),
                                                ),
                                              ),
                                              Container(
                                                padding:
                                                    const EdgeInsets.symmetric(
                                                  horizontal: 8,
                                                  vertical: 2,
                                                ),
                                                decoration: BoxDecoration(
                                                  color: accent.withValues(
                                                      alpha: 0.12),
                                                  borderRadius:
                                                      BorderRadius.circular(999),
                                                ),
                                                child: Text(
                                                  '${items.length}',
                                                  style: TextStyle(
                                                    fontSize: 11.5,
                                                    fontWeight: FontWeight.w700,
                                                    color: accent,
                                                  ),
                                                ),
                                              ),
                                              const SizedBox(width: 6),
                                              AnimatedRotation(
                                                turns: expanded ? 0.5 : 0.0,
                                                duration: const Duration(
                                                    milliseconds: 200),
                                                child: const Icon(
                                                  Icons.expand_more_rounded,
                                                ),
                                              ),
                                            ],
                                          ),
                                        ),
                                      ),
                                      AnimatedCrossFade(
                                        firstChild: const SizedBox.shrink(),
                                        secondChild: Column(
                                          children: [
                                            const Divider(height: 1),
                                            ...items.map(
                                              (item) => ListTile(
                                                leading: const Icon(
                                                  Icons.insert_drive_file_outlined,
                                                  size: 20,
                                                ),
                                                title: Text(
                                                  item.displayTitle,
                                                  maxLines: 1,
                                                  overflow: TextOverflow.ellipsis,
                                                  style: const TextStyle(
                                                    fontWeight: FontWeight.w600,
                                                    fontSize: 14,
                                                  ),
                                                ),
                                                subtitle: Text(
                                                  '${item.moduleName ?? item.category ?? 'notes'} · v${item.version}',
                                                  style: TextStyle(
                                                    fontSize: 12,
                                                    color:
                                                        CampusColors.mutedText(
                                                            context),
                                                  ),
                                                ),
                                                trailing: Row(
                                                  mainAxisSize: MainAxisSize.min,
                                                  children: [
                                                    IconButton(
                                                      tooltip: 'Download',
                                                      icon: const Icon(
                                                        Icons.download_rounded,
                                                        size: 20,
                                                      ),
                                                      onPressed: () =>
                                                          _openExternalNote(item),
                                                    ),
                                                    IconButton(
                                                      tooltip: 'Bookmark',
                                                      icon: Icon(
                                                        item.isBookmarked
                                                            ? Icons.bookmark_rounded
                                                            : Icons
                                                                .bookmark_border_rounded,
                                                        color: item.isBookmarked
                                                            ? accent
                                                            : null,
                                                        size: 20,
                                                      ),
                                                      onPressed: () =>
                                                          _toggleBookmark(item),
                                                    ),
                                                  ],
                                                ),
                                                onTap: () => _showNoteSheet(item),
                                              ),
                                            ),
                                          ],
                                        ),
                                        crossFadeState: expanded
                                            ? CrossFadeState.showSecond
                                            : CrossFadeState.showFirst,
                                        duration:
                                            const Duration(milliseconds: 220),
                                      ),
                                    ],
                                  ),
                                ),
                              );
                            },
                          ),
                        ),
        ),
      ],
    );
  }
}
