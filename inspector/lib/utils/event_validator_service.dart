import 'dart:convert';

import 'package:flutter/services.dart' show rootBundle;
import 'package:uba_event_tester/models/event_schema_model.dart';

class EventValidatorModel {
  final bool isValid;
  final String? message;
  EventValidatorModel(this.isValid, this.message);
}

class EventValidatorService {
  final Map<String, dynamic> supportedEvents;

  EventValidatorService(this.supportedEvents);

  static Future<EventValidatorService> loadFromAsset() async {
    const path = 'assets/events.json';
    final jsonStr = await rootBundle.loadString(path);
    final jsonMap = json.decode(jsonStr) as Map<String, dynamic>;
    return EventValidatorService(jsonMap);
  }

  /// Returns (isValid, explanationMessage)
  EventValidatorModel validateEvent(Map<String, dynamic> event) {
    final name = event['eventName'];
    final params = Map<String, dynamic>.from(event['params'] ?? {});

    if (!supportedEvents.containsKey(name)) {
      return EventValidatorModel(false, "❌ Unsupported event: $name");
    }

    final requiredParams =
        List<String>.from(supportedEvents[name]['requiredParams']);

    final missing =
        requiredParams.where((p) => !params.containsKey(p)).toList();
    if (missing.isNotEmpty) {
      return EventValidatorModel(false, "❌ Unsupported event: $name");
    }

    return EventValidatorModel(true, "Event is valid");
  }

  bool isValueValidationRequired(EventSchema event) {
    if (supportedEvents.containsKey(event.eventName)) {
      final values = supportedEvents[event.eventName];
      return values['valueValidation'] == true;
    }
    return false;
  }
}
