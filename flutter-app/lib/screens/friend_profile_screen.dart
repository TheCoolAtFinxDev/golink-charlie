import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/screens/challenge_detail_screen.dart';
import 'package:golink_app/utils/app_dialog.dart';

class FriendProfileScreen extends StatefulWidget {
  final String userId;
  final String username;
  const FriendProfileScreen({super.key, required this.userId, required this.username});

  @override
  State<FriendProfileScreen> createState() => _FriendProfileScreenState();
}

class _FriendProfileScreenState extends State<FriendProfileScreen> {
  Map<String, dynamic>? _profile;
  bool _loading = true;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final data = await ApiService.getUserProfile(widget.userId);
      if (mounted) setState(() { _profile = data; _loading = false; });
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Error', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(title: Text(widget.username)),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _profile == null
              ? const Center(child: Text('Profile not found'))
              : _buildContent(cs),
    );
  }

  Widget _buildContent(ColorScheme cs) {
    final user = _profile!['user'] as Map<String, dynamic>;
    final challenges = (_profile!['sharedChallenges'] as List<dynamic>?) ?? [];
    final bio = user['bio'] as String?;
    final favTeams = user['favoriteTeams'] as String?;

    return RefreshIndicator(
      onRefresh: _load,
      child: SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          // Profile header
          Center(child: Column(children: [
            CircleAvatar(
              radius: 44,
              backgroundColor: cs.primary.withOpacity(0.25),
              child: Text((user['username'] as String)[0].toUpperCase(), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 38, color: Colors.white)),
            ),
            const SizedBox(height: 14),
            Text(user['username'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 22)),
            if (bio != null && bio.isNotEmpty) ...[
              const SizedBox(height: 6),
              Text(bio, style: const TextStyle(color: Colors.black54, fontSize: 14), textAlign: TextAlign.center),
            ],
          ])),
          const SizedBox(height: 20),

          // Favorite teams
          if (favTeams != null && favTeams.isNotEmpty) ...[
            const Text('Favourite Teams', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14, color: Colors.black54)),
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: favTeams.split(',').where((t) => t.trim().isNotEmpty).map((team) => Container(
                padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 6),
                decoration: BoxDecoration(
                  color: cs.primary.withOpacity(0.12),
                  borderRadius: BorderRadius.circular(20),
                  border: Border.all(color: cs.primary.withOpacity(0.3)),
                ),
                child: Text(team.trim(), style: TextStyle(color: cs.primary, fontSize: 13, fontWeight: FontWeight.w600)),
              )).toList(),
            ),
            const SizedBox(height: 24),
          ],

          // Shared challenges
          Row(children: [
            Text('Challenges Together', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            const Spacer(),
            Text('${challenges.length}', style: TextStyle(color: cs.primary, fontWeight: FontWeight.bold)),
          ]),
          const SizedBox(height: 12),
          if (challenges.isEmpty)
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(24),
              decoration: BoxDecoration(
                color: cs.surface.withOpacity(0.4),
                borderRadius: BorderRadius.circular(16),
              ),
              child: const Column(children: [
                Icon(Icons.emoji_events_outlined, size: 40, color: Colors.black26),
                SizedBox(height: 8),
                Text('No challenges yet', style: TextStyle(color: Colors.black38)),
              ]),
            )
          else
            ...challenges.map((c) => _challengeCard(c as Map<String, dynamic>, cs)),
        ]),
      ),
    );
  }

  Widget _challengeCard(Map<String, dynamic> c, ColorScheme cs) {
    final match = c['match'] as Map<String, dynamic>;
    final sender = c['sender'] as Map<String, dynamic>;
    final receiver = c['receiver'] as Map<String, dynamic>;
    final status = c['status'] as String;
    final likes = (c['likes'] as List<dynamic>?) ?? [];
    final comments = (c['comments'] as List<dynamic>?) ?? [];
    final wager = (c['wagerAmount'] as num).toDouble();
    final statusColor = _statusColor(status);

    return GestureDetector(
      onTap: () => Navigator.push(context, MaterialPageRoute(builder: (_) => ChallengeDetailScreen(challengeId: c['id'] as String))),
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: cs.surface.withOpacity(0.55),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: statusColor.withOpacity(0.25)),
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          Row(children: [
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(color: statusColor.withOpacity(0.15), borderRadius: BorderRadius.circular(20)),
              child: Text(_challengeLabel(status), style: TextStyle(color: statusColor, fontSize: 11, fontWeight: FontWeight.bold)),
            ),
            const Spacer(),
            Text('${match['homeTeam']} vs ${match['awayTeam']}', style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600)),
          ]),
          const SizedBox(height: 10),
          Row(children: [
            Text('${sender['username']} → ${receiver['username']}', style: const TextStyle(color: Colors.black54, fontSize: 12)),
            const Spacer(),
            Text(wager > 0 ? 'M ${wager.toStringAsFixed(2)}' : 'Friendly', style: TextStyle(fontWeight: FontWeight.bold, color: cs.primary, fontSize: 13)),
          ]),
          const SizedBox(height: 8),
          Row(children: [
            Icon(Icons.thumb_up_outlined, size: 14, color: cs.onSurface.withOpacity(0.4)),
            const SizedBox(width: 4),
            Text('${likes.length}', style: const TextStyle(fontSize: 12, color: Colors.black54)),
            const SizedBox(width: 14),
            Icon(Icons.comment_outlined, size: 14, color: cs.onSurface.withOpacity(0.4)),
            const SizedBox(width: 4),
            Text('${comments.length}', style: const TextStyle(fontSize: 12, color: Colors.black54)),
            const Spacer(),
            const Text('View slip →', style: TextStyle(fontSize: 12, color: Colors.black38)),
          ]),
        ]),
      ),
    );
  }

  String _challengeLabel(String s) {
    switch (s) {
      case 'PENDING':   return 'New';
      case 'ACCEPTED':  return 'Running';
      case 'RESOLVED':  return 'Resolved';
      default:          return 'Cancelled';
    }
  }

  Color _statusColor(String s) {
    switch (s) {
      case 'PENDING':   return Colors.orange;
      case 'ACCEPTED':  return Colors.blue;
      case 'RESOLVED':  return Colors.green;
      default:          return Colors.grey;
    }
  }
}
