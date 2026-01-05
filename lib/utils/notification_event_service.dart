import 'package:aws_client/sqs_2012_11_05.dart';

class NotificationEventService {
  final sqs = Sqs(
    region: 'ap-south-1',
    credentials: AwsClientCredentials(
      accessKey: 'YOUR_ACCESS_KEY',
      secretKey: 'YOUR_SECRET_KEY',
    ),
  );

  Future<void> sendMessage() async {
    await sqs.sendMessage(
      queueUrl: "https://sqs.ap-south-1.amazonaws.com/123456789012/my-queue",
      messageBody: "Hello from Flutter!",
    );
  }
}
