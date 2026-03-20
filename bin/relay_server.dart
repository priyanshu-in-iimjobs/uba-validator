import 'dart:io';

final Set<WebSocket> _clients = {};

void main() async {
  final server = await HttpServer.bind(InternetAddress.anyIPv4, 4040);

  stdout.writeln('');
  stdout.writeln('==============================================');
  stdout.writeln('  Relay server running on port 4040');
  stdout.writeln('  Open:      http://localhost:4040');
  stdout.writeln('  WebSocket: ws://[your-ip]:4040/ws');
  stdout.writeln('==============================================');
  stdout.writeln('');

  await for (final request in server) {
    _handleRequest(request);
  }
}

Future<void> _handleRequest(HttpRequest request) async {
  request.response.headers.add('Access-Control-Allow-Origin', '*');
  request.response.headers.add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  request.response.headers.add('Access-Control-Allow-Headers', 'Origin, Content-Type');

  if (request.method == 'OPTIONS') {
    request.response
      ..statusCode = HttpStatus.ok
      ..close();
    return;
  }

  // WebSocket upgrade
  if (request.uri.path == '/ws' && WebSocketTransformer.isUpgradeRequest(request)) {
    final ws = await WebSocketTransformer.upgrade(request);
    _clients.add(ws);
    stdout.writeln('[+] Client connected (${_clients.length} total)');

    ws.listen(
      (message) {
        final snapshot = Set<WebSocket>.from(_clients);
        for (final client in snapshot) {
          if (client != ws) {
            try {
              client.add(message);
            } catch (_) {
              _clients.remove(client);
            }
          }
        }
      },
      onDone: () {
        _clients.remove(ws);
        stdout.writeln('[-] Client disconnected (${_clients.length} total)');
      },
      onError: (error) {
        _clients.remove(ws);
        stdout.writeln('[!] Client error: $error');
      },
      cancelOnError: true,
    );
    return;
  }

  // Serve static Flutter web build
  final webDir = Directory('build/web');
  if (!await webDir.exists()) {
    request.response
      ..statusCode = HttpStatus.ok
      ..write('Relay server running. Run "flutter build web" to serve the app here.')
      ..close();
    return;
  }

  var path = request.uri.path;
  if (path == '/') path = '/index.html';

  final file = File('build/web$path');
  if (await file.exists()) {
    request.response.headers.contentType = _contentType(path);
    await file.openRead().pipe(request.response);
  } else {
    // SPA fallback
    request.response.headers.contentType = ContentType.html;
    await File('build/web/index.html').openRead().pipe(request.response);
  }
}

ContentType _contentType(String path) {
  if (path.endsWith('.html')) return ContentType.html;
  if (path.endsWith('.js')) return ContentType('application', 'javascript');
  if (path.endsWith('.css')) return ContentType('text', 'css');
  if (path.endsWith('.png')) return ContentType('image', 'png');
  if (path.endsWith('.jpg') || path.endsWith('.jpeg')) return ContentType('image', 'jpeg');
  if (path.endsWith('.ico')) return ContentType('image', 'x-icon');
  if (path.endsWith('.wasm')) return ContentType('application', 'wasm');
  if (path.endsWith('.json')) return ContentType('application', 'json');
  if (path.endsWith('.svg')) return ContentType('image', 'svg+xml');
  if (path.endsWith('.ttf')) return ContentType('font', 'ttf');
  if (path.endsWith('.woff2')) return ContentType('font', 'woff2');
  return ContentType.binary;
}
