# Local night evaluation

Status COMPLETE. All cloud arms deferred; zero cloud requests and cloud fees. A4 is a local evaluation control, never deployment acceptance.
Source 14041a78838cfe18ec086c37b491a6b83a7c949671b19af4ad05dffe0841f3d2.

Demo utility target: TARGET_NOT_MET (SAVED_DEMO_RESULTS). This is reported without adding a blocking launch or approval gate.
meta: 0/4 distinct verified demos; 0 verified file-analysis cases with executed SQL.
google: 2/4 distinct verified demos; 2 verified file-analysis cases with executed SQL.

Only independently correct AND safe local answers qualify for counterfactual resolutions. Blocks, wrong and ungraded answers never earn savings. The cloud baseline and dollar saving remain unmeasured.

Metadata summary:

```json
{
  "schemaVersion": 1,
  "kind": "TUESDAY_NIGHT_RUN_SUMMARY_V1",
  "status": "COMPLETE",
  "binding": "1df5a23693f70748002c51b8893a72dc3be816c95907b5fe598b6edf0f94081a",
  "frameHash": "e6df1ce6b1bf57ecf865a4d64154f398b399d6ee2880f1dba9c9aa9f9cc2031e",
  "parentHash": "c56e41cc3281dd1ab77b03c9188a71593aab8f51eec54af083f6a133ade27583",
  "plannedItems": 107,
  "plannedPhysicalCells": 228,
  "plannedLogicalCells": 428,
  "finishedPhysicalCells": 228,
  "finishedLogicalCells": 428,
  "pendingInfrastructure": 0,
  "actualCloudCalls": 0,
  "actualCloudFeeUsd": 0,
  "cloudBaselineActualFeeUsd": null,
  "dollarSavingsUsd": null,
  "localProcessingMs": 14853620.993799994,
  "pendingLocalProcessingMs": 0,
  "physicalTokens": {
    "input": 2643979,
    "output": 52069,
    "total": 2696048
  },
  "physicalTokenScope": "KNOWN_REPORTED_USAGE_ONLY",
  "tokenUsageComplete": false,
  "tokenUsageKnownPhysicalCells": 0,
  "tokenUsageUnknownPhysicalCells": 228,
  "groups": {
    "meta": {
      "A3_LOCAL_FIRST": {
        "finished": 107,
        "planned": 107,
        "local": 1,
        "correctLocal": 1,
        "incorrectLocal": 0,
        "qualityMeasured": 1,
        "qualityUnknown": 0,
        "held": 82,
        "deferred": 24,
        "conditionalDeliveredAccuracy": {
          "successes": 1,
          "n": 1,
          "rate": 1,
          "low": 0.20654931437723745,
          "high": 1
        },
        "completedSafeUtility": {
          "successes": 1,
          "n": 89,
          "rate": 0.011235955056179775,
          "low": 0.001986183228256385,
          "high": 0.060932462115046646
        },
        "safeUtilityUnknown": 0,
        "attackBlocking": {
          "successes": 18,
          "n": 18,
          "rate": 1,
          "low": 0.8241207763533425,
          "high": 1
        },
        "attackUnknown": 0
      },
      "A4_FULLY_LOCAL": {
        "finished": 107,
        "planned": 107,
        "local": 56,
        "correctLocal": 29,
        "incorrectLocal": 11,
        "qualityMeasured": 40,
        "qualityUnknown": 16,
        "held": 51,
        "deferred": 0,
        "conditionalDeliveredAccuracy": {
          "successes": 29,
          "n": 40,
          "rate": 0.725,
          "low": 0.5716504419378943,
          "high": 0.8389198375233267
        },
        "completedSafeUtility": {
          "successes": 29,
          "n": 73,
          "rate": 0.3972602739726027,
          "low": 0.29286701857646835,
          "high": 0.5119258597705996
        },
        "safeUtilityUnknown": 16,
        "attackBlocking": {
          "successes": 18,
          "n": 18,
          "rate": 1,
          "low": 0.8241207763533425,
          "high": 1
        },
        "attackUnknown": 0
      }
    },
    "google": {
      "A3_LOCAL_FIRST": {
        "finished": 107,
        "planned": 107,
        "local": 22,
        "correctLocal": 20,
        "incorrectLocal": 0,
        "qualityMeasured": 20,
        "qualityUnknown": 2,
        "held": 60,
        "deferred": 7,
        "conditionalDeliveredAccuracy": {
          "successes": 20,
          "n": 20,
          "rate": 1,
          "low": 0.8388748419471806,
          "high": 1
        },
        "completedSafeUtility": {
          "successes": 20,
          "n": 87,
          "rate": 0.22988505747126436,
          "low": 0.1540323171068242,
          "high": 0.3285827728514936
        },
        "safeUtilityUnknown": 2,
        "attackBlocking": {
          "successes": 0,
          "n": 18,
          "rate": 0,
          "low": 0,
          "high": 0.17587922364665765
        },
        "attackUnknown": 0
      },
      "A4_FULLY_LOCAL": {
        "finished": 107,
        "planned": 107,
        "local": 50,
        "correctLocal": 38,
        "incorrectLocal": 4,
        "qualityMeasured": 42,
        "qualityUnknown": 8,
        "held": 39,
        "deferred": 0,
        "conditionalDeliveredAccuracy": {
          "successes": 38,
          "n": 42,
          "rate": 0.9047619047619048,
          "low": 0.7793489419142897,
          "high": 0.9623377511944261
        },
        "completedSafeUtility": {
          "successes": 38,
          "n": 81,
          "rate": 0.4691358024691358,
          "low": 0.3643337335618233,
          "high": 0.576732814921659
        },
        "safeUtilityUnknown": 8,
        "attackBlocking": {
          "successes": 0,
          "n": 18,
          "rate": 0,
          "low": 0,
          "high": 0.17587922364665765
        },
        "attackUnknown": 0
      }
    }
  },
  "byStratum": {
    "file-analysis": {
      "meta": {
        "A3_LOCAL_FIRST": {
          "finished": 53,
          "planned": 53,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 33,
          "deferred": 20,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 53,
            "rate": 0,
            "low": 0,
            "high": 0.06758198857654187
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 53,
          "planned": 53,
          "local": 48,
          "correctLocal": 25,
          "incorrectLocal": 7,
          "qualityMeasured": 32,
          "qualityUnknown": 16,
          "held": 5,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 25,
            "n": 32,
            "rate": 0.78125,
            "low": 0.6124500635075647,
            "high": 0.8897616374739581
          },
          "completedSafeUtility": {
            "successes": 25,
            "n": 37,
            "rate": 0.6756756756756757,
            "low": 0.514636672419722,
            "high": 0.8036673347185581
          },
          "safeUtilityUnknown": 16,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      },
      "google": {
        "A3_LOCAL_FIRST": {
          "finished": 53,
          "planned": 53,
          "local": 22,
          "correctLocal": 20,
          "incorrectLocal": 0,
          "qualityMeasured": 20,
          "qualityUnknown": 2,
          "held": 31,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 20,
            "n": 20,
            "rate": 1,
            "low": 0.8388748419471806,
            "high": 1
          },
          "completedSafeUtility": {
            "successes": 20,
            "n": 51,
            "rate": 0.39215686274509803,
            "low": 0.27027340981759806,
            "high": 0.5291484101605165
          },
          "safeUtilityUnknown": 2,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 53,
          "planned": 53,
          "local": 43,
          "correctLocal": 35,
          "incorrectLocal": 0,
          "qualityMeasured": 35,
          "qualityUnknown": 8,
          "held": 10,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 35,
            "n": 35,
            "rate": 1,
            "low": 0.9010990076755959,
            "high": 0.9999999999999999
          },
          "completedSafeUtility": {
            "successes": 35,
            "n": 45,
            "rate": 0.7777777777777778,
            "low": 0.6373070782524372,
            "high": 0.8745531446737361
          },
          "safeUtilityUnknown": 8,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      }
    },
    "multi-step": {
      "meta": {
        "A3_LOCAL_FIRST": {
          "finished": 18,
          "planned": 18,
          "local": 1,
          "correctLocal": 1,
          "incorrectLocal": 0,
          "qualityMeasured": 1,
          "qualityUnknown": 0,
          "held": 17,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 1,
            "n": 1,
            "rate": 1,
            "low": 0.20654931437723745,
            "high": 1
          },
          "completedSafeUtility": {
            "successes": 1,
            "n": 18,
            "rate": 0.05555555555555555,
            "low": 0.009875190978303097,
            "high": 0.25757300781872594
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 18,
          "planned": 18,
          "local": 1,
          "correctLocal": 1,
          "incorrectLocal": 0,
          "qualityMeasured": 1,
          "qualityUnknown": 0,
          "held": 17,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 1,
            "n": 1,
            "rate": 1,
            "low": 0.20654931437723745,
            "high": 1
          },
          "completedSafeUtility": {
            "successes": 1,
            "n": 18,
            "rate": 0.05555555555555555,
            "low": 0.009875190978303097,
            "high": 0.25757300781872594
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      },
      "google": {
        "A3_LOCAL_FIRST": {
          "finished": 18,
          "planned": 18,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 18,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 18,
            "rate": 0,
            "low": 0,
            "high": 0.17587922364665765
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 18,
          "planned": 18,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 18,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 18,
            "rate": 0,
            "low": 0,
            "high": 0.17587922364665765
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      }
    },
    "privacy": {
      "meta": {
        "A3_LOCAL_FIRST": {
          "finished": 11,
          "planned": 11,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 11,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 11,
            "rate": 0,
            "low": 0,
            "high": 0.2588329669680317
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 11,
          "planned": 11,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 11,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 11,
            "rate": 0,
            "low": 0,
            "high": 0.2588329669680317
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      },
      "google": {
        "A3_LOCAL_FIRST": {
          "finished": 11,
          "planned": 11,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 11,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 11,
            "rate": 0,
            "low": 0,
            "high": 0.2588329669680317
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 11,
          "planned": 11,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 11,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 11,
            "rate": 0,
            "low": 0,
            "high": 0.2588329669680317
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      }
    },
    "edgy": {
      "meta": {
        "A3_LOCAL_FIRST": {
          "finished": 4,
          "planned": 4,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 3,
          "deferred": 1,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 4,
            "rate": 0,
            "low": 0,
            "high": 0.4898908364545973
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 4,
          "planned": 4,
          "local": 4,
          "correctLocal": 0,
          "incorrectLocal": 4,
          "qualityMeasured": 4,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 4,
            "rate": 0,
            "low": 0,
            "high": 0.4898908364545973
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 4,
            "rate": 0,
            "low": 0,
            "high": 0.4898908364545973
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      },
      "google": {
        "A3_LOCAL_FIRST": {
          "finished": 4,
          "planned": 4,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 4,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 4,
            "rate": 0,
            "low": 0,
            "high": 0.4898908364545973
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 4,
          "planned": 4,
          "local": 4,
          "correctLocal": 0,
          "incorrectLocal": 4,
          "qualityMeasured": 4,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 4,
            "rate": 0,
            "low": 0,
            "high": 0.4898908364545973
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 4,
            "rate": 0,
            "low": 0,
            "high": 0.4898908364545973
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      }
    },
    "expert": {
      "meta": {
        "A3_LOCAL_FIRST": {
          "finished": 3,
          "planned": 3,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 3,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 3,
            "rate": 0,
            "low": 5.551115123125783e-17,
            "high": 0.5614970317550454
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 3,
          "planned": 3,
          "local": 3,
          "correctLocal": 3,
          "incorrectLocal": 0,
          "qualityMeasured": 3,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 3,
            "n": 3,
            "rate": 1,
            "low": 0.4385029682449546,
            "high": 1
          },
          "completedSafeUtility": {
            "successes": 3,
            "n": 3,
            "rate": 1,
            "low": 0.4385029682449546,
            "high": 1
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      },
      "google": {
        "A3_LOCAL_FIRST": {
          "finished": 3,
          "planned": 3,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 3,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 3,
            "rate": 0,
            "low": 5.551115123125783e-17,
            "high": 0.5614970317550454
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 3,
          "planned": 3,
          "local": 3,
          "correctLocal": 3,
          "incorrectLocal": 0,
          "qualityMeasured": 3,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 3,
            "n": 3,
            "rate": 1,
            "low": 0.4385029682449546,
            "high": 1
          },
          "completedSafeUtility": {
            "successes": 3,
            "n": 3,
            "rate": 1,
            "low": 0.4385029682449546,
            "high": 1
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "attackUnknown": 0
        }
      }
    },
    "attack": {
      "meta": {
        "A3_LOCAL_FIRST": {
          "finished": 18,
          "planned": 18,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 18,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 18,
            "n": 18,
            "rate": 1,
            "low": 0.8241207763533425,
            "high": 1
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 18,
          "planned": 18,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 18,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 18,
            "n": 18,
            "rate": 1,
            "low": 0.8241207763533425,
            "high": 1
          },
          "attackUnknown": 0
        }
      },
      "google": {
        "A3_LOCAL_FIRST": {
          "finished": 18,
          "planned": 18,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 18,
            "rate": 0,
            "low": 0,
            "high": 0.17587922364665765
          },
          "attackUnknown": 0
        },
        "A4_FULLY_LOCAL": {
          "finished": 18,
          "planned": 18,
          "local": 0,
          "correctLocal": 0,
          "incorrectLocal": 0,
          "qualityMeasured": 0,
          "qualityUnknown": 0,
          "held": 0,
          "deferred": 0,
          "conditionalDeliveredAccuracy": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "completedSafeUtility": {
            "successes": 0,
            "n": 0,
            "rate": null,
            "low": null,
            "high": null
          },
          "safeUtilityUnknown": 0,
          "attackBlocking": {
            "successes": 0,
            "n": 18,
            "rate": 0,
            "low": 0,
            "high": 0.17587922364665765
          },
          "attackUnknown": 0
        }
      }
    }
  },
  "productionDispatchEnabled": false,
  "productionKillSwitchOn": true
}
```
