import 'package:flutter/material.dart';

import 'src/ui/effects_controller.dart';
import 'src/ui/page_transitions.dart';

import 'src/api_client.dart';
import 'src/models.dart';
import 'src/screens/assistant_screen.dart';
import 'src/screens/dashboard_tab.dart';
import 'src/screens/events_calendar_screens.dart';
import 'src/screens/notes_screen.dart';
import 'src/screens/notifications_profile_screens.dart';
import 'src/screens/timetable_screen.dart';

void main() {
  runApp(SmartCampusApp(apiClient: SmartCampusApiClient()));
}

/// SmartCampus AI mobile client.
///
/// Thin client over the shared Express API + PostgreSQL backend (AGENTS.md).
class SmartCampusApp extends StatelessWidget {
  final SmartCampusApiClient? apiClient;

  const SmartCampusApp({super.key, this.apiClient});

  @override
  Widget build(BuildContext context) {
    final client = apiClient ?? SmartCampusApiClient();
    return _EffectsLifecycleHost(
      child: MaterialApp(
        title: 'SmartCampus AI',
        debugShowCheckedModeBanner: false,
        scaffoldMessengerKey: _EffectsLifecycleHost.scaffoldMessengerKey,
        themeMode: ThemeMode.system,
        theme: ThemeData(
          colorScheme: ColorScheme.fromSeed(
            seedColor: const Color(0xFF0D9488),
            brightness: Brightness.light,
          ),
          scaffoldBackgroundColor: const Color(0xFFF7F9F9),
          useMaterial3: true,
        ),
        darkTheme: ThemeData(
          colorScheme: ColorScheme.fromSeed(
            seedColor: const Color(0xFF0D9488),
            brightness: Brightness.dark,
          ),
          scaffoldBackgroundColor: const Color(0xFF0B1113),
          cardTheme: const CardThemeData(
            color: Color(0xFF131D20),
          ),
          useMaterial3: true,
        ),
        home: AuthGate(api: client),
      ),
    );
  }
}

class _EffectsLifecycleHost extends StatefulWidget {
  const _EffectsLifecycleHost({required this.child});

  static final GlobalKey<ScaffoldMessengerState> scaffoldMessengerKey =
      GlobalKey<ScaffoldMessengerState>();

  final Widget child;

  @override
  State<_EffectsLifecycleHost> createState() => _EffectsLifecycleHostState();
}

class _EffectsLifecycleHostState extends State<_EffectsLifecycleHost> {
  late final EffectsWatchdog _watchdog;

  @override
  void initState() {
    super.initState();
    EffectsController.instance.init();
    _watchdog = EffectsWatchdog(
      onDowngraded: () {
        _EffectsLifecycleHost.scaffoldMessengerKey.currentState?.showSnackBar(
          const SnackBar(
            content: Text('Switched to lighter animations to keep UI smooth'),
            duration: Duration(seconds: 4),
          ),
        );
      },
    )..start();
  }

  @override
  void dispose() {
    _watchdog.stop();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => widget.child;
}

class AuthGate extends StatefulWidget {
  final SmartCampusApiClient api;

  const AuthGate({super.key, required this.api});

  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  bool _checking = true;
  UserProfile? _user;
  String? _error;

  @override
  void initState() {
    super.initState();
    _checkSession();
  }

  Future<void> _checkSession() async {
    setState(() {
      _checking = true;
      _error = null;
    });
    final token = await widget.api.tokenStorage.readToken();
    if (token == null || token.isEmpty) {
      if (!mounted) return;
      setState(() {
        _user = null;
        _checking = false;
      });
      return;
    }
    final res = await widget.api.getMe();
    if (!mounted) return;
    setState(() {
      _user = res.ok ? res.data : null;
      _error = res.ok ? null : res.errorMessage;
      _checking = false;
    });
  }

  Future<void> _signInWithToken(String token) async {
    await widget.api.tokenStorage.writeToken(token);
    await _checkSession();
  }

  Future<void> _logout() async {
    await widget.api.logout();
    await _checkSession();
  }

  @override
  Widget build(BuildContext context) {
    if (_checking) {
      return const Scaffold(
        body: Center(child: CircularProgressIndicator()),
      );
    }
    if (_user == null) {
      return SignInScreen(
        api: widget.api,
        errorMessage: _error,
        onTokenSubmitted: _signInWithToken,
        onAuthenticated: _checkSession,
      );
    }
    return AppHomeShell(
      api: widget.api,
      user: _user!,
      onLogout: _logout,
    );
  }
}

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

enum _AuthMode { login, signup, forgot }

class _SignInScreenState extends State<SignInScreen> {
  final _nameController = TextEditingController();
  final _emailController = TextEditingController();
  final _passwordController = TextEditingController();
  final _tokenController = TextEditingController();
  _AuthMode _mode = _AuthMode.login;
  bool _showTokenEntry = false;
  bool _submitting = false;
  String? _localError;
  String? _notice;

