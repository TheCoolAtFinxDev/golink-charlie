import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';
import 'package:golink_app/screens/challenge_detail_screen.dart';

class SocialFeedScreen extends StatefulWidget {
  const SocialFeedScreen({super.key});

  @override
  State<SocialFeedScreen> createState() => _SocialFeedScreenState();
}

class _SocialFeedScreenState extends State<SocialFeedScreen> {
  List<dynamic> _challenges = [];
  bool _loading = true;
  String? _myId;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final futures = await Future.wait([ApiService.getPublicChallenges(), ApiService.getMe()]);
      final challenges = futures[0] as List<dynamic>;
      final me = futures[1] as Map<String, dynamic>;
      if (mounted) setState(() { _challenges = challenges; _myId = me['id'] as String; _loading = false; });
    } catch (e) {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) return const Center(child: CircularProgressIndicator());

    if (_challenges.isEmpty) {
      return Center(child: Column(mainAxisSize: MainAxisSize.min, children: [
        Icon(Icons.public_off, size: 56, color: Colors.black26),
        const SizedBox(height: 16),
        const Text('No public challies yet', style: TextStyle(color: Colors.black38, fontSize: 15)),
        const SizedBox(height: 8),
        const Text('Verified users can make their 1v1 challies public', style: TextStyle(color: Colors.black26, fontSize: 13), textAlign: TextAlign.center),
      ]));
    }

    return RefreshIndicator(
      onRefresh: _load,
      child: ListView.builder(
        padding: const EdgeInsets.fromLTRB(16, 16, 16, 100),
        itemCount: _challenges.length,
        itemBuilder: (ctx, i) => _ChallengeCard(challenge: _challenges[i], myId: _myId!, onRefresh: _load),
      ),
    );
  }
}

class _ChallengeCard extends StatelessWidget {
  final Map<String, dynamic> challenge;
  final String myId;
  final VoidCallback onRefresh;
  const _ChallengeCard({required this.challenge, required this.myId, required this.onRefresh});

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final sender   = challenge['sender']   as Map<String, dynamic>;
    final receiver = challenge['receiver'] as Map<String, dynamic>;
    final match    = challenge['match']    as Map<String, dynamic>;
    final isTrending   = challenge['isTrending'] == true;
    final trendingScore = (challenge['trendingScore'] as num?)?.toDouble() ?? 0.0;
    final followerPot  = (challenge['followerPot'] as num?)?.toDouble() ?? 0.0;
    final followerCount = (challenge['followerCount'] as num?)?.toInt() ?? 0;
    final myFollow  = challenge['myFollow'];
    final breakdown = challenge['breakdown'] as Map<String, dynamic>?;
    final status    = challenge['status'] as String;

    final senderPot   = (breakdown?[sender['id']] as num?)?.toDouble()   ?? 0.0;
    final receiverPot = (breakdown?[receiver['id']] as num?)?.toDouble() ?? 0.0;
    final totalBreak  = senderPot + receiverPot;

    final isParticipant = myId == sender['id'] || myId == receiver['id'];
    final hasBacked = myFollow != null;
    final isResolved = status == 'RESOLVED';

    Color statusColor = isResolved ? Colors.grey : (status == 'ACCEPTED' ? Colors.green : Colors.orange);

