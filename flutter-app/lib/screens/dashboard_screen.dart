import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/screens/auth_screen.dart';
import 'package:golink_app/screens/wallet_screen.dart';
import 'package:golink_app/screens/challenges_screen.dart';
import 'package:golink_app/screens/friends_screen.dart';
import 'package:golink_app/screens/social_feed_screen.dart';
import 'package:golink_app/screens/verification_screen.dart';
import 'package:golink_app/main.dart' show kCoral, kCoralLight;

class DashboardScreen extends StatefulWidget {
  const DashboardScreen({super.key});
  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  int _currentIndex = 0;
  Map<String, dynamic>? _user;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _loadUser();
  }

  Future<void> _loadUser() async {
    try {
      final user = await ApiService.getMe();
      if (mounted) setState(() { _user = user; _loading = false; });
    } catch (_) {
      if (mounted) setState(() { _loading = false; });
    }
  }

  void _switchTab(int i) {
    setState(() => _currentIndex = i);
    _loadUser();
  }

  Future<void> _logout() async {
    await ApiService.clearToken();
    if (!mounted) return;
    Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const AuthScreen()));
  }

  @override
  Widget build(BuildContext context) {
    final screens = [
      _HomeTab(user: _user, onRefresh: _loadUser, onTabChange: _switchTab),
      const SocialFeedScreen(),
      const ChallengesScreen(),
      const FriendsScreen(),
      const WalletScreen(),
    ];

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: PreferredSize(
        preferredSize: const Size.fromHeight(60),
        child: Container(
          decoration: const BoxDecoration(
            gradient: LinearGradient(
              begin: Alignment.centerLeft,
              end: Alignment.centerRight,
              colors: [kCoral, kCoralLight],
            ),
          ),
          child: SafeArea(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
              child: Row(children: [
                // Peace logo
                Container(
                  width: 36, height: 36,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: Colors.white.withOpacity(0.2),
                  ),
                  child: const Center(
                    child: Text('✌', style: TextStyle(fontSize: 18, color: Colors.white)),
                  ),
                ),
                const SizedBox(width: 10),
                const Text('Challie', style: TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 22,
                  color: Colors.white,
                  letterSpacing: 0.5,
                )),
                const Spacer(),
                if (_user != null)
                  Container(
                    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                    decoration: BoxDecoration(
                      color: Colors.white.withOpacity(0.2),
                      borderRadius: BorderRadius.circular(20),
                    ),
                    child: Text(
                      'M ${(_user!['winningsBalance'] as num).toStringAsFixed(2)}',
                      style: const TextStyle(color: Colors.white, fontWeight: FontWeight.bold, fontSize: 13),
                    ),
                  ),
                const SizedBox(width: 8),
                GestureDetector(
                  onTap: _logout,
                  child: const Icon(Icons.logout, color: Colors.white, size: 22),
                ),
              ]),
            ),
          ),
        ),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator(color: kCoral))
          : screens[_currentIndex],
      bottomNavigationBar: NavigationBar(
        backgroundColor: Colors.white,
        elevation: 8,
        shadowColor: Colors.black26,
        selectedIndex: _currentIndex,
        onDestinationSelected: _switchTab,
        destinations: const [
          NavigationDestination(icon: Icon(Icons.home_outlined),                    selectedIcon: Icon(Icons.home),                    label: 'Activity'),
          NavigationDestination(icon: Icon(Icons.whatshot_outlined),                selectedIcon: Icon(Icons.whatshot),                label: 'Hot'),
          NavigationDestination(icon: Icon(Icons.sports_outlined),                  selectedIcon: Icon(Icons.sports),                  label: 'Challies'),
          NavigationDestination(icon: Icon(Icons.people_outline),                   selectedIcon: Icon(Icons.people),                  label: 'Pals'),
          NavigationDestination(icon: Icon(Icons.account_balance_wallet_outlined),  selectedIcon: Icon(Icons.account_balance_wallet),  label: 'My Money'),
        ],
      ),
    );
  }
}

class _HomeTab extends StatefulWidget {
  final Map<String, dynamic>? user;
  final VoidCallback onRefresh;
  final ValueChanged<int> onTabChange;
  const _HomeTab({required this.user, required this.onRefresh, required this.onTabChange});

  @override
  State<_HomeTab> createState() => _HomeTabState();
}

class _HomeTabState extends State<_HomeTab> {
  Map<String, dynamic>? _scoreData;

  @override
  void initState() {
    super.initState();
    _loadScore();
  }

  @override
  void didUpdateWidget(_HomeTab old) {
    super.didUpdateWidget(old);
    if (old.user != widget.user) _loadScore();
  }

