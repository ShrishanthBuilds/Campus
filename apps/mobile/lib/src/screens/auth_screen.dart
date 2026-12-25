import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../api_client.dart';
import '../models.dart';
import '../ui/effects_controller.dart';
import '../ui/legal_links.dart';
import '../ui/state_views.dart';
import '../ui/theme.dart';

enum _AuthMode { login, signup, forgot }

class SignInScreen extends StatefulWidget {
  final SmartCampusApiClient api;
  final String? errorMessage;
  final Future<void> Function(String token) onTokenSubmitted;
  final Future<void> Function() onAuthenticated;

  const SignInScreen({
    super.key,
    required this.api,
    this.errorMessage,
    required this.onTokenSubmitted,
    required this.onAuthenticated,
  });

  @override
  State<SignInScreen> createState() => _SignInScreenState();
}

class _SignInScreenState extends State<SignInScreen>
    with SingleTickerProviderStateMixin {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _tokenController = TextEditingController();

  _AuthMode _mode = _AuthMode.login;
  bool _obscurePassword = true;
  bool _showTokenEntry = false;
  bool _submitting = false;
  bool _googleLoading = false;
  String? _localError;
  String? _notice;
  HealthStatus? _health;
  late final AnimationController _bgCtrl;

  @override
  void initState() {
    super.initState();
    _bgCtrl = AnimationController(
      vsync: this,
      duration: const Duration(seconds: 10),
    )..repeat(reverse: true);
    _pingHealth();
  }

  @override
  void dispose() {
    _bgCtrl.dispose();
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _pingHealth() async {
    final status = await widget.api.checkHealth();
    if (!mounted) return;
    setState(() => _health = status);
  }

  Future<void> _submitAuth() async {
    FocusScope.of(context).unfocus();
    if (!(_formKey.currentState?.validate() ?? false)) return;

    setState(() {
      _submitting = true;
      _localError = null;
      _notice = null;
    });

    final email = _emailController.text.trim();
    final password = _passwordController.text;

    if (_mode == _AuthMode.forgot) {
      final res = await widget.api.forgotPassword(email);
      if (!mounted) return;
      setState(() {
        _submitting = false;
        if (res.ok) {
          _notice = res.data;
        } else {
          _localError = res.errorMessage;
        }
      });
      return;
    }

    final res = _mode == _AuthMode.signup
        ? await widget.api.registerWithPassword(
            _nameController.text.trim(),
            email,
            password,
          )
        : await widget.api.loginWithPassword(email, password);

    if (!mounted) return;
    setState(() => _submitting = false);
    if (res.ok) {
      await widget.onAuthenticated();
    } else {
      setState(() => _localError = res.errorMessage);
    }
  }

  Future<void> _launchGoogleSignIn() async {
    setState(() {
      _googleLoading = true;
      _localError = null;
      _notice = null;
    });

    final urlRes = await widget.api.fetchGoogleAuthUrl();
    if (!mounted) return;

    final targetUrl = (urlRes.ok && urlRes.data != null && urlRes.data!.isNotEmpty)
        ? urlRes.data!
        : 'https://campusarc.netlify.app/signin';

    final uri = Uri.tryParse(targetUrl);
    if (uri == null || (uri.scheme != 'https' && uri.scheme != 'http')) {
      setState(() {
        _googleLoading = false;
        _localError = 'Invalid Google sign-in URL returned by server.';
      });
      return;
    }

    try {
      final launched = await launchUrl(uri, mode: LaunchMode.externalApplication);
      if (!mounted) return;
      setState(() {
        _googleLoading = false;
        if (launched) {
          _notice =
              'Complete Google sign-in in your browser, or use email & password right here.';
        } else {
          _localError =
              'No browser available to open Google sign-in. Try email & password instead.';
        }
      });
    } catch (_) {
      if (!mounted) return;
      setState(() {
        _googleLoading = false;
        _localError = 'Could not launch Google sign-in. Please sign in with email & password.';
      });
    }
  }

  Future<void> _openServerSheet() async {
    final customCtrl = TextEditingController(text: widget.api.baseUrl);
    String? urlError;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) {
          return SafeArea(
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
                    'Backend Server',
                    style: Theme.of(ctx).textTheme.titleMedium?.copyWith(
                          fontWeight: FontWeight.w700,
                        ),
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'CampusArc Live automatically routes to your active backend.',
                    style: Theme.of(ctx).textTheme.bodySmall?.copyWith(
                          color: CampusColors.mutedText(ctx),
                        ),
                  ),
                  const SizedBox(height: 12),
                  ListTile(
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                      side: BorderSide(color: CampusColors.border(ctx)),
                    ),
                    leading: const Icon(Icons.public_rounded, color: CampusColors.tealPrimary),
                    title: const Text('CampusArc Live (Recommended)'),
                    subtitle: const Text(SmartCampusApiClient.defaultLiveBaseUrl),
                    onTap: () async {
                      await widget.api.setBaseUrl(SmartCampusApiClient.defaultLiveBaseUrl);
                      if (ctx.mounted) Navigator.pop(ctx);
                      _pingHealth();
                    },
                  ),
                  const SizedBox(height: 8),
                  ListTile(
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(14),
                      side: BorderSide(color: CampusColors.border(ctx)),
                    ),
                    leading: const Icon(Icons.cloud_outlined),
                    title: const Text('Render Cloud Direct'),
                    subtitle: const Text(SmartCampusApiClient.renderDirectBaseUrl),
                    onTap: () async {
                      await widget.api.setBaseUrl(SmartCampusApiClient.renderDirectBaseUrl);
                      if (ctx.mounted) Navigator.pop(ctx);
                      _pingHealth();
                    },
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: customCtrl,
                    keyboardType: TextInputType.url,
                    autocorrect: false,
                    decoration: InputDecoration(
                      labelText: 'Custom API URL',
                      hintText: 'https://...',
                      errorText: urlError,
                    ),
                    onChanged: (_) {
                      if (urlError != null) {
                        setSheetState(() => urlError = null);
                      }
                    },
                  ),
                  const SizedBox(height: 10),
                  FilledButton(
                    onPressed: () async {
                      final next = customCtrl.text.trim();
                      final parsed = Uri.tryParse(next);
                      if (parsed == null ||
                          (parsed.scheme != 'http' && parsed.scheme != 'https') ||
                          parsed.host.isEmpty) {
                        setSheetState(
                          () => urlError = 'Enter a valid http:// or https:// URL.',
                        );
                        return;
                      }
                      await widget.api.setBaseUrl(next);
                      if (ctx.mounted) Navigator.pop(ctx);
                      _pingHealth();
                    },
                    child: const Text('Save & Test Connection'),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
    customCtrl.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final isDark = CampusColors.isDark(context);
    final accent = CampusColors.accent(context);
    final effectiveError = _localError ?? widget.errorMessage;
    final animate = EffectsController.instance.shouldAnimate(context);

    return Scaffold(
      body: Stack(
        children: [
          // Soft animated aurora gradient background
          AnimatedBuilder(
            animation: _bgCtrl,
            builder: (_, __) {
              final t = animate ? _bgCtrl.value : 0.4;
              return Container(
                decoration: BoxDecoration(
                  gradient: LinearGradient(
                    begin: Alignment(-0.8 + t * 0.4, -1.0),
                    end: Alignment(0.8 - t * 0.3, 1.0),
                    colors: isDark
                        ? const [
                            Color(0xFF060D0F),
                            Color(0xFF0A1D21),
                            Color(0xFF071014),
                          ]
                        : const [
                            Color(0xFFE9F5F3),
                            Color(0xFFF6F9F8),
                            Color(0xFFECF4F8),
                          ],
                  ),
                ),
              );
            },
          ),
          SafeArea(
            child: Center(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(20, 12, 20, 28),
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 440),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      // Top status bar with server pill
                      Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: [
                          InkWell(
                            borderRadius: BorderRadius.circular(999),
                            onTap: _openServerSheet,
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 11,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: CampusColors.cardBg(context)
                                    .withValues(alpha: 0.85),
                                borderRadius: BorderRadius.circular(999),
                                border: Border.all(color: CampusColors.border(context)),
                              ),
                              child: Row(
                                mainAxisSize: MainAxisSize.min,
                                children: [
                                  Container(
                                    width: 8,
                                    height: 8,
                                    decoration: BoxDecoration(
                                      shape: BoxShape.circle,
                                      color: _health == null
                                          ? CampusColors.amberAccent
                                          : _health!.ok
                                              ? CampusColors.emeraldOk
                                              : CampusColors.roseDanger,
                                    ),
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    _health == null
                                        ? 'Checking…'
                                        : _health!.ok
                                            ? 'Live · ${_health!.latencyMs}ms'
                                            : 'Offline',
                                    style: Theme.of(context)
                                        .textTheme
                                        .labelSmall
                                        ?.copyWith(fontWeight: FontWeight.w600),
                                  ),
                                  const SizedBox(width: 4),
                                  const Icon(Icons.tune_rounded, size: 14),
                                ],
                              ),
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 16),
                      // Brand hero
                      const Center(child: CampusLogoBadge(size: 72)),
                      const SizedBox(height: 14),
                      Text(
                        'CampusArc',
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.headlineMedium?.copyWith(
                              fontWeight: FontWeight.w800,
                              letterSpacing: -0.6,
                            ),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Classes, live schedule, notes, and campus updates in one place.',
                        textAlign: TextAlign.center,
                        style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                              color: CampusColors.mutedText(context),
                            ),
                      ),
                      const SizedBox(height: 24),
                      // Main Auth Card
                      Card(
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(24),
                          side: BorderSide(color: CampusColors.border(context)),
                        ),
                        child: Padding(
                          padding: const EdgeInsets.all(20),
                          child: Form(
                            key: _formKey,
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.stretch,
                              children: [
                                SegmentedButton<_AuthMode>(
                                  showSelectedIcon: false,
                                  segments: const [
                                    ButtonSegment(
                                      value: _AuthMode.login,
                                      label: Text('Sign In'),
                                    ),
                                    ButtonSegment(
                                      value: _AuthMode.signup,
                                      label: Text('Create'),
                                    ),
                                    ButtonSegment(
                                      value: _AuthMode.forgot,
                                      label: Text('Reset'),
                                    ),
                                  ],
                                  selected: <_AuthMode>{_mode},
                                  onSelectionChanged: (s) {
                                    setState(() {
                                      _mode = s.first;
                                      _localError = null;
                                      _notice = null;
                                    });
                                  },
                                ),
                                const SizedBox(height: 18),
                                AnimatedSize(
                                  duration: const Duration(milliseconds: 220),
                                  curve: Curves.easeOutCubic,
                                  child: Column(
                                    children: [
                                      if (_mode == _AuthMode.signup) ...[
                                        TextFormField(
                                          controller: _nameController,
                                          textInputAction: TextInputAction.next,
                                          textCapitalization:
                                              TextCapitalization.words,
                                          decoration: const InputDecoration(
                                            labelText: 'Full Name',
                                            prefixIcon:
                                                Icon(Icons.person_outline_rounded),
                                          ),
                                          validator: (v) {
                                            if (_mode != _AuthMode.signup) {
                                              return null;
                                            }
                                            if ((v?.trim().length ?? 0) < 2) {
                                              return 'Enter your full name';
                                            }
                                            return null;
                                          },
                                        ),
                                        const SizedBox(height: 12),
                                      ],
                                      TextFormField(
                                        controller: _emailController,
                                        keyboardType: TextInputType.emailAddress,
                                        textInputAction: _mode == _AuthMode.forgot
                                            ? TextInputAction.done
                                            : TextInputAction.next,
                                        autocorrect: false,
                                        decoration: const InputDecoration(
                                          labelText: 'Email Address',
                                          prefixIcon:
                                              Icon(Icons.email_outlined),
                                        ),
                                        validator: (v) {
                                          final text = (v ?? '').trim();
                                          if (text.isEmpty ||
                                              !text.contains('@') ||
                                              !text.contains('.')) {
                                            return 'Enter a valid email address';
                                          }
                                          return null;
                                        },
                                      ),
                                      if (_mode != _AuthMode.forgot) ...[
                                        const SizedBox(height: 12),
                                        TextFormField(
                                          controller: _passwordController,
                                          obscureText: _obscurePassword,
                                          textInputAction: TextInputAction.done,
                                          onFieldSubmitted: (_) => _submitAuth(),
                                          decoration: InputDecoration(
                                            labelText: 'Password',
                                            prefixIcon:
                                                const Icon(Icons.lock_outline_rounded),
                                            suffixIcon: IconButton(
                                              tooltip: _obscurePassword
                                                  ? 'Show password'
                                                  : 'Hide password',
                                              icon: Icon(
                                                _obscurePassword
                                                    ? Icons.visibility_outlined
                                                    : Icons.visibility_off_outlined,
                                              ),
                                              onPressed: () => setState(
                                                () => _obscurePassword =
                                                    !_obscurePassword,
                                              ),
                                            ),
                                          ),
                                          validator: (v) {
                                            final text = v ?? '';
                                            if (text.isEmpty) {
                                              return 'Enter your password';
                                            }
                                            if (_mode == _AuthMode.signup &&
                                                text.length < 8) {
                                              return 'Password must be at least 8 characters';
                                            }
                                            return null;
                                          },
                                        ),
                                      ],
                                    ],
                                  ),
                                ),
                                const SizedBox(height: 18),
                                FilledButton(
                                  onPressed: _submitting ? null : _submitAuth,
                                  child: _submitting
                                      ? const SizedBox(
                                          width: 20,
                                          height: 20,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2.2,
                                            color: Colors.white,
                                          ),
                                        )
                                      : Text(
                                          _mode == _AuthMode.signup
                                              ? 'Create Account'
                                              : _mode == _AuthMode.forgot
                                                  ? 'Send Reset Link'
                                                  : 'Sign In',
                                        ),
                                ),
                                const SizedBox(height: 14),
                                Row(
                                  children: [
                                    const Expanded(child: Divider()),
                                    Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 10,
                                      ),
                                      child: Text(
                                        'OR',
                                        style: Theme.of(context)
                                            .textTheme
                                            .labelSmall
                                            ?.copyWith(
                                              color:
                                                  CampusColors.mutedText(context),
                                            ),
                                      ),
                                    ),
                                    const Expanded(child: Divider()),
                                  ],
                                ),
                                const SizedBox(height: 14),
                                OutlinedButton.icon(
                                  onPressed:
                                      _googleLoading ? null : _launchGoogleSignIn,
                                  icon: _googleLoading
                                      ? const SizedBox(
                                          width: 18,
                                          height: 18,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                          ),
                                        )
                                      : const Icon(Icons.g_mobiledata_rounded,
                                          size: 26),
                                  label: const Text('Sign in with Google'),
                                ),
                                const SizedBox(height: 6),
                                Center(
                                  child: TextButton(
                                    onPressed: () => setState(
                                      () => _showTokenEntry = !_showTokenEntry,
                                    ),
                                    child: Text(
                                      _showTokenEntry
                                          ? 'Hide session token option'
                                          : 'Have a session token?',
                                      style: TextStyle(
                                        fontSize: 12.5,
                                        color: CampusColors.mutedText(context),
                                      ),
                                    ),
                                  ),
                                ),
                                if (_showTokenEntry) ...[
                                  const SizedBox(height: 4),
                                  TextField(
                                    controller: _tokenController,
                                    decoration: const InputDecoration(
                                      labelText: 'Session Bearer Token',
                                      prefixIcon: Icon(Icons.key_rounded),
                                    ),
                                  ),
                                  const SizedBox(height: 8),
                                  OutlinedButton(
                                    onPressed: () {
                                      final token = _tokenController.text.trim();
                                      if (token.isNotEmpty) {
                                        widget.onTokenSubmitted(token);
                                      }
                                    },
                                    child: const Text('Continue with Token'),
                                  ),
                                ],
                                if (_notice != null) ...[
                                  const SizedBox(height: 14),
                                  Container(
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: accent.withValues(alpha: 0.12),
                                      borderRadius: BorderRadius.circular(12),
                                      border: Border.all(
                                        color: accent.withValues(alpha: 0.3),
                                      ),
                                    ),
                                    child: Row(
                                      children: [
                                        Icon(Icons.info_outline_rounded,
                                            size: 18, color: accent),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            _notice!,
                                            style: TextStyle(
                                              color: accent,
                                              fontSize: 13,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                                if (effectiveError != null) ...[
                                  const SizedBox(height: 14),
                                  Container(
                                    padding: const EdgeInsets.all(12),
                                    decoration: BoxDecoration(
                                      color: CampusColors.roseDanger
                                          .withValues(alpha: 0.1),
                                      borderRadius: BorderRadius.circular(12),
                                      border: Border.all(
                                        color: CampusColors.roseDanger
                                            .withValues(alpha: 0.32),
                                      ),
                                    ),
                                    child: Row(
                                      children: [
                                        const Icon(
                                          Icons.error_outline_rounded,
                                          size: 18,
                                          color: CampusColors.roseDanger,
                                        ),
                                        const SizedBox(width: 8),
                                        Expanded(
                                          child: Text(
                                            effectiveError,
                                            style: const TextStyle(
                                              color: CampusColors.roseDanger,
                                              fontSize: 13,
                                            ),
                                          ),
                                        ),
                                      ],
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(height: 16),
                      const LegalLinksRow(),
                    ],
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