  @override
  void dispose() {
    _nameController.dispose();
    _emailController.dispose();
    _passwordController.dispose();
    _tokenController.dispose();
    super.dispose();
  }

  Future<void> _submitAuth() async {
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

    if (_mode == _AuthMode.signup) {
      final res = await widget.api.registerWithPassword(
        _nameController.text.trim(),
        email,
        password,
      );
      if (!mounted) return;
      setState(() => _submitting = false);
      if (res.ok) {
        await widget.onAuthenticated();
      } else {
        setState(() => _localError = res.errorMessage);
      }
      return;
    }

    final res = await widget.api.loginWithPassword(email, password);
    if (!mounted) return;
    setState(() => _submitting = false);
    if (res.ok) {
      await widget.onAuthenticated();
    } else {
      setState(() => _localError = res.errorMessage);
    }
  }

  @override
  Widget build(BuildContext context) {
    final oauthUrl = '${widget.api.baseUrl}/auth/google/start?surface=mobile';
    final effectiveError = _localError ?? widget.errorMessage;
    return Scaffold(
      appBar: AppBar(title: const Text('SmartCampus AI')),
      body: Center(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 440),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      'SmartCampus AI',
                      style: Theme.of(context).textTheme.headlineSmall,
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'AI-powered academic notes, live timetable, campus events, and WhatsApp assistant.',
                    ),
                    const SizedBox(height: 16),
                    SegmentedButton<_AuthMode>(
                      segments: const [
                        ButtonSegment(value: _AuthMode.login, label: Text('Login')),
                        ButtonSegment(value: _AuthMode.signup, label: Text('Create')),
                        ButtonSegment(value: _AuthMode.forgot, label: Text('Reset')),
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
                    const SizedBox(height: 14),
                    if (_mode == _AuthMode.signup) ...[
                      TextField(
                        controller: _nameController,
                        decoration: const InputDecoration(
                          labelText: 'Full Name',
                          border: OutlineInputBorder(),
                        ),
                      ),
                      const SizedBox(height: 10),
                    ],
                    TextField(
                      controller: _emailController,
                      keyboardType: TextInputType.emailAddress,
                      decoration: const InputDecoration(
                        labelText: 'Email Address',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    if (_mode != _AuthMode.forgot) ...[
                      const SizedBox(height: 10),
                      TextField(
                        controller: _passwordController,
                        obscureText: true,
                        decoration: const InputDecoration(
                          labelText: 'Password',
                          border: OutlineInputBorder(),
                        ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    FilledButton(
                      onPressed: _submitting ? null : _submitAuth,
                      child: Text(
                        _submitting
                            ? 'Please wait...'
                            : _mode == _AuthMode.signup
                                ? 'Create Account'
                                : _mode == _AuthMode.forgot
                                    ? 'Send Reset Link'
                                    : 'Login',
                      ),
                    ),
                    const Divider(height: 24),
                    OutlinedButton.icon(
                      onPressed: () {
                        setState(() => _showTokenEntry = !_showTokenEntry);
                      },
                      icon: const Icon(Icons.login),
                      label: const Text('Sign in with Google'),
                    ),
                    if (_showTokenEntry) ...[
                      const SizedBox(height: 8),
                      SelectableText(
                        'PKCE OAuth endpoint: $oauthUrl',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _tokenController,
                        decoration: const InputDecoration(
                          labelText: 'Session Bearer Token',
                          border: OutlineInputBorder(),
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
                      const SizedBox(height: 12),
                      Text(
                        _notice!,
                        style: TextStyle(color: Theme.of(context).colorScheme.primary),
                      ),
                    ],
                    if (effectiveError != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        effectiveError,
                        style: TextStyle(color: Theme.of(context).colorScheme.error),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class AppHomeShell extends StatefulWidget {
  final SmartCampusApiClient api;
  final UserProfile user;
  final Future<void> Function() onLogout;

  const AppHomeShell({
    super.key,
    required this.api,
    required this.user,
    required this.onLogout,
  });

  @override
  State<AppHomeShell> createState() => _AppHomeShellState();
}

class _AppHomeShellState extends State<AppHomeShell> {
  int _tabIndex = 0;

  void _openRoute(Widget screen) {
    Navigator.of(context).pop();
    Navigator.of(context).push(CardSwingPageRoute<void>(builder: (_) => screen));
  }

  @override
  Widget build(BuildContext context) {
    final isStaff =
        widget.user.role == 'teacher' ||
        widget.user.role == 'hod' ||
        widget.user.role == 'admin';

    final pages = <Widget>[
      DashboardTab(
        api: widget.api,
        user: widget.user,
        onOpenNotes: () => setState(() => _tabIndex = 1),
        onOpenEvents: () => setState(() => _tabIndex = 2),
        onOpenTimetable: () => setState(() => _tabIndex = 3),
        onOpenNotifications: () {
          Navigator.of(context).push(
            MaterialPageRoute<void>(
              builder: (_) => NotificationsScreen(api: widget.api),
            ),
          );
        },
      ),
      NotesScreen(api: widget.api),
      EventsScreen(api: widget.api),
      TimetableScreen(api: widget.api),
    ];

    return Scaffold(
      appBar: AppBar(
        title: const Text('SmartCampus AI'),
        actions: [
          IconButton(
            tooltip: 'Notifications',
            icon: const Icon(Icons.notifications_outlined),
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => NotificationsScreen(api: widget.api),
                ),
              );
            },
          ),
        ],
      ),
      drawer: Drawer(
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            UserAccountsDrawerHeader(
              decoration: const BoxDecoration(color: Color(0xFF0D9488)),
              accountName: Row(
                children: [
                  Flexible(child: Text(widget.user.name)),
                  if (widget.user.role == 'teacher' && widget.user.isVerifiedTeacher)
                    const Padding(
                      padding: EdgeInsets.only(left: 6),
                      child: Icon(Icons.verified, color: Colors.white, size: 16),
                    ),
                ],
              ),
              accountEmail: Text(
                widget.user.role == 'teacher'
                    ? '${widget.user.email} · TEACHER (${widget.user.isVerifiedTeacher ? "Verified" : "Not verified"})'
                    : '${widget.user.email} (${widget.user.role})',
              ),
            ),
            ListTile(
              leading: const Icon(Icons.home_outlined),
              title: const Text('Home'),
              onTap: () {
                Navigator.of(context).pop();
                setState(() => _tabIndex = 0);
              },
            ),
            ListTile(
              leading: const Icon(Icons.menu_book_outlined),
              title: const Text('Notes'),
              onTap: () {
                Navigator.of(context).pop();
                setState(() => _tabIndex = 1);
              },
            ),
            ListTile(
              leading: const Icon(Icons.event_outlined),
              title: const Text('Events'),
              onTap: () {
                Navigator.of(context).pop();
                setState(() => _tabIndex = 2);
              },
            ),
            // Calendar lives in the navigation drawer, never on the first homepage (AGENTS.md §8)
            ListTile(
              leading: const Icon(Icons.calendar_month_outlined),
              title: const Text('Calendar'),
              onTap: () => _openRoute(CalendarScreen(api: widget.api)),
            ),
            ListTile(
              leading: const Icon(Icons.schedule_outlined),
              title: const Text('Timetable'),
              onTap: () {
                Navigator.of(context).pop();
                setState(() => _tabIndex = 3);
              },
            ),
            ListTile(
              leading: const Icon(Icons.smart_toy_outlined),
              title: const Text('AI Bot'),
              onTap: () => _openRoute(AssistantScreen(api: widget.api)),
            ),
            ListTile(
              leading: const Icon(Icons.notifications_outlined),
              title: const Text('Notifications'),
              onTap: () => _openRoute(NotificationsScreen(api: widget.api)),
            ),
            ListTile(
              leading: const Icon(Icons.person_outline),
              title: const Text('Profile & WhatsApp'),
              onTap: () => _openRoute(
                ProfileWhatsAppScreen(api: widget.api, user: widget.user),
              ),
            ),
            if (isStaff)
              ListTile(
                leading: const Icon(Icons.verified_user_outlined),
                title: const Text('Approvals'),
                onTap: () => _openRoute(ApprovalsScreen(api: widget.api)),
              ),
            const Divider(),
            ListTile(
              leading: const Icon(Icons.logout),
              title: const Text('Sign out'),
              onTap: () async {
                Navigator.of(context).pop();
                await widget.onLogout();
              },
            ),
          ],
        ),
      ),
      body: pages[_tabIndex],
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined), label: 'Home'),
          NavigationDestination(icon: Icon(Icons.menu_book_outlined), label: 'Notes'),
          NavigationDestination(icon: Icon(Icons.event_outlined), label: 'Events'),
          NavigationDestination(icon: Icon(Icons.schedule_outlined), label: 'Timetable'),
        ],
      ),
    );
  }
}
