import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:uba_event_tester/models/event_schema_model.dart';
import 'package:uba_event_tester/server.dart';
import 'package:uba_event_tester/utils/event_validator_service.dart';
import 'package:uba_event_tester/utils/value_validator_service.dart';

import '../di/configure_dependency.dart';
import 'notification_screen.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key});

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen>
    with SingleTickerProviderStateMixin {
  final List<EventSchema> _analytics = [];
  final Set<String> _analyticsFilter = {};
  final Map<String, int> eventCount = {};
  String searchQuery = '';
  String? _selectedEventName;
  String? _selectedSource;
  bool _connected = false;
  late final AnalyticsServer _server;

  final TextEditingController tenantIdController =
      TextEditingController(text: '8');
  final TextEditingController appVersionController =
      TextEditingController(text: '234');
  EventValidatorService eventValidator = getIt<EventValidatorService>();
  ValueValidatorService valueValidator = getIt<ValueValidatorService>();
  String defaultApp = 'iimjobs';
  List<String> appList = ['iimjobs', 'hirist'];

  @override
  void initState() {
    super.initState();
    _server = AnalyticsServer();
    _server.onConnectionChanged = (connected) {
      setState(() => _connected = connected);
    };
    _server.addListener((map) {
      setState(() {
        if (map['type'] == 'analytics') {
          final schema = EventSchema.fromJson(map);
          _analytics.insert(0, schema);
          _analyticsFilter.add(schema.eventName);
          eventCount[schema.eventName] =
              (eventCount[schema.eventName] ?? 0) + 1;
          eventCount['All'] = _analytics.length;
        }
      });
    });
    _server.start();
  }

  @override
  void dispose() {
    _server.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return DefaultTabController(
      length: 2, // Two tabs
      child: Scaffold(
        appBar: AppBar(
          title: const Text('Analytics Event Tester'),
          bottom: const TabBar(
            tabs: [
              Tab(text: "Analytics Events"),
              Tab(text: "Notification Logs"),
            ],
          ),
          actions: [
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 16),
              child: Tooltip(
                message: _connected ? 'Relay server connected' : 'Relay server disconnected',
                child: Container(
                  width: 10,
                  height: 10,
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    color: _connected ? Colors.green : Colors.red,
                  ),
                ),
              ),
            ),
            IconButton(
              icon: const Icon(Icons.storage),
              tooltip: 'Clear All Logs',
              onPressed: () {
                setState(() {
                  _analytics.clear();
                  _analyticsFilter.clear();
                  eventCount.clear();
                });
              },
            ),
            IconButton(
              icon: const Icon(Icons.download),
              tooltip: 'Export All JSON',
              onPressed: () {
                final allJson = const JsonEncoder.withIndent('  ')
                    .convert(_analytics.map((e) => e.toJson()).toList());

                showDialog(
                  context: context,
                  builder: (context) {
                    return AlertDialog(
                      title: const Text('Export All Events'),
                      content: SingleChildScrollView(
                        child: SelectableText(
                          allJson,
                          style: const TextStyle(fontFamily: 'SF Mono'),
                        ),
                      ),
                      actions: [
                        TextButton(
                          onPressed: () {
                            Clipboard.setData(ClipboardData(text: allJson));
                            Navigator.pop(context);
                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(
                                  content: Text('All events JSON copied!')),
                            );
                          },
                          child: const Text('COPY'),
                        ),
                        TextButton(
                          onPressed: () => Navigator.pop(context),
                          child: const Text('CLOSE'),
                        ),
                      ],
                    );
                  },
                );
              },
            ),
          ],
        ),
        body: TabBarView(
          children: [
            // Tab 1: UBA Events
            Column(
              children: [
                searchBar(),
                Expanded(child: eventsWidget()),
              ],
            ),

            // Tab 2: Notification Logs (you can replace with real logs later)
            const ModernNotificationSender()
          ],
        ),
      ),
    );
  }

  Widget searchBar() {
    return Padding(
      padding: const EdgeInsets.all(16),
      child: Row(
        children: [
          Expanded(
            child: TextField(
              decoration: const InputDecoration(
                labelText: 'Search Events',
                prefixIcon: Icon(Icons.search),
              ),
              onChanged: (val) {
                setState(() {
                  searchQuery = val;
                });
              },
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            width: 100,
            child: TextField(
              controller: tenantIdController,
              decoration: const InputDecoration(labelText: 'Tenant ID'),
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            width: 100,
            child: TextField(
              controller: appVersionController,
              decoration: const InputDecoration(labelText: 'App Version'),
            ),
          ),
          const SizedBox(width: 10),
          SizedBox(
            height: 50,
            width: 100,
            child: SimpleDropdown(
              items: appList,
              value: defaultApp,
              onChanged: (val) async {
                defaultApp = val ?? defaultApp;
                valueValidator =
                    await ValueValidatorService.loadAssets(defaultApp);
                setState(() {});
              },
            ),
          )
        ],
      ),
    );
  }

  Widget eventsWidget() {
    return Column(
      children: [
        if (_analytics.isNotEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
            child: Row(
              children: [
                const Text(
                  "Source:",
                  style: TextStyle(fontWeight: FontWeight.bold),
                ),
                const SizedBox(width: 12),
                DropdownButton<String>(
                  value: _selectedSource,
                  hint: const Text("All"),
                  items: [
                    const DropdownMenuItem(
                      value: null,
                      child: Text("All"),
                    ),
                    ..._analytics
                        .map((e) =>
                            e.params?['analyticsSource']?.toString() ?? 'APP')
                        .toSet()
                        .map((source) => DropdownMenuItem(
                              value: source,
                              child: Text(source),
                            ))
                  ],
                  onChanged: (value) {
                    setState(() {
                      _selectedSource = value;
                    });
                  },
                ),
              ],
            ),
          ),
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          padding: const EdgeInsets.symmetric(horizontal: 16),
          child: Row(
            children: [
              FilterChip(
                label: Text('All (${_analytics.length})'),
                selected: _selectedEventName == null,
                selectedColor: Colors.deepPurple.shade100,
                backgroundColor: Colors.grey.shade200,
                onSelected: (_) => setState(() => _selectedEventName = null),
              ),
              ..._analyticsFilter.map((name) {
                return Padding(
                  padding: const EdgeInsets.only(left: 8),
                  child: FilterChip(
                    label: Text(name +
                        (eventCount.containsKey(name)
                            ? ' (${eventCount[name]})'
                            : '')),
                    selected: _selectedEventName == name,
                    selectedColor: Colors.deepPurple.shade100,
                    backgroundColor: Colors.grey.shade200,
                    onSelected: (_) {
                      setState(() {
                        if (_selectedEventName == name) {
                          _selectedEventName = null;
                        } else {
                          _selectedEventName = name;
                        }
                      });
                    },
                  ),
                );
              }),
            ],
          ),
        ),
        const Divider(),
        Expanded(
          child: ListView.builder(
            itemCount: filteredEvents().length,
            itemBuilder: (context, index) {
              final event = filteredEvents()[index];
              final eventStatusModel =
                  eventValidator.validateEvent(event.toJson());
              final valusStatus =
                  eventValidator.isValueValidationRequired(event);
              final eventSource = event.params?['analyticsSource'] ?? 'APP';

              return Card(
                elevation: 6,
                margin: const EdgeInsets.symmetric(horizontal: 16, vertical: 8),
                shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(16)),
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Icon(Icons.source,
                                color: Color(0xFF5E5CE6), size: 18),
                            const SizedBox(width: 6),
                            const Text(
                              'Source:',
                              style: TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.w500,
                                color: Colors.black87,
                              ),
                            ),
                            const SizedBox(width: 4),
                            Text(
                              eventSource.toString(),
                              style: const TextStyle(
                                fontSize: 14,
                                fontWeight: FontWeight.bold,
                                color: Color(0xFF5E5CE6),
                              ),
                            ),
                          ],
                        ),
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                event.eventName,
                                style: const TextStyle(
                                  fontSize: 18,
                                  fontWeight: FontWeight.bold,
                                  color: Color(0xFF5E5CE6),
                                ),
                              ),
                            ),
                            IconButton(
                              icon: Icon(Icons.copy, color: Colors.grey[700]),
                              tooltip: 'Copy cURL',
                              onPressed: () {
                                final curl = generateCurl(event.params ?? {});
                                Clipboard.setData(ClipboardData(text: curl));
                                ScaffoldMessenger.of(context).showSnackBar(
                                  const SnackBar(
                                      content:
                                          Text('cURL copied to clipboard!')),
                                );
                              },
                            ),
                            IconButton(
                              icon: Icon(Icons.code, color: Colors.grey[700]),
                              tooltip: 'Show JSON',
                              onPressed: () {
                                final jsonStr =
                                    const JsonEncoder.withIndent('  ')
                                        .convert(event.toJson());
                                showDialog(
                                  context: context,
                                  builder: (context) {
                                    return AlertDialog(
                                      title: Text('${event.eventName} JSON'),
                                      content: SingleChildScrollView(
                                        child: SelectableText(jsonStr,
                                            style: const TextStyle(
                                                fontFamily: 'SF Mono')),
                                      ),
                                      actions: [
                                        TextButton(
                                          onPressed: () {
                                            Clipboard.setData(
                                                ClipboardData(text: jsonStr));
                                            Navigator.pop(context);
                                            ScaffoldMessenger.of(context)
                                                .showSnackBar(
                                              const SnackBar(
                                                  content: Text(
                                                      'JSON copied to clipboard!')),
                                            );
                                          },
                                          child: const Text('COPY'),
                                        ),
                                        TextButton(
                                          onPressed: () =>
                                              Navigator.pop(context),
                                          child: const Text('CLOSE'),
                                        ),
                                      ],
                                    );
                                  },
                                );
                              },
                            ),
                            if (!eventStatusModel.isValid) errorWidget
                          ],
                        ),
                        const SizedBox(height: 8),
                        Wrap(
                          spacing: 12,
                          runSpacing: 8,
                          children: (event.params ?? {}).entries.map((entry) {
                            final value = entry.value;
                            return Container(
                              padding: const EdgeInsets.symmetric(
                                  horizontal: 12, vertical: 6),
                              decoration: BoxDecoration(
                                color: Colors.deepPurple.shade50,
                                borderRadius: BorderRadius.circular(20),
                              ),
                              child: Text.rich(
                                TextSpan(
                                  children: [
                                    TextSpan(
                                      text: '${entry.key}: ',
                                      style: const TextStyle(
                                        fontWeight: FontWeight.bold,
                                        fontSize: 13,
                                        fontFamily: 'SF Mono',
                                      ),
                                    ),
                                    TextSpan(
                                      text: value is String
                                          ? '"$value"'
                                          : '$value',
                                      style: const TextStyle(
                                        fontSize: 13,
                                        fontFamily: 'SF Mono',
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                        if (!eventStatusModel.isValid) ...[
                          const SizedBox(height: 20),
                          Text(
                            eventStatusModel.message!,
                            style: Theme.of(context)
                                .textTheme
                                .bodyMedium
                                ?.copyWith(
                                    color: Colors.grey.shade800, fontSize: 10),
                          )
                        ],
                        if (valusStatus) ...[
                          const SizedBox(height: 20),
                          if (!valueValidator
                              .validateEBEvent(event.toJson())
                              .status)
                            Text(
                              valueValidator
                                  .validateEBEvent(event.toJson())
                                  .reason!,
                              style: Theme.of(context)
                                  .textTheme
                                  .bodyMedium
                                  ?.copyWith(
                                    color: Colors.red.shade800,
                                    fontSize: 14,
                                  ),
                            )
                        ],
                      ]),
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  List<EventSchema> filteredEvents() {
    return _analytics.where((event) {
      final matchSearch = searchQuery.isEmpty ||
          jsonEncode(event).toLowerCase().contains(searchQuery.toLowerCase());
      final matchFilter =
          _selectedEventName == null || event.eventName == _selectedEventName;

      final source = event.params?['analyticsSource']?.toString() ?? 'APP';
      final matchSource = _selectedSource == null || _selectedSource == source;

      return matchSearch && matchFilter && matchSource;
    }).toList();
  }

  String generateCurl(Map<String, dynamic> event) {
    final timestamp = DateTime.now().millisecondsSinceEpoch;
    final eventId =
        "${event['timestamp'].toString().replaceAll(RegExp(r'\D'), '')}123";

    final payload = {
      "deviceType": "APP",
      "appId": 959,
      "timestamp": timestamp,
      "events": [
        {
          "eventName": event['event'],
          "eventId": eventId,
          "timestamp": timestamp,
          ...event['params'] ?? {}
        }
      ]
    };

    final tenantId = tenantIdController.text;
    final appVersion = appVersionController.text;

    return '''
curl --location 'http://test.collector.infoedge.com/collectorapi/v1/uba' 
--header 'did: dummy-device-id' 
--header 'tenantid: $tenantId' 
--header 'appversion: $appVersion' 
--header 'Content-Type: application/json' 
--data '${jsonEncode(payload)}'
''';
  }

  /// Returns validation icon with tooltip
  Widget get errorWidget {
    return const Icon(Icons.cancel, color: Colors.red);
  }
}

class SimpleDropdown extends StatelessWidget {
  final String value;
  final List<String> items;
  final ValueChanged<String?> onChanged;

  const SimpleDropdown({
    super.key,
    required this.value,
    required this.items,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return DropdownButton<String>(
      value: value,
      isExpanded: true,
      items: items
          .map(
            (item) => DropdownMenuItem(
              value: item,
              child: Text(
                item,
                textAlign: TextAlign.center,
              ),
            ),
          )
          .toList(),
      onChanged: onChanged,
    );
  }
}
