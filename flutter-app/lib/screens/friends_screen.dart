import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';
import 'package:golink_app/screens/friend_profile_screen.dart';

class FriendsScreen extends StatefulWidget {
  const FriendsScreen({super.key});
  @override
  State<FriendsScreen> createState() => _FriendsScreenState();
}

class _FriendsScreenState extends State<FriendsScreen> with SingleTickerProviderStateMixin {
  late TabController _tabController;

  @override
  void initState() {
    super.initState();
    _tabController = TabController(length: 3, vsync: this);
  }

  @override
  void dispose() {
    _tabController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Column(
      children: [
        Container(
          color: Colors.white,
          child: TabBar(
            controller: _tabController,
            tabs: const [
              Tab(text: 'Friends'),
              Tab(text: 'Requests'),
              Tab(text: 'Search'),
            ],
            indicatorColor: cs.primary,
            labelColor: cs.primary,
            unselectedLabelColor: Colors.white54,
          ),
        ),
        Expanded(
          child: IndexedStack(
            index: _tabController.index,
            children: const [
              _FriendsList(),
              _RequestsList(),
              _SearchUsers(),
            ],
          ),
        ),
      ],
    );
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _tabController.addListener(() => setState(() {}));
  }
}

// ── Friends list ─────────────────────────────────────────────────────────────

class _FriendsList extends StatefulWidget {
  const _FriendsList();
  @override
  State<_FriendsList> createState() => _FriendsListState();
}

class _FriendsListState extends State<_FriendsList> {
  List<dynamic> _friends = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _error = null; });
    try {
      final friends = await ApiService.getFriends();
      setState(() { _friends = friends; _loading = false; });
    } catch (e) {
      setState(() { _loading = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)));

    return RefreshIndicator(
      onRefresh: _load,
      child: _friends.isEmpty
          ? ListView(children: [
              const SizedBox(height: 100),
              Center(child: Column(children: [
                Icon(Icons.people_outline, size: 64, color: cs.onSurface.withOpacity(0.3)),
                const SizedBox(height: 16),
                Text('No friends yet', style: TextStyle(color: cs.onSurface.withOpacity(0.5))),
                const SizedBox(height: 8),
                Text('Search for players to add', style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.3))),
              ])),
            ])
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _friends.length,
              itemBuilder: (ctx, i) => _friendTile(_friends[i] as Map<String, dynamic>, cs),
            ),
    );
  }

  Widget _friendTile(Map<String, dynamic> friend, ColorScheme cs) {
    final userId = friend['id'] as String;
    final username = friend['username'] as String;
    return GestureDetector(
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => FriendProfileScreen(userId: userId, username: username))),
      child: Container(
        margin: const EdgeInsets.only(bottom: 10),
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
        decoration: BoxDecoration(
          color: cs.surface.withOpacity(0.5),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: cs.primary.withOpacity(0.2)),
        ),
        child: Row(children: [
          CircleAvatar(
            radius: 22,
            backgroundColor: cs.primary.withOpacity(0.2),
            child: Text(username.substring(0, 1).toUpperCase(), style: TextStyle(color: cs.primary, fontWeight: FontWeight.bold)),
          ),
          const SizedBox(width: 14),
          Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Text(username, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
            const Text('Tap to view profile', style: TextStyle(fontSize: 11, color: Colors.white38)),
          ])),
          Icon(Icons.arrow_forward_ios, color: cs.onSurface.withOpacity(0.3), size: 14),
        ]),
      ),
    );
  }
}

// ── Friend requests ───────────────────────────────────────────────────────────

class _RequestsList extends StatefulWidget {
  const _RequestsList();
  @override
  State<_RequestsList> createState() => _RequestsListState();
}

