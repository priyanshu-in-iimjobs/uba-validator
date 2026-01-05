class EventSchema {
  final String eventName;
  final Map<String, dynamic>? params;

  EventSchema({
    required this.eventName,
    required this.params,
  });

  Map<String, dynamic> toJson() => {
        'eventName': eventName,
        'params': params,
      };

  static EventSchema fromJson(Map<String, dynamic> json) {
    return EventSchema(
      eventName: json['eventName'],
      params: json['params'],
    );
  }
}
