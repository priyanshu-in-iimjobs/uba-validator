import 'package:injectable/injectable.dart';
import 'package:uba_event_tester/utils/event_validator_service.dart';
import 'package:uba_event_tester/utils/value_validator_service.dart';

@module
abstract class AppModule {
  @preResolve
  Future<EventValidatorService> provideEventValidator() async {
    return await EventValidatorService.loadFromAsset();
  }

  @preResolve
  Future<ValueValidatorService> providevalueValidator() async {
    return await ValueValidatorService.loadAssets('iimjobs');
  }
}
