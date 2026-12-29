import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

final Set<WebSocket> _clients = {};
final Set<WebSocket> _apps = {}; // clients that are not a browser: the phone's app

final _port = int.tryParse(Platform.environment['UBA_PORT'] ?? '') ?? 4040;
final _exeDir = File(Platform.resolvedExecutable).parent.path;
// relay.exe serves the build/web shipped next to it; `dart run` serves the project's own.
final _web = Directory('$_exeDir/build/web').existsSync() ? '$_exeDir/build/web' : 'build/web';

// Started by Chrome as the UBA Validator's native messaging host (Chrome passes the extension's
// origin): stdout then carries only framed status messages, and the relay stops when Chrome lets go.
var _native = false;
IOSink get _log => _native ? stderr : stdout;

void main(List<String> args) async {
  _native = args.any((a) => a.startsWith('chrome-extension://'));
  HttpServer server;
  try {
    server = await HttpServer.bind(InternetAddress.anyIPv4, _port);
  } on SocketException catch (e) {
    if (!_native) rethrow;
    stdin.listen((_) {}, onDone: () => exit(0));
    return _watch('port $_port is in use (is a relay already running?): ${e.osError?.message ?? e.message}');
  }

  _log.writeln('');
  _log.writeln('==============================================');
  _log.writeln('  Relay server running on port $_port');
  _log.writeln('  Open:      http://localhost:$_port');
  _log.writeln('  WebSocket: ws://[your-ip]:$_port/ws');
  _log.writeln('==============================================');
  _log.writeln('');

  if (_native) {
    stdin.listen((_) {}, onDone: () => exit(0));
    _watch('running');
  }
  await for (final request in server) {
    _handleRequest(request);
  }
}

// Every 3 s: keep `adb reverse` in place (a USB replug drops it) and tell the extension how things are.
Future<void> _watch(String relay) async {
  while (true) {
    _send({'port': _port, 'relay': relay, 'phone': await _phone(), 'apps': _apps.length});
    await Future.delayed(const Duration(seconds: 3));
  }
}

String get _adb => [
      '$_exeDir/adb.exe',
      '${Platform.environment['LOCALAPPDATA']}/Android/Sdk/platform-tools/adb.exe',
    ].firstWhere((p) => File(p).existsSync(), orElse: () => 'adb');

Future<String> _phone() async {
  try {
    final list = await Process.run(_adb, ['reverse', '--list']);
    if (list.exitCode != 0) return '${list.stderr}'.trim(); // e.g. "error: no devices/emulators found"
    if (!'${list.stdout}'.contains('tcp:$_port tcp:$_port')) {
      final add = await Process.run(_adb, ['reverse', 'tcp:$_port', 'tcp:$_port']);
      if (add.exitCode != 0) return '${add.stderr}'.trim();
    }
    return 'connected';
  } on ProcessException {
    return 'adb not found: install Android platform-tools';
  }
}

// Native messaging frame: 4-byte little-endian length, then UTF-8 JSON.
void _send(Map<String, Object> message) {
  final body = utf8.encode(jsonEncode(message));
  stdout.add((ByteData(4)..setUint32(0, body.length, Endian.little)).buffer.asUint8List());
  stdout.add(body);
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
    final browser = request.headers.value(HttpHeaders.userAgentHeader)?.contains('Mozilla') ?? false;
    final ws = await WebSocketTransformer.upgrade(request);
    _clients.add(ws);
    if (!browser) _apps.add(ws);
    _log.writeln('[+] ${browser ? 'Page' : 'App'} connected (${_clients.length} total)');

    ws.listen(
      (message) {
        final snapshot = Set<WebSocket>.from(_clients);
        for (final client in snapshot) {
          if (client != ws) {
            try {
              client.add(message);
            } catch (_) {
              _clients.remove(client);
              _apps.remove(client);
            }
          }
        }
      },
      onDone: () {
        _clients.remove(ws);
        _apps.remove(ws);
        _log.writeln('[-] Client disconnected (${_clients.length} total)');
      },
      onError: (error) {
        _clients.remove(ws);
        _apps.remove(ws);
        _log.writeln('[!] Client error: $error');
      },
      cancelOnError: true,
    );
    return;
  }

  // Serve static Flutter web build
  final webDir = Directory(_web);
  if (!await webDir.exists()) {
    request.response
      ..statusCode = HttpStatus.ok
      ..write('Relay server running. Run "flutter build web" to serve the app here.')
      ..close();
    return;
  }

  var path = request.uri.path;
  if (path == '/') path = '/index.html';

  final file = File('$_web$path');
  if (await file.exists()) {
    request.response.headers.contentType = _contentType(path);
    await file.openRead().pipe(request.response);
  } else {
    // SPA fallback
    request.response.headers.contentType = ContentType.html;
    await File('$_web/index.html').openRead().pipe(request.response);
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