class _RequestsListState extends State<_RequestsList> {
  List<dynamic> _requests = [];
  bool _loading = true;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() { _error = null; });
    try {
      final requests = await ApiService.getFriendRequests();
      setState(() { _requests = requests; _loading = false; });
    } catch (e) {
      setState(() { _loading = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  Future<void> _respond(String id, String action) async {
    try {
      await ApiService.respondFriendRequest(id, action);
      await _load();
      if (mounted) {
        if (action == 'ACCEPTED') {
          AppDialog.success(context, title: 'Friend Added!', message: 'You can now challenge each other.');
        } else {
          AppDialog.warning(context, title: 'Request Declined');
        }
      }
    } catch (e) {
      if (mounted) {
        AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    if (_loading) return const Center(child: CircularProgressIndicator());
    if (_error != null) return Center(child: Text(_error!, style: const TextStyle(color: Colors.redAccent)));

    return RefreshIndicator(
      onRefresh: _load,
      child: _requests.isEmpty
          ? ListView(children: [
              const SizedBox(height: 100),
              Center(child: Column(children: [
                Icon(Icons.mark_email_unread_outlined, size: 64, color: cs.onSurface.withOpacity(0.3)),
                const SizedBox(height: 16),
                Text('No pending requests', style: TextStyle(color: cs.onSurface.withOpacity(0.5))),
              ])),
            ])
          : ListView.builder(
              padding: const EdgeInsets.all(16),
              itemCount: _requests.length,
              itemBuilder: (ctx, i) => _requestTile(_requests[i] as Map<String, dynamic>, cs),
            ),
    );
  }

  Widget _requestTile(Map<String, dynamic> req, ColorScheme cs) {
    final requester = req['requester'] as Map<String, dynamic>?;
    final username = requester?['username'] ?? req['requesterId'] ?? '?';
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: cs.surface.withOpacity(0.5),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: cs.primary.withOpacity(0.2)),
      ),
      child: Row(children: [
        CircleAvatar(
          radius: 22,
          backgroundColor: Colors.orange.withOpacity(0.2),
          child: Text(
            username.toString().substring(0, 1).toUpperCase(),
            style: const TextStyle(color: Colors.orange, fontWeight: FontWeight.bold),
          ),
        ),
        const SizedBox(width: 14),
        Expanded(child: Text(username.toString(), style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14))),
        Row(children: [
          IconButton(
            icon: const Icon(Icons.check_circle_outline, color: Colors.green),
            tooltip: 'Accept',
            onPressed: () => _respond(req['id'] as String, 'ACCEPTED'),
          ),
          IconButton(
            icon: const Icon(Icons.cancel_outlined, color: Colors.red),
            tooltip: 'Decline',
            onPressed: () => _respond(req['id'] as String, 'REJECTED'),
          ),
        ]),
      ]),
    );
  }
}

// ── Search users ──────────────────────────────────────────────────────────────

class _SearchUsers extends StatefulWidget {
  const _SearchUsers();
  @override
  State<_SearchUsers> createState() => _SearchUsersState();
}

class _SearchUsersState extends State<_SearchUsers> {
  final _searchCtrl = TextEditingController();
  List<dynamic> _results = [];
  bool _searching = false;
  String? _error;
  final Set<String> _pending = {};

  @override
  void dispose() {
    _searchCtrl.dispose();
    super.dispose();
  }

  Future<void> _search(String query) async {
    if (query.trim().isEmpty) {
      setState(() { _results = []; });
      return;
    }
    setState(() { _searching = true; _error = null; });
    try {
      final results = await ApiService.searchUsers(query.trim());
      setState(() { _results = results; _searching = false; });
    } catch (e) {
      setState(() { _searching = false; _error = e.toString().replaceFirst('Exception: ', ''); });
    }
  }

  Future<void> _sendRequest(String userId) async {
    setState(() => _pending.add(userId));
    try {
      await ApiService.sendFriendRequest(userId);
      if (mounted) {
        AppDialog.success(context, title: 'Request Sent!', message: 'They\'ll see your request in the Friends tab.');
      }
    } catch (e) {
      setState(() => _pending.remove(userId));
      if (mounted) {
        AppDialog.error(context, title: 'Could Not Send', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Column(
      children: [
        Padding(
          padding: const EdgeInsets.all(16),
          child: TextField(
            controller: _searchCtrl,
            onChanged: _search,
            decoration: InputDecoration(
              hintText: 'Search by username...',
              prefixIcon: const Icon(Icons.search),
              suffixIcon: _searching ? const Padding(padding: EdgeInsets.all(12), child: SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))) : null,
              filled: true,
              fillColor: cs.surface.withOpacity(0.5),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide.none),
              enabledBorder: OutlineInputBorder(borderRadius: BorderRadius.circular(14), borderSide: BorderSide(color: cs.primary.withOpacity(0.3))),
            ),
          ),
        ),
        if (_error != null)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            child: Text(_error!, style: const TextStyle(color: Colors.redAccent, fontSize: 13)),
          ),
        Expanded(
          child: ListView.builder(
            padding: const EdgeInsets.symmetric(horizontal: 16),
            itemCount: _results.length,
            itemBuilder: (ctx, i) => _resultTile(_results[i] as Map<String, dynamic>, cs),
          ),
        ),
      ],
    );
  }

  Widget _resultTile(Map<String, dynamic> user, ColorScheme cs) {
    final userId = user['id'] as String;
    final username = user['username'] as String;
    final alreadySent = _pending.contains(userId);
    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 12),
      decoration: BoxDecoration(
        color: cs.surface.withOpacity(0.5),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: cs.primary.withOpacity(0.2)),
      ),
      child: Row(children: [
        CircleAvatar(
          radius: 22,
          backgroundColor: cs.primary.withOpacity(0.2),
          child: Text(username.substring(0, 1).toUpperCase(), style: TextStyle(color: cs.primary, fontWeight: FontWeight.bold)),
        ),
        const SizedBox(width: 14),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Text(username, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 14)),
          if (user['email'] != null)
            Text(user['email'] as String, style: TextStyle(fontSize: 11, color: cs.onSurface.withOpacity(0.5))),
        ])),
        alreadySent
            ? const Icon(Icons.check, color: Colors.green, size: 20)
            : IconButton(
                icon: Icon(Icons.person_add_outlined, color: cs.primary),
                tooltip: 'Add friend',
                onPressed: () => _sendRequest(userId),
              ),
      ]),
    );
  }
}