    return GestureDetector(
      onTap: () => Navigator.push(
        context,
        MaterialPageRoute(builder: (_) => ChallengeDetailScreen(challengeId: challenge['id'] as String)),
      ).then((_) => onRefresh()),
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: cs.surface.withOpacity(0.6),
          borderRadius: BorderRadius.circular(18),
          border: Border.all(color: isTrending ? Colors.orange.withOpacity(0.5) : Colors.black12, width: isTrending ? 1.5 : 1),
          boxShadow: isTrending ? [BoxShadow(color: Colors.orange.withOpacity(0.12), blurRadius: 16)] : [],
        ),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [

          // Header: trending badge + match
          Row(children: [
            if (isTrending) ...[
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(color: Colors.orange.withOpacity(0.15), borderRadius: BorderRadius.circular(8), border: Border.all(color: Colors.orange.withOpacity(0.4))),
                child: Row(mainAxisSize: MainAxisSize.min, children: [
                  const Icon(Icons.local_fire_department, color: Colors.orange, size: 13),
                  const SizedBox(width: 4),
                  const Text('TRENDING', style: TextStyle(color: Colors.orange, fontSize: 10, fontWeight: FontWeight.bold)),
                  const SizedBox(width: 4),
                  Text('${trendingScore.toStringAsFixed(0)} pts', style: const TextStyle(color: Colors.orange, fontSize: 9)),
                ]),
              ),
              const SizedBox(width: 8),
            ],
            Expanded(child: Text(
              '${match['homeTeam']} vs ${match['awayTeam']}',
              style: const TextStyle(color: Colors.black54, fontSize: 11),
              overflow: TextOverflow.ellipsis,
            )),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
              decoration: BoxDecoration(color: statusColor.withOpacity(0.15), borderRadius: BorderRadius.circular(8)),
              child: Text(status, style: TextStyle(color: statusColor, fontSize: 10, fontWeight: FontWeight.bold)),
            ),
          ]),
          const SizedBox(height: 12),

          // Challengers row
          Row(children: [
            _participantChip(sender, cs),
            Expanded(child: Center(child: Column(children: [
              const Text('VS', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 12, color: Colors.black38)),
              Text('M ${(challenge['wagerAmount'] as num).toStringAsFixed(0)} each', style: const TextStyle(color: Colors.black38, fontSize: 10)),
            ]))),
            _participantChip(receiver, cs),
          ]),
          const SizedBox(height: 14),

          // Backing bar
          if (followerCount > 0 || followerPot > 0) ...[
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Text('${sender['username']}  ${totalBreak > 0 ? '${(senderPot / totalBreak * 100).round()}%' : ''}', style: const TextStyle(color: Colors.black54, fontSize: 11)),
              Text('${receiver['username']}  ${totalBreak > 0 ? '${(receiverPot / totalBreak * 100).round()}%' : ''}', style: const TextStyle(color: Colors.black54, fontSize: 11)),
            ]),
            const SizedBox(height: 6),
            ClipRRect(
              borderRadius: BorderRadius.circular(4),
              child: Row(children: [
                Flexible(flex: totalBreak > 0 ? (senderPot * 100 ~/ totalBreak).clamp(1, 99) : 50, child: Container(height: 8, color: cs.primary)),
                Flexible(flex: totalBreak > 0 ? (receiverPot * 100 ~/ totalBreak).clamp(1, 99) : 50, child: Container(height: 8, color: Colors.orange)),
              ]),
            ),
            const SizedBox(height: 8),
            Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
              Text('$followerCount backers', style: const TextStyle(color: Colors.black38, fontSize: 11)),
              Text('Pot: M ${followerPot.toStringAsFixed(2)}', style: TextStyle(color: cs.primary, fontWeight: FontWeight.w600, fontSize: 11)),
            ]),
            const SizedBox(height: 10),
          ],

          // Action row
          if (!isParticipant && !isResolved)
            Row(children: [
              if (hasBacked) ...[
                Icon(Icons.check_circle, color: Colors.green, size: 16),
                const SizedBox(width: 6),
                Text('Backed ${(myFollow['supportedId'] == sender['id'] ? sender['username'] : receiver['username'])}  •  M ${(myFollow['amount'] as num).toStringAsFixed(2)}', style: const TextStyle(color: Colors.green, fontSize: 12)),
              ] else ...[
                Expanded(child: _backButton(context, challenge['id'] as String, sender, cs)),
                const SizedBox(width: 8),
                Expanded(child: _backButton(context, challenge['id'] as String, receiver, cs, primary: false)),
              ],
            ]),

          if (isParticipant && !isResolved) ...[
            const Divider(color: Colors.black12, height: 16),
            Row(children: [
              const Icon(Icons.person, size: 14, color: Colors.black38),
              const SizedBox(width: 6),
              const Text('You are a participant', style: TextStyle(color: Colors.black38, fontSize: 12)),
            ]),
          ],
        ]),
      ),
    );
  }

  Widget _participantChip(Map<String, dynamic> user, ColorScheme cs) {
    final isVerified = user['isVerified'] == true;
    return Row(mainAxisSize: MainAxisSize.min, children: [
      CircleAvatar(radius: 14, backgroundColor: cs.primary.withOpacity(0.2), child: Text((user['username'] as String)[0].toUpperCase(), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 12))),
      const SizedBox(width: 6),
      Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Row(children: [
          Text(user['username'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13)),
          if (isVerified) ...[const SizedBox(width: 3), const Icon(Icons.verified, color: Colors.blue, size: 13)],
        ]),
      ]),
    ]);
  }

  Widget _backButton(BuildContext context, String challengeId, Map<String, dynamic> user, ColorScheme cs, {bool primary = true}) {
    final color = primary ? cs.primary : Colors.orange;
    return GestureDetector(
      onTap: () => _showBackDialog(context, challengeId, user, color),
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 8, horizontal: 12),
        decoration: BoxDecoration(
          color: color.withOpacity(0.1),
          borderRadius: BorderRadius.circular(10),
          border: Border.all(color: color.withOpacity(0.4)),
        ),
        child: Center(child: Text('Back ${user['username']}', style: TextStyle(color: color, fontWeight: FontWeight.bold, fontSize: 12))),
      ),
    );
  }

  void _showBackDialog(BuildContext context, String challengeId, Map<String, dynamic> user, Color color) {
    final amtCtrl = TextEditingController();
    showDialog(
      context: context,
      builder: (ctx) => AlertDialog(
        backgroundColor: Colors.white,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
        title: Row(children: [
          const Icon(Icons.sports_soccer, size: 20),
          const SizedBox(width: 8),
          Expanded(child: Text('Back @${user['username']}', style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16))),
        ]),
        content: Column(mainAxisSize: MainAxisSize.min, children: [
          Text('Min entry: M ${(challenge['minFollowerBet'] as num).toStringAsFixed(2)}', style: const TextStyle(color: Colors.black54, fontSize: 13)),
          const SizedBox(height: 14),
          TextField(
            controller: amtCtrl,
            keyboardType: const TextInputType.numberWithOptions(decimal: true),
            decoration: InputDecoration(
              labelText: 'Entry Amount (M)',
              prefixText: 'M ',
              filled: true,
              fillColor: Colors.black.withOpacity(0.04),
              border: OutlineInputBorder(borderRadius: BorderRadius.circular(12), borderSide: BorderSide.none),
            ),
          ),
        ]),
        actions: [
          TextButton(onPressed: () => Navigator.pop(ctx), child: const Text('Cancel')),
          ElevatedButton(
            style: ElevatedButton.styleFrom(backgroundColor: color, foregroundColor: Colors.white, shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10))),
            onPressed: () async {
              final amt = double.tryParse(amtCtrl.text);
              if (amt == null || amt <= 0) return;
              Navigator.pop(ctx);
              try {
                await ApiService.backChallenge(challengeId, user['id'] as String, amt);
                if (context.mounted) {
                  AppDialog.success(context, title: 'Backed!', message: 'You backed @${user['username']} with M ${amt.toStringAsFixed(2)}');
                  onRefresh();
                }
              } catch (e) {
                if (context.mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
              }
            },
            child: const Text('Confirm'),
          ),
        ],
      ),
    );
  }
}
