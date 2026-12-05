import 'package:flutter/material.dart';
import 'package:flutter/scheduler.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

enum EffectsMode {
  auto('auto', 'Auto'),
  full('full', 'Full'),
  lite('lite', 'Lite');

  const EffectsMode(this.storageValue, this.label);

  final String storageValue;
  final String label;

  static EffectsMode fromString(String? raw) {
    for (final value in EffectsMode.values) {
      if (value.storageValue == raw) {
        return value;
      }
    }
    return EffectsMode.auto;
  }
}

class EffectsController extends ChangeNotifier {
  EffectsController._();

  static const String _storageKey = 'smartcampus_effects_mode';
  static final EffectsController instance = EffectsController._();

  static const FlutterSecureStorage _storage = FlutterSecureStorage();

  EffectsMode _mode = EffectsMode.auto;
  bool _autoDowngraded = false;
  bool _initialized = false;

  EffectsMode get mode => _mode;
  bool get isAutoDowngraded => _autoDowngraded;
  bool get isInitialized => _initialized;

  Future<void> init() async {
    if (_initialized) return;
    _initialized = true;
    try {
      final raw = await _storage.read(key: _storageKey);
      if (raw != null) {
        _mode = EffectsMode.fromString(raw);
        notifyListeners();
      }
    } catch (_) {
      // Ignore storage failures on headless/test platforms.
    }
  }

  Future<void> setMode(EffectsMode nextMode, {bool persist = true}) async {
    final changed = _mode != nextMode || _autoDowngraded;
    _mode = nextMode;
    _autoDowngraded = false;
    if (changed) {
      notifyListeners();
    }
    if (persist) {
      try {
        await _storage.write(key: _storageKey, value: nextMode.storageValue);
      } catch (_) {
        // Ignore storage errors in tests/unsupported environments.
      }
    }
  }

  void triggerAutoDowngrade() {
    if (_mode == EffectsMode.lite && _autoDowngraded) return;
    _mode = EffectsMode.lite;
    _autoDowngraded = true;
    notifyListeners();
  }

  void resetForTest() {
    _mode = EffectsMode.auto;
    _autoDowngraded = false;
    _initialized = false;
    notifyListeners();
  }

  bool shouldAnimate(BuildContext context) {
    if (MediaQuery.maybeDisableAnimationsOf(context) ?? false) {
      return false;
    }
    if (_mode == EffectsMode.lite) {
      return false;
    }
    return true;
  }
}

class EffectsWatchdog {
  EffectsWatchdog({
    this.onDowngraded,
    this.slowFrameThresholdMs = 20,
    this.slowRatioThreshold = 0.20,
    this.windowDuration = const Duration(seconds: 3),
    this.minSamples = 15,
  });

  final VoidCallback? onDowngraded;
  final int slowFrameThresholdMs;
  final double slowRatioThreshold;
  final Duration windowDuration;
  final int minSamples;

  bool _attached = false;
  DateTime? _windowStart;
  int _totalFrames = 0;
  int _slowFrames = 0;

  void start() {
    if (_attached) return;
    _attached = true;
    _windowStart = DateTime.now();
    _totalFrames = 0;
    _slowFrames = 0;
    SchedulerBinding.instance.addTimingsCallback(_handleTimings);
  }

  void stop() {
    if (!_attached) return;
    _attached = false;
    SchedulerBinding.instance.removeTimingsCallback(_handleTimings);
  }

  void _handleTimings(List<FrameTiming> timings) {
    if (!_attached) return;
    if (EffectsController.instance.mode == EffectsMode.lite) {
      stop();
      return;
    }

    for (final timing in timings) {
      _totalFrames += 1;
      if (timing.totalSpan.inMilliseconds > slowFrameThresholdMs) {
        _slowFrames += 1;
      }
    }

    final start = _windowStart ?? DateTime.now();
    final elapsed = DateTime.now().difference(start);
    if (elapsed >= windowDuration) {
      if (_totalFrames >= minSamples &&
          (_slowFrames / _totalFrames) > slowRatioThreshold) {
        EffectsController.instance.triggerAutoDowngrade();
        stop();
        onDowngraded?.call();
        return;
      }
      _windowStart = DateTime.now();
      _totalFrames = 0;
      _slowFrames = 0;
    }
  }
}
