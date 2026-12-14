import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';

class ChallengeDetailScreen extends StatefulWidget {
  final String challengeId;
  const ChallengeDetailScreen({super.key, required this.challengeId});

  @override
  State<ChallengeDetailScreen> createState() => _ChallengeDetailScreenState();
}

class _ChallengeDetailScreenState extends State<ChallengeDetailScreen> {
  Map<String, dynamic>? _challenge;
  bool _loading = true;
  bool _querying = false;
  Map<String, dynamic>? _liveScore;
  final _commentCtrl = TextEditingController();
  bool _submittingComment = false;
  Map<String, dynamic>? _me;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _commentCtrl.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    setState(() => _loading = true);
    try {
      final results = await Future.wait([ApiService.getChallenge(widget.challengeId), ApiService.getMe()]);
      if (mounted) setState(() { _challenge = results[0] as Map<String, dynamic>; _me = results[1] as Map<String, dynamic>; _loading = false; });
    } catch (e) {
      if (mounted) {
        setState(() => _loading = false);
        AppDialog.error(context, title: 'Error', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  Future<void> _togglePublic() async {
    final c = _challenge!;
    final newPublic = !(c['isPublic'] == true);
    if (newPublic) {
      // Show a min-bet dialog
      double minBet = (c['minFollowerBet'] as num?)?.toDouble() ?? 5.0;
      final ctrl = TextEditingController(text: minBet.toStringAsFixed(0));
      final confirmed = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          backgroundColor: Colors.white,
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
          title: const Text('Make Challie Public', style: TextStyle(fontWeight: FontWeight.bold)),
          content: Column(mainAxisSize: MainAxisSize.min, children: [
            const Text('Anyone can back either side. Set the minimum entry:'),
            const SizedBox(height: 14),
            TextField(controller: ctrl, keyboardType: const TextInputType.numberWithOptions(decimal: true),
              decoration: InputDecoration(labelText: 'Min Entry (M)', prefixText: 'M ', filled: true, fillColor: Colors.black.withOpacity(0.04), border: const OutlineInputBorder())),
          ]),
          actions: [
            TextButton(onPressed: () => Navigator.pop(ctx, false), child: const Text('Cancel')),
            ElevatedButton(style: ElevatedButton.styleFrom(backgroundColor: Colors.blue), onPressed: () { minBet = double.tryParse(ctrl.text) ?? minBet; Navigator.pop(ctx, true); }, child: const Text('Make Public')),
          ],
        ),
      ) ?? false;
      if (!confirmed || !mounted) return;
      try {
        await ApiService.setChallengeVisibility(widget.challengeId, isPublic: true, minFollowerBet: double.tryParse(ctrl.text));
        await _load();
        if (mounted) AppDialog.success(context, title: 'Public!', message: 'Your challenge is now on the Social feed.');
      } catch (e) {
        if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    } else {
      final ok = await AppDialog.confirm(context, title: 'Make Private', message: 'Remove this challenge from the public feed?', confirmLabel: 'Yes');
      if (!ok || !mounted) return;
      try {
        await ApiService.setChallengeVisibility(widget.challengeId, isPublic: false);
        await _load();
      } catch (e) {
        if (mounted) AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  Future<void> _queryScore() async {
    final confirmed = await AppDialog.confirm(
      context,
      title: 'Query Live Score',
      message: 'This will charge M 0.55 from your wallet for a live score update.',
      confirmLabel: 'Pay & Query',
    );
    if (!confirmed || !mounted) return;
    setState(() => _querying = true);
    try {
      final result = await ApiService.queryLiveScore(widget.challengeId);
      if (mounted) setState(() { _liveScore = result; _querying = false; });
    } catch (e) {
      if (mounted) {
        setState(() => _querying = false);
        AppDialog.error(context, title: 'Query Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  Future<void> _toggleLike() async {
    try {
      await ApiService.toggleLike(widget.challengeId);
      await _load();
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Error', message: e.toString().replaceFirst('Exception: ', ''));
    }
  }

  Future<void> _submitComment() async {
    final text = _commentCtrl.text.trim();
    if (text.isEmpty) return;
    setState(() => _submittingComment = true);
    try {
      await ApiService.addComment(widget.challengeId, text);
      _commentCtrl.clear();
      await _load();
    } catch (e) {
      if (mounted) AppDialog.error(context, title: 'Error', message: e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _submittingComment = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: const Text('Challie Slip'),
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : _challenge == null
              ? const Center(child: Text('Challenge not found'))
              : _buildContent(cs),
    );
  }

  Widget _buildContent(ColorScheme cs) {
    final c = _challenge!;
    final match = c['match'] as Map<String, dynamic>;
    final sender = c['sender'] as Map<String, dynamic>;
    final receiver = c['receiver'] as Map<String, dynamic>;
    final status = c['status'] as String;
    final prediction = c['prediction'] as String;
    final wager = (c['wagerAmount'] as num).toDouble();
    final result = c['result'] as String?;
    final comments = (c['comments'] as List<dynamic>?) ?? [];
    final likes = (c['likes'] as List<dynamic>?) ?? [];
    final isPublic = c['isPublic'] == true;
    final isTrending = c['isTrending'] == true;
    final followerPot = (c['followerPot'] as num?)?.toDouble() ?? 0.0;
    final followerCount = (c['followerCount'] as num?)?.toInt() ?? 0;
    final myId = _me?['id'] as String?;
    final amIVerified = _me?['isVerified'] == true || _me?['isAdmin'] == true;
    final amIParticipant = myId != null && (sender['id'] == myId || receiver['id'] == myId);
    final matchStatus = match['status'] as String;
    final canQueryScore = match['apiFootballId'] != null && (matchStatus == 'LIVE' || matchStatus == 'SCHEDULED');

    return SingleChildScrollView(
      padding: const EdgeInsets.all(20),
      child: Column(children: [
        // Match card
        _card(cs, Column(children: [
          Row(children: [
            _badge(match['tournament'] as String? ?? 'Match', cs.primary),
            const Spacer(),
            _badge(_matchLabel(matchStatus), _statusColor(matchStatus)),
          ]),
          const SizedBox(height: 20),
          Row(children: [
            Expanded(child: Column(children: [
              const Icon(Icons.home, size: 22, color: Colors.blue),
              const SizedBox(height: 8),
              Text(match['homeTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center),
              const Text('HOME', style: TextStyle(fontSize: 10, color: Colors.blue)),
            ])),
            Column(children: [
              const Text('VS', style: TextStyle(fontWeight: FontWeight.w900, fontSize: 20, color: Colors.black54)),
              const SizedBox(height: 4),
              if (match['outcome'] != null)
                Text((match['outcome'] as String).replaceAll('_', ' '), style: const TextStyle(color: Colors.green, fontSize: 11)),
            ]),
            Expanded(child: Column(children: [
              const Icon(Icons.flight_land, size: 22, color: Colors.orange),
              const SizedBox(height: 8),
              Text(match['awayTeam'] as String, style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16), textAlign: TextAlign.center),
              const Text('AWAY', style: TextStyle(fontSize: 10, color: Colors.orange)),
            ])),
          ]),
          const SizedBox(height: 14),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            Icon(Icons.schedule, size: 13, color: cs.onSurface.withOpacity(0.45)),
            const SizedBox(width: 5),
            Text(_fmtDate(match['startTime'] as String?), style: TextStyle(fontSize: 12, color: cs.onSurface.withOpacity(0.55))),
          ]),
        ])),
        const SizedBox(height: 16),

        // Challenge details
        _card(cs, Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          _row('From', sender['username'] as String),
          const Divider(color: Colors.black12, height: 20),
          _row('To', receiver['username'] as String),
          const Divider(color: Colors.black12, height: 20),
          _row('Prediction', prediction.replaceAll('_', ' ')),
          const Divider(color: Colors.black12, height: 20),
          _row('Wager', wager > 0 ? 'M ${wager.toStringAsFixed(2)}' : 'No wager'),
          if (wager > 0) ...[
            const Divider(color: Colors.black12, height: 20),
            _row('Pot (if won)', 'M ${(wager * 2 * 0.9).toStringAsFixed(2)}'),
          ],
          const Divider(color: Colors.black12, height: 20),
          _row('Status', status),
          if (result != null) ...[
            const Divider(color: Colors.black12, height: 20),
            _row('Result', result.replaceAll('_', ' '), color: result.contains('DRAW') ? Colors.orange : Colors.green),
          ],
        ])),
        const SizedBox(height: 16),

        // Public / Social card
        if (amIParticipant || isPublic)
          _card(cs, Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Row(children: [
              Icon(isPublic ? Icons.public : Icons.public_off, size: 18, color: isPublic ? Colors.green : Colors.black38),
              const SizedBox(width: 8),
              Text(isPublic ? 'Public Challie' : 'Private Challie', style: TextStyle(fontWeight: FontWeight.bold, color: isPublic ? Colors.green : Colors.black54)),
              if (isTrending) ...[
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(color: Colors.orange.withOpacity(0.15), borderRadius: BorderRadius.circular(8), border: Border.all(color: Colors.orange.withOpacity(0.4))),
                  child: Row(mainAxisSize: MainAxisSize.min, children: [const Icon(Icons.local_fire_department, color: Colors.orange, size: 12), const SizedBox(width: 3), const Text('TRENDING', style: TextStyle(color: Colors.orange, fontSize: 10, fontWeight: FontWeight.bold))]),
                ),
              ],
              const Spacer(),
              if (amIParticipant && amIVerified && status != 'RESOLVED' && status != 'CANCELLED' && status != 'DECLINED')
                Switch(value: isPublic, onChanged: (_) => _togglePublic(), activeColor: Colors.green),
            ]),
            if (isPublic) ...[
              const SizedBox(height: 10),
              Row(children: [
                Icon(Icons.people_outline, size: 14, color: cs.primary),
                const SizedBox(width: 6),
                Text('$followerCount backers  •  Pot: M ${followerPot.toStringAsFixed(2)}', style: TextStyle(color: cs.primary, fontSize: 13, fontWeight: FontWeight.w600)),
              ]),
            ],
            if (!isPublic && amIParticipant && !amIVerified)
              const Padding(
                padding: EdgeInsets.only(top: 8),
                child: Text('Get verified to make this challie public and earn backer kickbacks.', style: TextStyle(color: Colors.black38, fontSize: 12)),
              ),
          ])),
        if (amIParticipant || isPublic) const SizedBox(height: 16),

        // Live score section
        if (canQueryScore) ...[
          _card(cs, Column(children: [
            if (_liveScore != null) ...[
              Text('${_liveScore!['homeTeam']} ${_liveScore!['homeScore'] ?? '-'} — ${_liveScore!['awayScore'] ?? '-'} ${_liveScore!['awayTeam']}',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 18), textAlign: TextAlign.center),
              const SizedBox(height: 6),
              Text('${_liveScore!['status']}${_liveScore!['elapsed'] != null ? " (${_liveScore!['elapsed']}')" : ""}',
                  style: const TextStyle(color: Colors.black54, fontSize: 13)),
              const SizedBox(height: 16),
            ],
            SizedBox(
              width: double.infinity,
              child: ElevatedButton.icon(
                onPressed: _querying ? null : _queryScore,
                icon: _querying ? const SizedBox(width: 18, height: 18, child: CircularProgressIndicator(strokeWidth: 2)) : const Icon(Icons.refresh),
                label: Text(_liveScore != null ? 'Refresh Score  (M 0.55)' : 'Query Live Score  (M 0.55)'),
                style: ElevatedButton.styleFrom(
                  backgroundColor: Colors.red.shade700,
                  foregroundColor: Colors.white,
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                ),
              ),
            ),
          ])),
          const SizedBox(height: 16),
        ],

        // Likes & comments row
        Row(children: [
          GestureDetector(
            onTap: _toggleLike,
            child: Row(children: [
              Icon(Icons.thumb_up_outlined, color: cs.primary, size: 20),
              const SizedBox(width: 6),
              Text('${likes.length}', style: const TextStyle(fontWeight: FontWeight.w600)),
              const SizedBox(width: 4),
              const Text('Likes', style: TextStyle(color: Colors.black54, fontSize: 13)),
            ]),
          ),
          const SizedBox(width: 24),
          Icon(Icons.comment_outlined, color: cs.tertiary, size: 20),
          const SizedBox(width: 6),
          Text('${comments.length}', style: const TextStyle(fontWeight: FontWeight.w600)),
          const SizedBox(width: 4),
          const Text('Comments', style: TextStyle(color: Colors.black54, fontSize: 13)),
        ]),
        const SizedBox(height: 16),

        // Comments
        if (comments.isNotEmpty)
          _card(cs, Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text('Comments', style: TextStyle(fontWeight: FontWeight.bold, fontSize: 14)),
              const SizedBox(height: 12),
              ...comments.map((cmt) {
                final cm = cmt as Map<String, dynamic>;
                final u = cm['user'] as Map<String, dynamic>;
                return Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Row(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    CircleAvatar(radius: 16, backgroundColor: cs.primary.withOpacity(0.3), child: Text((u['username'] as String)[0].toUpperCase(), style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 13))),
                    const SizedBox(width: 10),
                    Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                      Row(children: [
                        Text(u['username'] as String, style: const TextStyle(fontWeight: FontWeight.w600, fontSize: 13)),
                        if (u['isVerified'] == true) ...[const SizedBox(width: 4), const Icon(Icons.verified, color: Colors.blue, size: 13)],
                      ]),
                      const SizedBox(height: 2),
                      Text(cm['content'] as String, style: const TextStyle(color: Colors.black87, fontSize: 13)),
                    ])),
                  ]),
                );
              }),
            ],
          )),
        const SizedBox(height: 16),

        // Add comment
        _card(cs, Row(children: [
          Expanded(
            child: TextField(
              controller: _commentCtrl,
              decoration: InputDecoration(
                hintText: 'Add a comment…',
                hintStyle: const TextStyle(color: Colors.black38),
                border: InputBorder.none,
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(vertical: 8),
              ),
              style: const TextStyle(fontSize: 14),
            ),
          ),
          _submittingComment
              ? const SizedBox(width: 24, height: 24, child: CircularProgressIndicator(strokeWidth: 2))
              : IconButton(
                  onPressed: _submitComment,
                  icon: Icon(Icons.send_rounded, color: cs.primary),
                ),
        ])),
        const SizedBox(height: 20),
      ]),
    );
  }

  Widget _card(ColorScheme cs, Widget child) => Container(
    width: double.infinity,
    padding: const EdgeInsets.all(18),
    decoration: BoxDecoration(
      color: cs.surface.withOpacity(0.6),
      borderRadius: BorderRadius.circular(18),
      border: Border.all(color: Colors.black12),
    ),
    child: child,
  );

  Widget _badge(String label, Color color) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
    decoration: BoxDecoration(color: color.withOpacity(0.15), borderRadius: BorderRadius.circular(20)),
    child: Text(label, style: TextStyle(color: color, fontSize: 11, fontWeight: FontWeight.bold)),
  );

  Widget _row(String label, String value, {Color? color}) => Row(
    mainAxisAlignment: MainAxisAlignment.spaceBetween,
    children: [
      Text(label, style: const TextStyle(color: Colors.black54, fontSize: 13)),
      Text(value, style: TextStyle(fontWeight: FontWeight.w600, fontSize: 14, color: color)),
    ],
  );

  String _fmtDate(String? iso) {
    if (iso == null) return 'TBD';
    try {
      final d = DateTime.parse(iso).toLocal();
      final months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      final hh = d.hour.toString().padLeft(2,'0');
      final mm = d.minute.toString().padLeft(2,'0');
      return '${d.day} ${months[d.month - 1]} ${d.year}  $hh:$mm';
    } catch (_) { return iso!; }
  }

  String _matchLabel(String s) {
    switch (s) {
      case 'SCHEDULED': return 'Upcoming';
      case 'LIVE':      return 'Live';
      case 'FINISHED':  return 'Completed';
      case 'CANCELLED': return 'Cancelled';
      default:          return s;
    }
  }

  Color _statusColor(String s) {
    switch (s) {
      case 'LIVE':      return Colors.red;
      case 'FINISHED':  return Colors.green;
      case 'CANCELLED': return Colors.grey;
      default:          return Colors.blue;
    }
  }
}
