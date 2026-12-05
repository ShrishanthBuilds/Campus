import 'package:flutter/material.dart';

import '../ui/motion_widgets.dart';

import '../api_client.dart';
import '../models.dart';

class NotesScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const NotesScreen({super.key, required this.api});

  @override
  State<NotesScreen> createState() => _NotesScreenState();
}

class _NotesScreenState extends State<NotesScreen> {
  final TextEditingController _searchController = TextEditingController();
  bool _loading = false;
  List<LibraryResource> _resources = <LibraryResource>[];
  String? _error;

  @override
  void initState() {
    super.initState();
  }

  @override
  void dispose() {
    _searchController.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    final query = _searchController.text.trim();
    if (query.isEmpty) {
      setState(() {
        _loading = false;
        _error = null;
        _resources = <LibraryResource>[];
      });
      return;
    }
    setState(() {
      _loading = true;
      _error = null;
    });
    final res = await widget.api.getLibraryResources(
      query: query,
      bookmarked: false,
    );
    if (!mounted) return;
    setState(() {
      _loading = false;
      if (res.ok) {
        _resources = res.data ?? <LibraryResource>[];
      } else {
        _error = res.errorMessage;
      }
    });
  }

  Future<void> _toggleBookmark(LibraryResource item) async {
    final res = await widget.api.toggleBookmark(item.id, !item.isBookmarked);
    if (res.ok) {
      await _load();
    }
  }

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
          child: TextField(
            controller: _searchController,
            decoration: const InputDecoration(
              hintText: 'Search notes, subject, module...',
              prefixIcon: Icon(Icons.search),
              border: OutlineInputBorder(),
              isDense: true,
            ),
            onChanged: (_) => _load(),
            onSubmitted: (_) => _load(),
          ),
        ),
        const SizedBox(height: 8),
        Expanded(
          child: _searchController.text.trim().isEmpty
              ? const Center(
                  child: Text('Type a keyword above to search notes for your class.'),
                )
              : _loading
                  ? const Center(child: CircularProgressIndicator())
                  : _error != null
                      ? Center(child: Text(_error!))
                      : _resources.isEmpty
                          ? const Center(child: Text('No matching notes found.'))
                      : RefreshIndicator(
                          onRefresh: _load,
                          child: ListView.builder(
                            padding: const EdgeInsets.all(16),
                            itemCount: _resources.length,
                            itemBuilder: (context, index) {
                              final item = _resources[index];
                              return FadeSlideIn(
                                index: index,
                                child: PressScale(
                                  child: Card(
                                    child: ListTile(
                                      title: Text(item.generatedName ?? item.originalName),
                                      subtitle: Text(
                                        '${item.subjectName ?? 'General'} · ${item.category ?? 'notes'} · v${item.version}',
                                      ),
                                      trailing: IconButton(
                                        icon: Icon(
                                          item.isBookmarked ? Icons.bookmark : Icons.bookmark_border,
                                        ),
                                        onPressed: () => _toggleBookmark(item),
                                      ),
                                    ),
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
