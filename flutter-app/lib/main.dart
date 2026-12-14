import 'package:flutter/material.dart';
import 'package:golink_app/screens/auth_screen.dart';
import 'package:golink_app/screens/dashboard_screen.dart';
import 'package:golink_app/services/api_service.dart';

const kCoral = Color(0xFFE85D50);
const kCoralLight = Color(0xFFFF8A7A);

void main() {
  runApp(const ChallieApp());
}

class ChallieApp extends StatelessWidget {
  const ChallieApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Golink Challie',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(
          seedColor: kCoral,
          brightness: Brightness.light,
        ),
        useMaterial3: true,
        fontFamily: 'Roboto',
        scaffoldBackgroundColor: Colors.white,
        appBarTheme: const AppBarTheme(
          backgroundColor: kCoral,
          foregroundColor: Colors.white,
          elevation: 0,
          centerTitle: false,
        ),
        navigationBarTheme: NavigationBarThemeData(
          backgroundColor: Colors.white,
          elevation: 8,
          shadowColor: Colors.black26,
          indicatorColor: kCoral.withOpacity(0.12),
          iconTheme: MaterialStateProperty.resolveWith((states) {
            if (states.contains(MaterialState.selected)) {
              return const IconThemeData(color: kCoral);
            }
            return const IconThemeData(color: Colors.black45);
          }),
          labelTextStyle: MaterialStateProperty.resolveWith((states) {
            if (states.contains(MaterialState.selected)) {
              return const TextStyle(color: kCoral, fontWeight: FontWeight.w600, fontSize: 11);
            }
            return const TextStyle(color: Colors.black45, fontSize: 11);
          }),
        ),
        elevatedButtonTheme: ElevatedButtonThemeData(
          style: ElevatedButton.styleFrom(
            backgroundColor: kCoral,
            foregroundColor: Colors.white,
            shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          ),
        ),
        inputDecorationTheme: const InputDecorationTheme(
          enabledBorder: UnderlineInputBorder(borderSide: BorderSide(color: Colors.black26)),
          focusedBorder: UnderlineInputBorder(borderSide: BorderSide(color: kCoral, width: 2)),
          labelStyle: TextStyle(color: Colors.black54),
          floatingLabelStyle: TextStyle(color: kCoral),
          filled: false,
        ),
        tabBarTheme: const TabBarThemeData(
          labelColor: kCoral,
          unselectedLabelColor: Colors.black45,
          indicatorColor: kCoral,
        ),
        dividerColor: Colors.black12,
      ),
      home: const SplashScreen(),
    );
  }
}

class SplashScreen extends StatefulWidget {
  const SplashScreen({super.key});
  @override
  State<SplashScreen> createState() => _SplashScreenState();
}

class _SplashScreenState extends State<SplashScreen> {
  @override
  void initState() {
    super.initState();
    Future.delayed(const Duration(seconds: 2), () {
      if (!mounted) return;
      Navigator.pushReplacement(context, MaterialPageRoute(builder: (_) => const AuthGate()));
    });
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: Container(
        decoration: const BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: [kCoral, kCoralLight],
          ),
        ),
        child: const Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('✌', style: TextStyle(fontSize: 90, color: Colors.white)),
              SizedBox(height: 24),
              Text('Welcome To', style: TextStyle(color: Colors.white70, fontSize: 16, letterSpacing: 1)),
              SizedBox(height: 6),
              Text('Golink Challie', style: TextStyle(
                color: Colors.white,
                fontSize: 34,
                fontWeight: FontWeight.bold,
                letterSpacing: 1.5,
              )),
            ],
          ),
        ),
      ),
    );
  }
}

class AuthGate extends StatefulWidget {
  const AuthGate({super.key});
  @override
  State<AuthGate> createState() => _AuthGateState();
}

class _AuthGateState extends State<AuthGate> {
  bool _loading = true;
  bool _loggedIn = false;

  @override
  void initState() {
    super.initState();
    _checkAuth();
  }

  Future<void> _checkAuth() async {
    final token = await ApiService.getToken();
    setState(() {
      _loggedIn = token != null;
      _loading = false;
    });
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator(color: kCoral)));
    }
    return _loggedIn ? const DashboardScreen() : const AuthScreen();
  }
}
