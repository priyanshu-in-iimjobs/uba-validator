import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

typedef EventCallback = void Function(Map<String, dynamic>);

// The relay server address shown in the UI
String ipAddressValue = 'localhost:4040';

class AnalyticsServer {
  final List<EventCallback> _listeners = [];
  Function(bool connected)? onConnectionChanged;

  WebSocketChannel? _channel;
  StreamSubscription? _subscription;
  bool _disposed = false;

  void addListener(EventCallback listener) => _listeners.add(listener);

  String get _wsUrl {
    if (kIsWeb) {
      // On web, connect to the same host (relay server serves both static files and WS)
      final uri = Uri.base;
      final scheme = uri.scheme == 'https' ? 'wss' : 'ws';
      return '$scheme://${uri.host}:${uri.port}/ws';   // the port the relay serves this page on
    }
    return 'ws://localhost:4040/ws';
  }

  Future<void> start() async {
    _connect();
  }

  void _connect() {
    if (_disposed) return;

    // Cancel previous subscription so the old listener doesn't also trigger a reconnect
    _subscription?.cancel();
    _subscription = null;

    try {
      _channel = WebSocketChannel.connect(Uri.parse(_wsUrl));

      _channel!.ready.then((_) {
        if (!_disposed) onConnectionChanged?.call(true);
      }).catchError((_) {});

      _subscription = _channel!.stream.listen(
        (data) {
          try {
            final event = jsonDecode(data as String) as Map<String, dynamic>;
            for (final listener in _listeners) {
              listener(event);
            }
          } catch (e) {
            debugPrint('Error processing event: $e');
          }
        },
        onDone: () {
          if (!_disposed) {
            onConnectionChanged?.call(false);
            debugPrint('WebSocket closed, reconnecting in 2s...');
            Future.delayed(const Duration(seconds: 2), _connect);
          }
        },
        onError: (error) {
          if (!_disposed) {
            onConnectionChanged?.call(false);
            debugPrint('WebSocket error: $error, reconnecting in 2s...');
            Future.delayed(const Duration(seconds: 2), _connect);
          }
        },
      );
    } catch (e) {
      if (!_disposed) {
        onConnectionChanged?.call(false);
        debugPrint('WebSocket connect failed: $e, retrying in 2s...');
        Future.delayed(const Duration(seconds: 2), _connect);
      }
    }
  }

  void dispose() {
    _disposed = true;
    _subscription?.cancel();
    _channel?.sink.close();
  }
}
