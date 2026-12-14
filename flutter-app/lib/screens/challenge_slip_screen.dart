import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/app_dialog.dart';

class ChallengeSlipScreen extends StatefulWidget {
  final Map<String, dynamic> preview;

  const ChallengeSlipScreen({super.key, required this.preview});

  @override
  State<ChallengeSlipScreen> createState() => _ChallengeSlipScreenState();
}

class _ChallengeSlipScreenState extends State<ChallengeSlipScreen> {
  bool _submitting = false;

  Future<void> _confirm() async {
    setState(() => _submitting = true);
    try {
      final match = widget.preview['match'] as Map<String, dynamic>;
      final receiver = widget.preview['receiver'] as Map<String, dynamic>;
      await ApiService.createChallenge(
        receiver['id'] as String,
        match['id'] as String,
        widget.preview['prediction'] as String,
        (widget.preview['wagerAmount'] as num).toDouble(),
      );
      if (!mounted) return;
      await AppDialog.success(context, title: 'Challenge Sent!', message: 'Your challenge has been sent to ${receiver['username']}.');
      if (mounted) Navigator.of(context).popUntil((r) => r.isFirst);
    } catch (e) {
      if (mounted) {
        setState(() => _submitting = false);
        AppDialog.error(context, title: 'Failed', message: e.toString().replaceFirst('Exception: ', ''));
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final match = widget.preview['match'] as Map<String, dynamic>;
    final sender = widget.preview['sender'] as Map<String, dynamic>;
    final receiver = widget.preview['receiver'] as Map<String, dynamic>;
    final prediction = (widget.preview['prediction'] as String).replaceAll('_', ' ');
    final wager = (widget.preview['wagerAmount'] as num).toDouble();
    final potential = (widget.preview['potentialWinnings'] as num).toDouble();
    final startTime = DateTime.tryParse(match['startTime'] as String? ?? '');
    final dateStr = startTime != null ? _fmtDate(startTime.toLocal()) : '—';

    return Scaffold(
      backgroundColor: Colors.white,
      appBar: AppBar(
        title: const Text('Challie Slip', style: TextStyle(fontWeight: FontWeight.bold)),
        leading: IconButton(icon: const Icon(Icons.arrow_back_ios_new), onPressed: () => Navigator.pop(context)),
      ),
      body: SingleChildScrollView(
        padding: const EdgeInsets.all(20),
        child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          // Header notice
          Container(
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: Colors.blue.withOpacity(0.1),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: Colors.blue.withOpacity(0.3)),
            ),
            child: Row(children: [
              const Icon(Icons.verified_outlined, color: Colors.blue, size: 20),
              const SizedBox(width: 10),
              const Expanded(child: Text('Match status verified live. Review the details below before confirming.',
                  style: TextStyle(color: Colors.blue, fontSize: 13))),
            ]),
          ),
          const SizedBox(height: 24),

          // Match card
          _section('Match', [
            _row(Icons.home, 'Home', match['homeTeam'] as String, Colors.blue),
            const SizedBox(height: 10),
            _row(Icons.flight_land, 'Away', match['awayTeam'] as String, Colors.orange),
            const SizedBox(height: 10),
            _row(Icons.calendar_today, 'Kickoff', dateStr, Colors.black54),
            const SizedBox(height: 10),
            _statusRow(match['status'] as String),
          ]),
          const SizedBox(height: 16),

          // Challenge details
          _section('Challenge Details', [
            _row(Icons.person, 'From', sender['username'] as String? ?? '—', cs.primary),
            const SizedBox(height: 10),
            _row(Icons.person_outline, 'To', receiver['username'] as String? ?? '—', Colors.black54),
            const SizedBox(height: 10),
            _row(Icons.sports_soccer, 'Prediction', prediction, Colors.black87),
          ]),
          const SizedBox(height: 16),

          // Wager & payout
          if (wager > 0)
            _section('Wager', [
              _row(Icons.lock_outline, 'Wager (locked)', 'M ${wager.toStringAsFixed(2)}', Colors.amber),
              const SizedBox(height: 10),
              _row(Icons.emoji_events_outlined, 'Potential win (90%)', 'M ${potential.toStringAsFixed(2)}', Colors.green),
              const SizedBox(height: 10),
              _row(Icons.info_outline, 'Platform fee', '10% of pot', Colors.black38),
            ]),
          if (wager == 0)
            _section('Wager', [
              _row(Icons.handshake_outlined, 'Type', 'Friendly (no wager)', Colors.black54),
            ]),

          const SizedBox(height: 32),

          // Confirm button
          SizedBox(
            width: double.infinity,
            child: ElevatedButton.icon(
              onPressed: _submitting ? null : _confirm,
              style: ElevatedButton.styleFrom(
                backgroundColor: cs.primary,
                foregroundColor: Colors.white,
                padding: const EdgeInsets.symmetric(vertical: 16),
                shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(16)),
              ),
              icon: _submitting
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                  : const Icon(Icons.send_outlined),
              label: Text(_submitting ? 'Sending…' : 'Confirm & Send Challie',
                  style: const TextStyle(fontWeight: FontWeight.bold, fontSize: 16)),
            ),
          ),
          const SizedBox(height: 12),
          SizedBox(
            width: double.infinity,
            child: TextButton(
              onPressed: _submitting ? null : () => Navigator.pop(context),
              child: const Text('Edit Challie', style: TextStyle(color: Colors.black54)),
            ),
          ),
        ]),
      ),
    );
  }

  String _fmtDate(DateTime d) {
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    final day = days[d.weekday - 1];
    final month = months[d.month - 1];
    final h = d.hour.toString().padLeft(2, '0');
    final m = d.minute.toString().padLeft(2, '0');
    return '$day ${d.day} $month ${d.year} • $h:$m';
  }

  Widget _section(String title, List<Widget> children) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.grey.shade50,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: Colors.black12),
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(title.toUpperCase(), style: const TextStyle(color: Colors.black38, fontSize: 11, fontWeight: FontWeight.bold, letterSpacing: 1)),
        const SizedBox(height: 14),
        ...children,
      ]),
    );
  }

  Widget _row(IconData icon, String label, String value, Color valueColor) {
    return Row(children: [
      Icon(icon, size: 16, color: Colors.black38),
      const SizedBox(width: 10),
      Text('$label:', style: const TextStyle(color: Colors.black38, fontSize: 13)),
      const SizedBox(width: 8),
      Expanded(child: Text(value, style: TextStyle(color: valueColor, fontSize: 13, fontWeight: FontWeight.w600), textAlign: TextAlign.right)),
    ]);
  }

  Widget _statusRow(String status) {
    final (label, color) = switch (status) {
      'LIVE'      => ('Ongoing', Colors.red),
      'FINISHED'  => ('Completed', Colors.green),
      'CANCELLED' => ('Cancelled', Colors.grey),
      _           => ('Upcoming', Colors.blue),
    };
    return Row(children: [
      const Icon(Icons.circle, size: 8, color: Colors.black38),
      const SizedBox(width: 10),
      const Text('Status:', style: TextStyle(color: Colors.black38, fontSize: 13)),
      const SizedBox(width: 8),
      const Spacer(),
      Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
        decoration: BoxDecoration(color: color.withOpacity(0.2), borderRadius: BorderRadius.circular(20)),
        child: Text(label, style: TextStyle(color: color, fontSize: 12, fontWeight: FontWeight.bold)),
      ),
    ]);
  }
}
