import 'package:flutter/material.dart';

import '../api_client.dart';
import '../ui/ai_orb.dart';
import '../ui/motion_widgets.dart';

class AssistantScreen extends StatefulWidget {
  final SmartCampusApiClient api;

  const AssistantScreen({super.key, required this.api});

  @override
  State<AssistantScreen> createState() => _AssistantScreenState();
}

class _AssistantScreenState extends State<AssistantScreen> {
  final _ctrl = TextEditingController();
  final List<({String role, String text})> _turns = <({String role, String text})>[];
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    final msg = _ctrl.text.trim();
    if (msg.isEmpty || _sending) return;
    _ctrl.clear();
    setState(() {
      _error = null;
      _sending = true;
      _turns.add((role: 'user', text: msg));
    });
    final res = await widget.api.askAssistant(msg);
    if (!mounted) return;
    setState(() {
      _sending = false;
      if (res.ok && res.data != null) {
        _turns.add((role: 'assistant', text: res.data!));
      } else {
        _error = res.errorMessage ?? 'Assistant request failed';
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            AiOrbWidget(thinking: _sending, size: 32),
            const SizedBox(width: 8),
            const Text('SmartCampus AI Bot'),
          ],
        ),
      ),
      body: Column(
        children: [
          Expanded(
            child: _turns.isEmpty
                ? Center(
                    child: Padding(
                      padding: const EdgeInsets.all(24),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          AiOrbWidget(thinking: _sending, size: 72),
                          const SizedBox(height: 12),
                          const Text(
                            'Ask about your notes, upcoming classes, campus events, or schedule a reminder.',
                            textAlign: TextAlign.center,
                          ),
                        ],
                      ),
                    ),
                  )
                : ListView.builder(
                    padding: const EdgeInsets.all(16),
                    itemCount: _turns.length,
                    itemBuilder: (context, index) {
                      final turn = _turns[index];
                      final isUser = turn.role == 'user';
                      return FadeSlideIn(
                        index: index,
                        child: Align(
                          alignment: isUser ? Alignment.centerRight : Alignment.centerLeft,
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.all(12),
                            constraints: const BoxConstraints(maxWidth: 320),
                            decoration: BoxDecoration(
                              color: isUser
                                  ? Theme.of(context).colorScheme.primaryContainer
                                  : Theme.of(context).colorScheme.surfaceContainerHighest,
                              borderRadius: BorderRadius.circular(12),
                            ),
                            child: Text(turn.text),
                          ),
                        ),
                      );
                    },
                  ),
          ),
          if (_error != null)
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
              child: Text(
                _error!,
                style: TextStyle(color: Theme.of(context).colorScheme.error),
              ),
            ),
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.all(12),
              child: Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _ctrl,
                      onSubmitted: (_) => _send(),
                      decoration: const InputDecoration(
                        hintText: 'Ask SmartCampus AI...',
                        border: OutlineInputBorder(),
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  FilledButton(
                    onPressed: _sending ? null : _send,
                    child: _sending
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('Send'),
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
