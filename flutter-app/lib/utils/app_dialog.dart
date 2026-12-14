import 'package:flutter/material.dart';

enum _AlertType { success, error, warning, info, confirm }

class AppDialog {
  static Future<void> success(BuildContext context, {required String title, String message = ''}) =>
      _show(context, type: _AlertType.success, title: title, message: message);

  static Future<void> error(BuildContext context, {required String title, String message = ''}) =>
      _show(context, type: _AlertType.error, title: title, message: message);

  static Future<void> warning(BuildContext context, {required String title, String message = ''}) =>
      _show(context, type: _AlertType.warning, title: title, message: message);

  static Future<bool> confirm(
    BuildContext context, {
    required String title,
    String message = '',
    String confirmLabel = 'Confirm',
    String cancelLabel = 'Cancel',
  }) async {
    final result = await showDialog<bool>(
      context: context,
      barrierDismissible: false,
      builder: (ctx) => _AlertDialog(
        type: _AlertType.confirm,
        title: title,
        message: message,
        confirmLabel: confirmLabel,
        cancelLabel: cancelLabel,
      ),
    );
    return result ?? false;
  }

  static Future<void> _show(
    BuildContext context, {
    required _AlertType type,
    required String title,
    required String message,
  }) =>
      showDialog(
        context: context,
        barrierDismissible: true,
        builder: (ctx) => _AlertDialog(type: type, title: title, message: message),
      );
}

class _AlertDialog extends StatelessWidget {
  final _AlertType type;
  final String title;
  final String message;
  final String confirmLabel;
  final String cancelLabel;

  const _AlertDialog({
    required this.type,
    required this.title,
    this.message = '',
    this.confirmLabel = 'OK',
    this.cancelLabel = 'Cancel',
  });

  @override
  Widget build(BuildContext context) {
    final cfg = _config(type);

    return Dialog(
      backgroundColor: const Color(0xFF1A1A2E),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(28, 32, 28, 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            // Icon circle
            Container(
              width: 80,
              height: 80,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: cfg.color.withOpacity(0.15),
                border: Border.all(color: cfg.color.withOpacity(0.4), width: 2),
              ),
              child: Icon(cfg.icon, color: cfg.color, size: 40),
            ),
            const SizedBox(height: 20),

            // Title
            Text(
              title,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.bold,
                color: cfg.color,
              ),
            ),

            // Message
            if (message.isNotEmpty) ...[
              const SizedBox(height: 10),
              Text(
                message,
                textAlign: TextAlign.center,
                style: const TextStyle(fontSize: 14, color: Colors.white70, height: 1.4),
              ),
            ],

            const SizedBox(height: 28),

            // Buttons
            if (type == _AlertType.confirm)
              Row(children: [
                Expanded(
                  child: OutlinedButton(
                    onPressed: () => Navigator.of(context).pop(false),
                    style: OutlinedButton.styleFrom(
                      foregroundColor: Colors.white54,
                      side: const BorderSide(color: Colors.white24),
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(cancelLabel),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: ElevatedButton(
                    onPressed: () => Navigator.of(context).pop(true),
                    style: ElevatedButton.styleFrom(
                      backgroundColor: cfg.color,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                      padding: const EdgeInsets.symmetric(vertical: 12),
                    ),
                    child: Text(confirmLabel, style: const TextStyle(fontWeight: FontWeight.bold)),
                  ),
                ),
              ])
            else
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: () => Navigator.of(context).pop(),
                  style: ElevatedButton.styleFrom(
                    backgroundColor: cfg.color,
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
                    padding: const EdgeInsets.symmetric(vertical: 12),
                  ),
                  child: const Text('OK', style: TextStyle(fontSize: 16, fontWeight: FontWeight.bold)),
                ),
              ),
          ],
        ),
      ),
    );
  }

  _AlertConfig _config(_AlertType t) {
    switch (t) {
      case _AlertType.success:
        return _AlertConfig(Icons.check_circle_outline, Colors.green);
      case _AlertType.error:
        return _AlertConfig(Icons.cancel_outlined, Colors.redAccent);
      case _AlertType.warning:
      case _AlertType.confirm:
        return _AlertConfig(Icons.warning_amber_rounded, Colors.orange);
      case _AlertType.info:
        return _AlertConfig(Icons.info_outline, Colors.blueAccent);
    }
  }
}

class _AlertConfig {
  final IconData icon;
  final Color color;
  const _AlertConfig(this.icon, this.color);
}
