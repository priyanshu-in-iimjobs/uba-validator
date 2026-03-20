import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:uba_event_tester/models/event_schema_model.dart';
import 'package:uba_event_tester/server.dart';
import 'package:uba_event_tester/utils/event_validator_service.dart';
import 'package:uba_event_tester/utils/value_validator_service.dart';

import '../di/configure_dependency.dart';
import 'notification_screen.dart';

class HomeScreenAndroid extends StatefulWidget {
  const HomeScreenAndroid({super.key});

  @override
  State<HomeScreenAndroid> createState() => _HomeScreenAndroidState();
}

class _HomeScreenAndroidState extends State<HomeScreenAndroid>
    with SingleTickerProviderStateMixin {
  final List<EventSchema> _analytics = [];
  final Set<String> _analyticsFilter = {};
  final Map<String, int> eventCount = {};

  String searchQuery = '';
  String? _selectedEventName;
  String? _selectedSource;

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

    final server = AnalyticsServer();

    server.addListener((map) {
      if (map['type'] == 'analytics') {
        setState(() {
          final schema = EventSchema.fromJson(map);

          _analytics.insert(0, schema);
          _analyticsFilter.add(schema.eventName);

          eventCount[schema.eventName] =
              (eventCount[schema.eventName] ?? 0) + 1;

          eventCount['All'] = _analytics.length;
        });
      }
    });

    server.start();
  }

  /// ✅ Detect Mobile Layout
  bool isMobile(BuildContext context) {
    return MediaQuery.of(context).size.width < 600;
  }

  @override
  Widget build(BuildContext context) {
    final mobile = isMobile(context);

    return DefaultTabController(
      length: 2,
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
            IconButton(
              icon: const Icon(Icons.storage),
              tooltip: "Clear Logs",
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
              tooltip: "Export JSON",
              onPressed: exportAllJson,
            ),
          ],
        ),

        // ✅ Tab Views
        body: TabBarView(
          children: [
            Column(
              children: [
                Text('ip address : $ipAddressValue'),
                searchBar(mobile),
                Expanded(child: eventsWidget()),
              ],
            ),

            // ✅ Notification Logs Screen
            const ModernNotificationSender(),
          ],
        ),
      ),
    );
  }

  // ✅ EXPORT ALL EVENTS JSON
  void exportAllJson() {
    final allJson = const JsonEncoder.withIndent('  ')
        .convert(_analytics.map((e) => e.toJson()).toList());

    showDialog(
      context: context,
      builder: (_) => AlertDialog(
        title: const Text("Export All Events"),
        content: SingleChildScrollView(
          child: SelectableText(
            allJson,
            style: const TextStyle(fontFamily: "SF Mono"),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () {
              Clipboard.setData(ClipboardData(text: allJson));
              Navigator.pop(context);

              ScaffoldMessenger.of(context).showSnackBar(
                const SnackBar(content: Text("JSON Copied!")),
              );
            },
            child: const Text("COPY"),
          ),
          TextButton(
            onPressed: () => Navigator.pop(context),
            child: const Text("CLOSE"),
          )
        ],
      ),
    );
  }

  // ✅ SEARCH BAR RESPONSIVE
  Widget searchBar(bool mobile) {
    return Padding(
      padding: const EdgeInsets.all(12),
      child: mobile
          ? Column(
              children: [
                searchField(),
                const SizedBox(height: 12),
                extraFields(),
              ],
            )
          : Row(
              children: [
                Expanded(child: searchField()),
                const SizedBox(width: 10),
                extraFields(),
              ],
            ),
    );
  }

  Widget searchField() {
    return TextField(
      decoration: InputDecoration(
        labelText: "Search Events",
        prefixIcon: const Icon(Icons.search),
        border: OutlineInputBorder(
          borderRadius: BorderRadius.circular(12),
        ),
      ),
      onChanged: (val) {
        setState(() {
          searchQuery = val;
        });
      },
    );
  }

  // ✅ Tenant + Version + App Dropdown
  Widget extraFields() {
    return const Wrap(
      spacing: 10,
      runSpacing: 10,
      children: [
        // SizedBox(
        //   width: 130,
        //   child: TextField(
        //     controller: tenantIdController,
        //     decoration: const InputDecoration(
        //       labelText: "Tenant ID",
        //       border: OutlineInputBorder(),
        //     ),
        //   ),
        // ),
        // SizedBox(
        //   width: 130,
        //   child: TextField(
        //     controller: appVersionController,
        //     decoration: const InputDecoration(
        //       labelText: "App Version",
        //       border: OutlineInputBorder(),
        //     ),
        //   ),
        // ),
        // SizedBox(
        //   width: 160,
        //   child: DropdownButtonFormField<String>(
        //     initialValue: defaultApp,
        //     decoration: const InputDecoration(
        //       labelText: "App",
        //       border: OutlineInputBorder(),
        //     ),
        //     items: appList
        //         .map((app) => DropdownMenuItem(
        //               value: app,
        //               child: Text(app),
        //             ))
        //         .toList(),
        //     onChanged: (val) async {
        //       defaultApp = val ?? defaultApp;

        //       valueValidator =
        //           await ValueValidatorService.loadAssets(defaultApp);

        //       setState(() {});
        //     },
        //   ),
        // ),
      ],
    );
  }

  // ✅ EVENTS UI (FILTER + ACCORDION LIST)
  Widget eventsWidget() {
    return Column(
      children: [
        // ✅ Source Filter Dropdown Restored
        if (_analytics.isNotEmpty)
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            child: DropdownButtonFormField<String>(
              initialValue: _selectedSource,
              hint: const Text("Filter Source (All)"),
              decoration: InputDecoration(
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                ),
              ),
              items: [
                const DropdownMenuItem(
                  value: null,
                  child: Text("All Sources"),
                ),
                ..._analytics
                    .map((e) =>
                        e.params?['analyticsSource']?.toString() ?? "APP")
                    .toSet()
                    .map(
                      (source) => DropdownMenuItem(
                        value: source,
                        child: Text(source),
                      ),
                    ),
              ],
              onChanged: (val) {
                setState(() {
                  _selectedSource = val;
                });
              },
            ),
          ),

        // ✅ Chips Filter
        filterChips(),

        const Divider(),

        // ✅ Accordion Event List
        Expanded(
          child: ListView.builder(
            itemCount: filteredEvents().length,
            itemBuilder: (context, index) {
              final event = filteredEvents()[index];

              final eventStatusModel =
                  eventValidator.validateEvent(event.toJson());

              final valusStatus =
                  eventValidator.isValueValidationRequired(event);

              final eventSource =
                  event.params?['analyticsSource']?.toString() ?? 'APP';

              return Card(
                elevation: 4,
                margin: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
                shape: RoundedRectangleBorder(
                  borderRadius: BorderRadius.circular(16),
                ),
                child: ExpansionTile(
                  title: Text(
                    event.eventName,
                    style: const TextStyle(
                      fontWeight: FontWeight.bold,
                      fontSize: 16,
                      color: Colors.deepPurple,
                    ),
                  ),
                  subtitle: Text("Source: $eventSource"),
                  trailing: Icon(
                    eventStatusModel.isValid ? Icons.check_circle : Icons.error,
                    color: eventStatusModel.isValid ? Colors.green : Colors.red,
                  ),
                  childrenPadding: const EdgeInsets.all(14),
                  children: [
                    // ✅ Params Chips
                    Wrap(
                      spacing: 8,
                      runSpacing: 8,
                      children: (event.params ?? {}).entries.map((entry) {
                        return Chip(
                          backgroundColor: Colors.deepPurple.shade50,
                          label: Text(
                            "${entry.key}: ${entry.value}",
                            style: const TextStyle(fontSize: 12),
                          ),
                        );
                      }).toList(),
                    ),

                    const SizedBox(height: 12),

                    // ✅ Action Buttons
                    Row(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        IconButton(
                          tooltip: "Copy cURL",
                          icon: const Icon(Icons.copy),
                          onPressed: () {
                            Clipboard.setData(
                              ClipboardData(
                                text: generateCurl(event.params ?? {}),
                              ),
                            );

                            ScaffoldMessenger.of(context).showSnackBar(
                              const SnackBar(content: Text("cURL Copied!")),
                            );
                          },
                        ),
                        IconButton(
                          tooltip: "Show JSON",
                          icon: const Icon(Icons.code),
                          onPressed: () {
                            final jsonStr = const JsonEncoder.withIndent('  ')
                                .convert(event.toJson());

                            showDialog(
                              context: context,
                              builder: (_) => AlertDialog(
                                title: Text("${event.eventName} JSON"),
                                content: SingleChildScrollView(
                                  child: SelectableText(
                                    jsonStr,
                                    style: const TextStyle(
                                      fontFamily: "SF Mono",
                                    ),
                                  ),
                                ),
                              ),
                            );
                          },
                        ),
                      ],
                    ),

                    // ✅ Schema Validation Error
                    if (!eventStatusModel.isValid) ...[
                      const Divider(),
                      Text(
                        eventStatusModel.message!,
                        style: const TextStyle(
                          fontSize: 12,
                          color: Colors.red,
                        ),
                      ),
                    ],

                    // ✅ Value Validation Error
                    if (valusStatus &&
                        !valueValidator
                            .validateEBEvent(event.toJson())
                            .status) ...[
                      const Divider(),
                      Text(
                        valueValidator.validateEBEvent(event.toJson()).reason!,
                        style: const TextStyle(
                          fontSize: 12,
                          color: Colors.red,
                        ),
                      ),
                    ],
                  ],
                ),
              );
            },
          ),
        ),
      ],
    );
  }

  // ✅ Filter Chips UI
  Widget filterChips() {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          FilterChip(
            label: Text("All (${_analytics.length})"),
            selected: _selectedEventName == null,
            onSelected: (_) {
              setState(() => _selectedEventName = null);
            },
          ),
          const SizedBox(width: 8),
          ..._analyticsFilter.map((name) {
            return Padding(
              padding: const EdgeInsets.only(right: 8),
              child: FilterChip(
                label: Text("$name (${eventCount[name] ?? 0})"),
                selected: _selectedEventName == name,
                onSelected: (_) {
                  setState(() {
                    _selectedEventName =
                        (_selectedEventName == name) ? null : name;
                  });
                },
              ),
            );
          }),
        ],
      ),
    );
  }

  // ✅ Event Filtering Logic (Search + EventName + Source)
  List<EventSchema> filteredEvents() {
    return _analytics.where((event) {
      final matchSearch = searchQuery.isEmpty ||
          jsonEncode(event.toJson())
              .toLowerCase()
              .contains(searchQuery.toLowerCase());

      final matchEvent =
          _selectedEventName == null || event.eventName == _selectedEventName;

      final source = event.params?['analyticsSource']?.toString() ?? "APP";

      final matchSource = _selectedSource == null || _selectedSource == source;

      return matchSearch && matchEvent && matchSource;
    }).toList();
  }

  // ✅ Curl Generator
  String generateCurl(Map<String, dynamic> event) {
    final timestamp = DateTime.now().millisecondsSinceEpoch;

    final payload = {
      "deviceType": "APP",
      "timestamp": timestamp,
      "events": [
        {
          "eventName": event['event'],
          "timestamp": timestamp,
          ...event['params'] ?? {}
        }
      ]
    };

    return '''
curl --location 'http://test.collector.infoedge.com/collectorapi/v1/uba'
--header 'tenantid: ${tenantIdController.text}'
--header 'appversion: ${appVersionController.text}'
--header 'Content-Type: application/json'
--data '${jsonEncode(payload)}'
''';
  }
}
