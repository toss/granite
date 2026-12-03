# @granite-js/cookies

## 3.3.0

## 3.2.2

## 3.2.1

## 3.2.0

## 3.1.0

## 3.0.9

## 3.0.8

## 3.0.7

## 3.0.6

## 3.0.5

## 3.0.4

## 3.0.3

## 3.0.2

## 3.0.1

### Patch Changes

- 8833be7: Fix Android builds on AGP 9.
  - Use the host app's `compileSdkVersion` when defined, so the libraries pass AGP 9's AAR metadata check against dependencies that require a newer compile SDK.
  - Remove the dynamic `com.facebook.fbjni:fbjni:+` dependency from `@granite-js/screen`. `react-android` already exposes fbjni as an API dependency, so the version now follows React Native instead of resolving to the latest release.

## 3.0.0

### Patch Changes

- 586459d: Fix `expires` date parsing in the native cookie modules. ISO 8601 strings with milliseconds — the exact output of JavaScript's `Date.prototype.toISOString()` (e.g. `2024-01-01T00:00:00.000Z`) — failed to parse on iOS (`ISO8601DateFormatter` without `.withFractionalSeconds`) and on Android (`SimpleDateFormat` zone letters cannot match the literal `Z` suffix). Worse, both platforms silently dropped the `expires` attribute on parse failure, so the cookie was stored as a session cookie without any error. Now both platforms parse ISO 8601 with and without milliseconds, and `set` rejects an unparseable `expires` value with a descriptive error instead of silently creating a session cookie.

## 2.5.5

## 2.5.4

## 2.5.3

## 2.5.2

## 2.5.1

## 2.5.0

## 2.4.0

## 2.3.2

## 2.3.1

## 2.3.0

## 2.2.0

## 2.1.1

## 2.1.0

## 2.0.2

## 2.0.1

## 2.0.0

## 1.0.45

## 1.0.44

### Patch Changes

- 93732a1: Fix `expires` date parsing in the native cookie modules. ISO 8601 strings with milliseconds — the exact output of JavaScript's `Date.prototype.toISOString()` (e.g. `2024-01-01T00:00:00.000Z`) — failed to parse on iOS (`ISO8601DateFormatter` without `.withFractionalSeconds`) and on Android (`SimpleDateFormat` zone letters cannot match the literal `Z` suffix). Worse, both platforms silently dropped the `expires` attribute on parse failure, so the cookie was stored as a session cookie without any error. Now both platforms parse ISO 8601 with and without milliseconds, and `set` rejects an unparseable `expires` value with a descriptive error instead of silently creating a session cookie.

## 1.0.43

## 1.0.42

## 1.0.41

## 1.0.40

## 1.0.39

## 1.0.38

## 1.0.37

## 1.0.36

## 1.0.35

## 1.0.34

## 1.0.33

## 1.0.32

## 1.0.31

## 1.0.30

## 1.0.29

## 1.0.28

## 1.0.27

## 1.0.26

## 1.0.25

### Patch Changes

- d44c0b0: export withIO API

## 1.0.24

## 1.0.23

## 1.0.22

## 1.0.21

## 1.0.20

## 1.0.19

## 1.0.18

## 1.0.17

## 1.0.16

## 1.0.15

## 1.0.14

## 1.0.13

## 1.0.12

## 1.0.11

## 1.0.10

## 1.0.9

### Patch Changes

- c65bf00: fix: upgrade granite cookies compile sdk to 34

## 1.0.8

## 1.0.7

## 1.0.6

## 1.0.5

## 1.0.4

## 1.0.3

### Patch Changes

- 7694332: chore: RN 0.84-rc.5 -> RN 0.84 bump up

## 1.0.2

### Patch Changes

- b325495: fix(react-native-svg): buffer deps

## 1.0.1

### Patch Changes

- ee26531: fix: align exports map

## 1.0.0

### Major Changes

- 260daab: feat: introduce support react native 0.84
