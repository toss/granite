# @granite-js/screen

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

### Patch Changes

- 68b71d9: fix(android): stop the ReactHost instance exception handler from retaining destroyed screens. Override `createInstanceExceptionHandler()` to keep handling exceptions after the screen is collected.

## 3.0.4

## 3.0.3

## 3.0.2

### Patch Changes

- adf1840: Support React Native 0.87 factory delegate headers while preserving the explicit bridgeless opt-in on older versions. Use the supported default Proguard configuration with Android Gradle Plugin 9.
- 0a062dc: Fix Android host creation cancellation, native bundle evaluation errors and asset bundle loading.

## 3.0.1

### Patch Changes

- 8833be7: Fix Android builds on AGP 9.
  - Use the host app's `compileSdkVersion` when defined, so the libraries pass AGP 9's AAR metadata check against dependencies that require a newer compile SDK.
  - Remove the dynamic `com.facebook.fbjni:fbjni:+` dependency from `@granite-js/screen`. `react-android` already exposes fbjni as an API dependency, so the version now follows React Native instead of resolving to the latest release.

## 3.0.0

## 2.5.5

## 2.5.4

## 2.5.3

## 2.5.2

### Patch Changes

- 32ece65: feat(android): allow apps to handle ReactHost instance exceptions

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

### Patch Changes

- e43e6f0: feat(android): allow apps to handle ReactHost instance exceptions

## 1.0.44

## 1.0.43

## 1.0.42

### Patch Changes

- 8714f31: fix(screen): drop the stray return type on graniteHostDidStart

## 1.0.41

### Patch Changes

- 2b945a0: feat(screen): add graniteHostDidStart to GraniteReactHost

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

## 1.0.8

## 1.0.7

### Patch Changes

- 1cc53b9: fix(android): 16KB Page Size Support
- 5445e88: feat(android): add file-path based bundle evaluation to reduce memory usage
- 2b253fa: feat(android): Support additionalConfigurationSuffixes in GraniteRootExtension to extend React Native dependency substitution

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
