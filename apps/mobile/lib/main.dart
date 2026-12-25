import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import 'src/api_client.dart';
import 'src/models.dart';
import 'src/screens/assignments_screen.dart';
import 'src/screens/auth_screen.dart';
import 'src/screens/classes_screen.dart';
import 'src/screens/dashboard_tab.dart';
import 'src/screens/events_calendar_screens.dart';
import 'src/screens/notes_screen.dart';
import 'src/screens/notifications_profile_screens.dart';
import 'src/screens/timetable_screen.dart';
import 'src/ui/effects_controller.dart';
import 'src/ui/loading_screen.dart';
import 'src/ui/page_transitions.dart';
import 'src/ui/state_views.dart';
import 'src/ui/theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(statusBarColor: Colors.transparent),
  );
  runApp(SmartCampusApp(apiClient: SmartCampusApiClient()));
}

/// CampusArc Android application.
class SmartCampusApp extends StatelessWidget {
  final SmartCampusApiClient? apiClient;

  const SmartCampusApp({super.key, this.apiClient});

  @override
  Widget build(BuildContext context) {
    final client = apiClient ?? SmartCampusApiClient();
    return _EffectsLifecycleHost(
      child: ListenableBuilder(
        listenable: ThemeController.instance,
        builder: (context, _) {
          return MaterialApp(
            title: 'CampusArc',
            debugShowCheckedModeBanner: false,
            scaffoldMessengerKey: _EffectsLifecycleHost.scaffoldMessengerKey,
            themeMode: ThemeController.instance.mode,
            theme: CampusColors.light(),
            darkTheme: CampusColors.dark(),
            home: AuthGate(api: client),
          );
        },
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
    widget.api.onUnauthorized = _handleUnauthorized;
    _bootstrap();
  }

  void _handleUnauthorized() {
    if (!mounted || _user == null) return;
    setState(() {
      _user = null;
      _error = 'Your session expired. Please sign in again.';
    });
  }

  Future<void> _bootstrap() async {
    await widget.api.loadSavedBaseUrl();
    await _checkSession();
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
    if (!mounted) return;
    setState(() {
      _user = null;
      _error = null;
      _checking = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_checking) {
      return const CampusLoadingScreen(
        message: 'Preparing your campus workspace…',
        subtitle: 'Syncing session & live schedule',
      );
    }
    return AnimatedSwitcher(
      duration: const Duration(milliseconds: 300),
      switchInCurve: Curves.easeOutCubic,
      switchOutCurve: Curves.easeInCubic,
      child: _user == null
          ? SignInScreen(
              key: const ValueKey<String>('auth'),
              api: widget.api,
              errorMessage: _error,
              onTokenSubmitted: _signInWithToken,
              onAuthenticated: _checkSession,
            )
          : AppHomeShell(
              key: ValueKey<String>('shell-${_user!.id}'),
              api: widget.api,
              user: _user!,
              onLogout: _logout,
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
  int _unreadCount = 0;

  @override
  void initState() {
    super.initState();
    _refreshBadge();
  }

  Future<void> _refreshBadge() async {
    final res = await widget.api.getNotifications();
    if (!mounted || !res.ok || res.data == null) return;
    setState(() => _unreadCount = res.data!.unreadCount);
  }

  void _openRoute(Widget screen) {
    Navigator.of(context).pop();
    Navigator.of(context).push(CardSwingPageRoute<void>(builder: (_) => screen));
  }

  void _openNotifications() {
    Navigator.of(context)
        .push(
          CardSwingPageRoute<void>(
            builder: (_) => NotificationsScreen(api: widget.api),
          ),
        )
        .then((_) => _refreshBadge());
  }

  void _selectTab(int idx) {
    if (_tabIndex == idx) return;
    HapticFeedback.selectionClick();
    setState(() => _tabIndex = idx);
  }

  static const _titles = <String>[
    'CampusArc',
    'Classes',
    'Schedule',
    'Notes',
    'Profile',
  ];

  @override
  Widget build(BuildContext context) {
    final accent = CampusColors.accent(context);
    final pages = <Widget>[
      DashboardTab(
        key: const ValueKey<int>(0),
        api: widget.api,
        user: widget.user,
        onOpenClasses: () => _selectTab(1),
        onOpenTimetable: () => _selectTab(2),
        onOpenNotes: () => _selectTab(3),
        onOpenEvents: () => Navigator.of(context).push(
          CardSwingPageRoute<void>(
            builder: (_) => EventsScreen(api: widget.api, showAppBar: true),
          ),
        ),
        onOpenAssignments: () => Navigator.of(context).push(
          CardSwingPageRoute<void>(
            builder: (_) => AssignmentsScreen(
              api: widget.api,
              user: widget.user,
            ),
          ),
        ),
        onOpenNotifications: _openNotifications,
      ),
      ClassesScreen(
        key: const ValueKey<int>(1),
        api: widget.api,
        user: widget.user,
      ),
      TimetableScreen(
        key: const ValueKey<int>(2),
        api: widget.api,
      ),
      NotesScreen(
        key: const ValueKey<int>(3),
        api: widget.api,
      ),
      ProfileWhatsAppScreen(
        key: const ValueKey<int>(4),
        api: widget.api,
        user: widget.user,
        onLogout: widget.onLogout,
        showAppBar: false,
      ),
    ];

    return Scaffold(
      appBar: AppBar(
        title: Row(
          children: [
            const CampusLogoBadge(size: 28),
            const SizedBox(width: 10),
            Flexible(
              child: Text(
                _titles[_tabIndex],
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontWeight: FontWeight.w800),
              ),
            ),
          ],
        ),
        actions: [
          Stack(
            alignment: Alignment.center,
            children: [
              IconButton(
                tooltip: 'Notifications',
                icon: const Icon(Icons.notifications_outlined),
                onPressed: _openNotifications,
              ),
              if (_unreadCount > 0)
                Positioned(
                  right: 10,
                  top: 10,
                  child: Container(
                    padding: const EdgeInsets.all(4),
                    decoration: const BoxDecoration(
                      color: CampusColors.roseDanger,
                      shape: BoxShape.circle,
                    ),
                    child: Text(
                      _unreadCount > 9 ? '9+' : '$_unreadCount',
                      style: const TextStyle(
                        color: Colors.white,
                        fontSize: 9,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ),
            ],
          ),
          const SizedBox(width: 4),
        ],
      ),
      drawer: Drawer(
        child: SafeArea(
          top: false,
          child: ListView(
            padding: EdgeInsets.zero,
          children: [
            Container(
              padding: const EdgeInsets.fromLTRB(20, 52, 20, 20),
              decoration: BoxDecoration(
                gradient: LinearGradient(
                  begin: Alignment.topLeft,
                  end: Alignment.bottomRight,
                  colors: [
                    CampusColors.tealPrimary,
                    accent.withValues(alpha: 0.78),
                  ],
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const CampusLogoBadge(size: 46),
                  const SizedBox(height: 12),
                  Text(
                    widget.user.name,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w800,
                      fontSize: 18,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    '${widget.user.email} · ${widget.user.role.toUpperCase()}',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(color: Colors.white70, fontSize: 12.5),
                  ),
                ],
              ),
            ),
            ListTile(
              leading: const Icon(Icons.home_outlined),
              title: const Text('Home'),
              onTap: () {
                Navigator.pop(context);
                _selectTab(0);
              },
            ),
            ListTile(
              leading: const Icon(Icons.groups_outlined),
              title: const Text('Classes'),
              onTap: () {
                Navigator.pop(context);
                _selectTab(1);
              },
            ),
            ListTile(
              leading: const Icon(Icons.schedule_outlined),
              title: const Text('Schedule'),
              onTap: () {
                Navigator.pop(context);
                _selectTab(2);
              },
            ),
            ListTile(
              leading: const Icon(Icons.menu_book_outlined),
              title: const Text('Notes'),
              onTap: () {
                Navigator.pop(context);
                _selectTab(3);
              },
            ),
            ListTile(
              leading: const Icon(Icons.assignment_outlined),
              title: const Text('Assignments'),
              onTap: () => _openRoute(
                AssignmentsScreen(api: widget.api, user: widget.user),
              ),
            ),
            ListTile(
              leading: const Icon(Icons.event_outlined),
              title: const Text('Events'),
              onTap: () => _openRoute(
                EventsScreen(api: widget.api, showAppBar: true),
              ),
            ),
            // Calendar stays in Drawer (not on initial homepage)
            ListTile(
              leading: const Icon(Icons.calendar_month_outlined),
              title: const Text('Calendar'),
              onTap: () => _openRoute(CalendarScreen(api: widget.api)),
            ),
            ListTile(
              leading: const Icon(Icons.notifications_outlined),
              title: const Text('Notifications'),
              onTap: () => _openRoute(NotificationsScreen(api: widget.api)),
            ),
            const Divider(),
            ListTile(
              leading: const Icon(Icons.person_outline_rounded),
              title: const Text('Profile & Settings'),
              onTap: () {
                Navigator.pop(context);
                _selectTab(4);
              },
            ),
            ListTile(
              leading: const Icon(Icons.logout_rounded,
                  color: CampusColors.roseDanger),
              title: const Text(
                'Sign Out',
                style: TextStyle(color: CampusColors.roseDanger),
              ),
              onTap: () async {
                Navigator.pop(context);
                await widget.onLogout();
              },
            ),
          ],
          ),
        ),
      ),
      body: AnimatedSwitcher(
        duration: const Duration(milliseconds: 220),
        switchInCurve: Curves.easeOutCubic,
        switchOutCurve: Curves.easeInCubic,
        child: pages[_tabIndex],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: _selectTab,
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.home_outlined),
            selectedIcon: Icon(Icons.home_rounded),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.groups_outlined),
            selectedIcon: Icon(Icons.groups_rounded),
            label: 'Classes',
          ),
          NavigationDestination(
            icon: Icon(Icons.schedule_outlined),
            selectedIcon: Icon(Icons.schedule_rounded),
            label: 'Schedule',
          ),
          NavigationDestination(
            icon: Icon(Icons.menu_book_outlined),
            selectedIcon: Icon(Icons.menu_book_rounded),
            label: 'Notes',
          ),
          NavigationDestination(
            icon: Icon(Icons.person_outline_rounded),
            selectedIcon: Icon(Icons.person_rounded),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}
