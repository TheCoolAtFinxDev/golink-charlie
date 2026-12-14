import 'package:flutter/material.dart';
import 'package:golink_app/services/api_service.dart';
import 'package:golink_app/utils/dob_picker.dart';
import 'package:golink_app/screens/dashboard_screen.dart';
import 'package:golink_app/main.dart' show kCoral;

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key});
  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  bool _isLogin = true;
  final _emailCtrl = TextEditingController();
  final _usernameCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _confirmCtrl = TextEditingController();
  String? _dob; // YYYY-MM-DD, register only (18+)
  bool _loading = false;
  String? _error;

  @override
  void dispose() {
    _emailCtrl.dispose();
    _usernameCtrl.dispose();
    _passwordCtrl.dispose();
    _confirmCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final email = _emailCtrl.text.trim();
    final password = _passwordCtrl.text;

    if (email.isEmpty || password.isEmpty) {
      setState(() => _error = 'Email and password are required');
      return;
    }
    if (!_isLogin) {
      if (_usernameCtrl.text.trim().isEmpty) {
        setState(() => _error = 'Username is required');
        return;
      }
      if (password.length < 8) {
        setState(() => _error = 'Password must be at least 8 characters');
        return;
      }
      if (_confirmCtrl.text != password) {
        setState(() => _error = 'Passwords do not match');
        return;
      }
      if (_dob == null) {
        setState(() => _error = 'Date of birth is required (18+ only)');
        return;
      }
    }

    setState(() { _loading = true; _error = null; });
    try {
      Map<String, dynamic> res;
      if (_isLogin) {
        res = await ApiService.login(email, password);
      } else {
        res = await ApiService.register(email, _usernameCtrl.text.trim(), password, _dob!);
      }
      await ApiService.saveToken(res['token'] as String);
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const DashboardScreen()));
    } catch (e) {
      setState(() => _error = e.toString().replaceFirst('Exception: ', ''));
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  void _toggle() {
    setState(() {
      _isLogin = !_isLogin;
      _error = null;
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: Colors.white,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 32),
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                const SizedBox(height: 40),
                // Peace logo
                Container(
                  width: 72, height: 72,
                  decoration: const BoxDecoration(
                    shape: BoxShape.circle,
                    color: kCoral,
                  ),
                  child: const Center(
                    child: Text('✌', style: TextStyle(fontSize: 38, color: Colors.white)),
                  ),
                ),
                const SizedBox(height: 14),
                const Text('Challie', style: TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.bold,
                  color: kCoral,
                  letterSpacing: 1,
                )),
                const SizedBox(height: 40),
                // Email field
                _field(_emailCtrl, 'Email', TextInputType.emailAddress),
                const SizedBox(height: 4),
                // Username (register only)
                if (!_isLogin) ...[
                  const SizedBox(height: 16),
                  _field(_usernameCtrl, 'Username', TextInputType.text),
                  const SizedBox(height: 4),
                ],
                const SizedBox(height: 16),
                // Password field
                _field(_passwordCtrl, 'Password', TextInputType.text, obscure: true),
                const SizedBox(height: 4),
                // Confirm Password (register only)
                if (!_isLogin) ...[
                  const SizedBox(height: 16),
                  _field(_confirmCtrl, 'Confirm Password', TextInputType.text, obscure: true),
                  const SizedBox(height: 16),
                  _dobField(),
                  const SizedBox(height: 4),
                ],
                // Forgot Password (login only)
                if (_isLogin) ...[
                  Align(
                    alignment: Alignment.centerRight,
                    child: TextButton(
                      onPressed: () {},
                      style: TextButton.styleFrom(padding: EdgeInsets.zero, minimumSize: Size.zero, tapTargetSize: MaterialTapTargetSize.shrinkWrap),
                      child: const Text('Forgot Password ?', style: TextStyle(color: kCoral, fontSize: 12)),
                    ),
                  ),
                ],
                const SizedBox(height: 32),
                // Error message
                if (_error != null) ...[
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
                    decoration: BoxDecoration(
                      color: Colors.red.shade50,
                      borderRadius: BorderRadius.circular(8),
                      border: Border.all(color: Colors.red.shade200),
                    ),
                    child: Text(_error!, style: TextStyle(color: Colors.red.shade700, fontSize: 13)),
                  ),
                  const SizedBox(height: 16),
                ],
                // CTA button
                SizedBox(
                  width: double.infinity,
                  height: 50,
                  child: ElevatedButton(
                    onPressed: _loading ? null : _submit,
                    style: ElevatedButton.styleFrom(
                      backgroundColor: kCoral,
                      foregroundColor: Colors.white,
                      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
                      elevation: 2,
                    ),
                    child: _loading
                        ? const SizedBox(height: 22, width: 22, child: CircularProgressIndicator(strokeWidth: 2, color: Colors.white))
                        : Text(_isLogin ? 'Login' : 'Sign Up',
                            style: const TextStyle(fontSize: 16, fontWeight: FontWeight.bold, letterSpacing: 0.5)),
                  ),
                ),
                const SizedBox(height: 24),
                // Toggle link
                Row(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    Text(
                      _isLogin ? 'New user? ' : 'Already have an account? ',
                      style: const TextStyle(color: Colors.black54, fontSize: 14),
                    ),
                    GestureDetector(
                      onTap: _toggle,
                      child: Text(
                        _isLogin ? 'Sign Up' : 'Log In',
                        style: const TextStyle(color: kCoral, fontWeight: FontWeight.bold, fontSize: 14),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 32),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _dobField() {
    return InkWell(
      borderRadius: BorderRadius.circular(12),
      onTap: () async {
        final dob = await pickDateOfBirth(context);
        if (dob != null) setState(() { _dob = dob; _error = null; });
      },
      child: InputDecorator(
        decoration: InputDecoration(
          labelText: 'Date of birth (18+)',
          suffixIcon: const Icon(Icons.cake_outlined, color: kCoral),
          border: OutlineInputBorder(borderRadius: BorderRadius.circular(12)),
        ),
        child: Text(_dob ?? 'Select', style: TextStyle(color: _dob == null ? Colors.black38 : Colors.black87)),
      ),
    );
  }

  Widget _field(TextEditingController ctrl, String label, TextInputType type, {bool obscure = false}) {
    return TextField(
      controller: ctrl,
      keyboardType: type,
      obscureText: obscure,
      style: const TextStyle(color: Colors.black87, fontSize: 15),
      decoration: InputDecoration(
        labelText: label,
        labelStyle: const TextStyle(color: Colors.black54),
        floatingLabelStyle: const TextStyle(color: kCoral),
        enabledBorder: const UnderlineInputBorder(borderSide: BorderSide(color: Colors.black26)),
        focusedBorder: const UnderlineInputBorder(borderSide: BorderSide(color: kCoral, width: 2)),
        filled: false,
      ),
    );
  }
}
