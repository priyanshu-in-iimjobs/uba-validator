// GENERATED CODE - DO NOT MODIFY BY HAND

// **************************************************************************
// InjectableConfigGenerator
// **************************************************************************

// ignore_for_file: type=lint
// coverage:ignore-file

// ignore_for_file: no_leading_underscores_for_library_prefixes
import 'package:get_it/get_it.dart' as _i174;
import 'package:injectable/injectable.dart' as _i526;

import '../utils/event_validator_service.dart' as _i818;
import '../utils/value_validator_service.dart' as _i54;
import 'modules/app_module_provider.dart' as _i201;

extension GetItInjectableX on _i174.GetIt {
// initializes the registration of main-scope dependencies inside of GetIt
  Future<_i174.GetIt> init({
    String? environment,
    _i526.EnvironmentFilter? environmentFilter,
  }) async {
    final gh = _i526.GetItHelper(
      this,
      environment,
      environmentFilter,
    );
    final appModule = _$AppModule();
    await gh.factoryAsync<_i818.EventValidatorService>(
      () => appModule.provideEventValidator(),
      preResolve: true,
    );
    await gh.factoryAsync<_i54.ValueValidatorService>(
      () => appModule.providevalueValidator(),
      preResolve: true,
    );
    return this;
  }
}

class _$AppModule extends _i201.AppModule {}
