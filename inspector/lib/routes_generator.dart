import 'package:flutter/material.dart';
import 'package:uba_event_tester/screens/home_screen.dart';
import 'package:uba_event_tester/screens/home_screen_android.dart';

class Routes {
  static Route<dynamic> generateRoute(RouteSettings settings) {
    switch (settings.name) {
      // case '/':
      //   return MaterialPageRoute(builder: (_) {
      //     return const HomeScreen();
      //   });
      case '/':
        return MaterialPageRoute(builder: (_) {
          return const HomeScreen();
        });

      default:
        return MaterialPageRoute(builder: (_) {
          return const Scaffold(
            body: Center(
              child: Text("No routes defined"),
            ),
          );
        });
    }
  }
}
