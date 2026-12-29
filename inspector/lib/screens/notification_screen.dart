import 'package:flutter/material.dart';
import 'package:uba_event_tester/models/notification_type.dart';

class ModernNotificationSender extends StatefulWidget {
  const ModernNotificationSender({super.key});

  @override
  State<ModernNotificationSender> createState() =>
      _ModernNotificationSenderState();
}

class _ModernNotificationSenderState extends State<ModernNotificationSender> {
  String? selectedAppType;
  String? selectedPlatform;
  NotificationType? selectedNotificationType;
  final TextEditingController emailController = TextEditingController();
  final List<String> emails = [];

  final List<String> appTypes = ["Hirist", "iimjobs"];
  final List<String> platforms = ["Android", "iOS"];
  final List<NotificationType> notificationTypes = [
    const NotificationType(1, "JOBFEED"),
    const NotificationType(3, "SAVED_JOBS_NOTIFICATION"),
    const NotificationType(4, "SAVED_JOBS_NOTIFICATION_HIRIST"),
    const NotificationType(41, "PERSONALIZE_JOBFEED"),
    const NotificationType(42, "SEARCH_PAGE"),
    const NotificationType(43, "PROFILE_SECTION"),
    const NotificationType(11, "JOB_DETAIL"),
    const NotificationType(39, "LANDING_PAGE"),
    const NotificationType(40, "EXPLORE_JOBS_PAGE"),
    const NotificationType(31, "COURSE_DETAIL"),
    const NotificationType(32, "COURSE_FEED"),
    const NotificationType(35, "LEARNING_CENTER"),
    const NotificationType(44, "SURVEY_PAGE"),
    const NotificationType(45, "STORY"),
    const NotificationType(47, "PROFILE_ENRICHMENT"),
  ];

  bool get canSend =>
      selectedAppType != null &&
      selectedPlatform != null &&
      selectedNotificationType != null &&
      emails.isNotEmpty;

  void addEmail() {
    final text = emailController.text.trim();
    if (text.isNotEmpty && RegExp(r"^[\w\.-]+@[\w\.-]+\.\w+$").hasMatch(text)) {
      setState(() {
        emails.add(text);
        emailController.clear();
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Column(
            children: [
              const SizedBox(height: 30),
              buildCard(
                title: "App Type",
                child: Wrap(
                  spacing: 12,
                  children: appTypes.map((type) {
                    return FilterChip(
                      label: Text(
                        type,
                        style: TextStyle(
                          fontWeight: FontWeight.w500,
                          color: selectedAppType == type
                              ? Colors.white
                              : Colors.black,
                        ),
                      ),
                      selected: selectedAppType == type,
                      backgroundColor: Colors.grey.shade200,
                      selectedColor: Colors.deepPurple.shade400,
                      onSelected: (_) {
                        setState(() => selectedAppType = type);
                      },
                    );
                  }).toList(),
                ),
              ),
              buildCard(
                title: "Platform",
                child: Wrap(
                  spacing: 12,
                  children: platforms.map((plat) {
                    final isSelected = selectedPlatform == plat;
                    return ChoiceChip(
                      label: Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Icon(
                            plat == "Android" ? Icons.android : Icons.apple,
                            size: 18,
                            color: isSelected
                                ? Colors.white
                                : (plat == "Android"
                                    ? Colors.green
                                    : Colors.black),
                          ),
                          const SizedBox(width: 6),
                          Text(
                            plat,
                            style: TextStyle(
                              fontWeight: FontWeight.w500,
                              color: isSelected ? Colors.white : Colors.black,
                            ),
                          ),
                        ],
                      ),
                      selected: isSelected,
                      selectedColor: Colors.deepPurple.shade400,
                      backgroundColor: Colors.grey.shade200,
                      onSelected: (_) {
                        setState(() => selectedPlatform = plat);
                      },
                    );
                  }).toList(),
                ),
              ),
              buildCard(
                title: "Notification Type",
                child: DropdownButtonFormField<NotificationType>(
                  decoration: const InputDecoration(
                    border: OutlineInputBorder(),
                    filled: true,
                    fillColor: Colors.white,
                  ),
                  initialValue: selectedNotificationType,
                  hint: const Text("Choose type"),
                  items: notificationTypes
                      .map((t) => DropdownMenuItem(
                            value: t,
                            child: Text(
                              t.name,
                              style: const TextStyle(
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ))
                      .toList(),
                  onChanged: (val) {
                    setState(() => selectedNotificationType = val);
                  },
                ),
              ),
              buildCard(
                title: "User Emails",
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Wrap(
                      spacing: 6,
                      runSpacing: 6,
                      children: emails
                          .map((e) => Chip(
                                label: Text(
                                  e,
                                  style: const TextStyle(
                                    fontWeight: FontWeight.w500,
                                  ),
                                ),
                                deleteIcon: const Icon(Icons.close),
                                onDeleted: () =>
                                    setState(() => emails.remove(e)),
                                backgroundColor: Colors.deepPurple.shade100,
                              ))
                          .toList(),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: emailController,
                      decoration: InputDecoration(
                        hintText: "Enter target email",
                        filled: true,
                        fillColor: Colors.white,
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                        ),
                      ),
                      onSubmitted: (_) => addEmail(),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 30),
              AnimatedSwitcher(
                duration: const Duration(milliseconds: 300),
                child: ElevatedButton.icon(
                  key: ValueKey(canSend),
                  style: ElevatedButton.styleFrom(
                    padding: const EdgeInsets.symmetric(
                        horizontal: 40, vertical: 16),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(16),
                    ),
                    backgroundColor:
                        canSend ? Colors.deepPurple : Colors.grey.shade400,
                    elevation: 6,
                  ),
                  onPressed: canSend
                      ? () {
                          ScaffoldMessenger.of(context).showSnackBar(SnackBar(
                            content: Text(
                              "✅ Notification sent to ${emails.join(", ")}",
                              style: const TextStyle(
                                fontWeight: FontWeight.w500,
                              ),
                            ),
                          ));
                        }
                      : null,
                  icon: Icon(
                    selectedPlatform == "Android" ? Icons.android : Icons.apple,
                    color: Colors.white,
                  ),
                  label: const Text(
                    "Send Notification",
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w600,
                      color: Colors.white,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget buildCard({required String title, required Widget child}) {
    return Container(
      width: double.infinity,
      margin: const EdgeInsets.only(bottom: 16),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        boxShadow: [
          BoxShadow(
            color: Colors.black.withOpacity(0.05),
            blurRadius: 8,
            offset: const Offset(0, 4),
          )
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            title,
            style: const TextStyle(
              fontSize: 16,
              fontWeight: FontWeight.w600,
            ),
          ),
          const SizedBox(height: 12),
          child,
        ],
      ),
    );
  }
}
