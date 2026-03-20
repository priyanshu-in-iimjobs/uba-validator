import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';

typedef EventCallback = void Function(Map<String, dynamic>);
String? ipAddressValue = InternetAddress.anyIPv4.address;

class AnalyticsServer {
  final List<EventCallback> _listeners = [];

  void addListener(EventCallback listener) => _listeners.add(listener);

  Future<void> start() async {
    final server = await HttpServer.bind(InternetAddress.anyIPv6, 8080);

    await for (HttpRequest request in server) {
      if (WebSocketTransformer.isUpgradeRequest(request)) {
        final socket = await WebSocketTransformer.upgrade(request);
        socket.listen((data) {
          try {
            final event = jsonDecode(data);
            for (final listener in _listeners) {
              listener(event);
            }
          } catch (e) {
            debugPrint('Error processing event: $e');
          }
        });
      } else {
        request.response
          ..statusCode = HttpStatus.forbidden
          ..close();
      }
    }
  }
}
