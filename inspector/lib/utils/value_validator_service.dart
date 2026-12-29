import 'dart:convert';

import 'package:flutter/services.dart';

final Map<String, ValueValidatorService> _cache = {};

class ValueValidatorModel {
  final bool status;
  final String? reason;

  ValueValidatorModel({required this.status, required this.reason});
}

class ValueValidatorService {
  final Map<String, dynamic> idCompanyMap;

  ValueValidatorService(this.idCompanyMap);

  static Future<ValueValidatorService> loadAssets(String appName) async {
    if (_cache.containsKey(appName)) {
      return _cache[appName]!;
    }
    final path = 'assets/${appName}_companies.json';
    final jsonStr = await rootBundle.loadString(path);
    Map<String, dynamic> jsonMap = json.decode(jsonStr) as Map<String, dynamic>;
    final companiesList = jsonMap['companies'] as List<dynamic>;
    Map<String, dynamic> localIDCompanyName = {};
    for (var company in companiesList) {
      if (company['companyID'] != null && company['companyName'] != null) {
        localIDCompanyName[company['companyID'].toString()] =
            company['companyName'];
      }
    }

    final service = ValueValidatorService(localIDCompanyName);
    _cache[appName] = service;
    return service;
  }

  ValueValidatorModel validateEBEvent(Map<String, dynamic> event) {
    final params = Map<String, dynamic>.from(event['params'] ?? {});
    final companyId = params['companyID'] ?? params['companyId'];
    final companyName = params['companyName'];
    if (idCompanyMap.containsKey(companyId)) {
      final validName = idCompanyMap[companyId];
      if (validName != null && validName == companyName) {
        return ValueValidatorModel(status: true, reason: null);
      } else {
        return ValueValidatorModel(
          status: false,
          reason:
              'Data mismatch issue: \nExpected:$validName \nActual: $companyName',
        );
      }
    }
    return ValueValidatorModel(
      status: false,
      reason: 'Company ID is missing in local companies.json',
    );
  }
}