  Future<void> _loadScore() async {
    try {
      final data = await ApiService.getVerificationScore();
      if (mounted) setState(() => _scoreData = data);
    } catch (_) {}
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final balance  = widget.user != null ? (widget.user!['winningsBalance'] as num).toStringAsFixed(2) : '—';
    final username = widget.user?['username'] ?? '...';
    final isVerified = widget.user?['isVerified'] == true;

    final score     = (_scoreData?['score']     as num?)?.toDouble() ?? 0;
    final threshold = (_scoreData?['threshold'] as num?)?.toDouble() ?? 200;
    final eligible  = _scoreData?['eligible']   == true;
    final vrStatus  = _scoreData?['request']?['status'] as String?;

    return RefreshIndicator(
      color: kCoral,
      onRefresh: () async { widget.onRefresh(); _loadScore(); },
      child: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          // Greeting
          Row(children: [
            Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              const Text('Welcome back,', style: TextStyle(color: Colors.black45, fontSize: 14)),
              Row(children: [
                Text(username, style: const TextStyle(fontSize: 26, fontWeight: FontWeight.bold, color: Colors.black87)),
                if (isVerified) ...[const SizedBox(width: 6), const Icon(Icons.verified, color: kCoral, size: 22)],
              ]),
            ])),
          ]),
          const SizedBox(height: 20),
          // Balance card — coral gradient
          Container(
            padding: const EdgeInsets.all(24),
            decoration: BoxDecoration(
              gradient: const LinearGradient(colors: [kCoral, kCoralLight], begin: Alignment.topLeft, end: Alignment.bottomRight),
              borderRadius: BorderRadius.circular(20),
              boxShadow: [BoxShadow(color: kCoral.withOpacity(0.35), blurRadius: 18, offset: const Offset(0, 8))],
            ),
            child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
              Row(children: [
                const Icon(Icons.account_balance_wallet, color: Colors.white70, size: 18),
                const SizedBox(width: 6),
                Text('Available Balance', style: TextStyle(color: Colors.white.withOpacity(0.85), fontSize: 13)),
              ]),
              const SizedBox(height: 8),
              Text('M $balance', style: const TextStyle(color: Colors.white, fontSize: 36, fontWeight: FontWeight.bold)),
              const SizedBox(height: 4),
              const Text('Lesotho Maloti', style: TextStyle(color: Colors.white70, fontSize: 12)),
            ]),
          ),
          const SizedBox(height: 20),

          // Verification score card
          if (!isVerified) _buildVerificationCard(context, cs, score, threshold, eligible, vrStatus),

          const SizedBox(height: 20),
          const Text('Quick Actions', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold, color: Colors.black87)),
          const SizedBox(height: 12),
          Row(children: [
            _actionCard(context, Icons.add_circle_outline, 'Deposit', kCoral, () => widget.onTabChange(4)),
            const SizedBox(width: 12),
            _actionCard(context, Icons.whatshot, 'Hot', Colors.orange, () => widget.onTabChange(1)),
            const SizedBox(width: 12),
            _actionCard(context, Icons.sports, 'Challies', Colors.green, () => widget.onTabChange(2)),
          ]),
          const SizedBox(height: 24),
          Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: kCoral.withOpacity(0.06),
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: kCoral.withOpacity(0.2)),
            ),
            child: Row(children: [
              const Icon(Icons.info_outline, color: kCoral, size: 20),
              const SizedBox(width: 12),
              const Expanded(child: Text('Tap + on Challies to challenge a pal on any upcoming match.', style: TextStyle(fontSize: 13, color: Colors.black54))),
            ]),
          ),
        ],
      ),
    );
  }

  Widget _buildVerificationCard(BuildContext context, ColorScheme cs, double score, double threshold, bool eligible, String? vrStatus) {
    final pct = (score / threshold).clamp(0.0, 1.0);
    final barColor = pct < 0.4 ? Colors.red : pct < 0.75 ? Colors.orange : Colors.green;

    if (vrStatus == 'PENDING') {
      return Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: Colors.blue.shade50, borderRadius: BorderRadius.circular(16), border: Border.all(color: Colors.blue.shade200)),
        child: Row(children: [
          const Icon(Icons.schedule, color: Colors.blue, size: 22),
          const SizedBox(width: 12),
          const Expanded(child: Text('Verification application under review', style: TextStyle(fontSize: 13, color: Colors.black87))),
        ]),
      );
    }

    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.grey.shade50,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: (eligible ? Colors.green : kCoral).withOpacity(0.25)),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
          const Text('Verification Score', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.black87)),
          Text('${score.toStringAsFixed(0)} / ${threshold.toStringAsFixed(0)} pts', style: TextStyle(color: barColor, fontWeight: FontWeight.bold, fontSize: 13)),
        ]),
        const SizedBox(height: 8),
        ClipRRect(
          borderRadius: BorderRadius.circular(4),
          child: LinearProgressIndicator(value: pct, backgroundColor: Colors.black12, color: barColor, minHeight: 8),
        ),
        const SizedBox(height: 8),
        if (!eligible)
          const Text('Reach the target to post public challenges. Earn points: invite pals (+5), complete challies (+10), deposit funds (+0.05/M), get likes (+2) & comments (+1)', style: TextStyle(color: Colors.black38, fontSize: 11)),
        if (vrStatus != 'APPROVED') ...[
          const SizedBox(height: 10),
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              icon: const Icon(Icons.verified_outlined, size: 16),
              label: const Text('Verify ID — needed to withdraw'),
              style: ElevatedButton.styleFrom(backgroundColor: kCoral, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12))),
              onPressed: () => Navigator.push(context, MaterialPageRoute(builder: (_) => VerificationScreen(scoreData: _scoreData!))).then((ok) { if (ok == true) { widget.onRefresh(); _loadScore(); } }),
            ),
          ),
        ],
      ]),
    );
  }

  Widget _actionCard(BuildContext context, IconData icon, String label, Color color, VoidCallback onTap) {
    return Expanded(child: GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 16),
        decoration: BoxDecoration(
          color: color.withOpacity(0.08),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: color.withOpacity(0.25)),
        ),
        child: Column(children: [
          Icon(icon, color: color, size: 28),
          const SizedBox(height: 6),
          Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.w600), textAlign: TextAlign.center),
        ]),
      ),
    ));
  }
}
