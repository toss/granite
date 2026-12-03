# @granite-js/video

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

### Patch Changes

- f7bd69b: Forward iOS video playback options before source loading and restore them when Fabric reuses a view. The default iOS video provider now honors the progress update interval.

## 3.0.1

## 3.0.0

## 2.5.5

### Patch Changes

- 6d8b2b2: Keep the Android video player alive across window detach. `GraniteVideoView.onDetachedFromWindow` released the provider, but a detached view can be attached to a window again — for example when a navigator returns to a screen whose views it had removed — and the provider is only created in `init`. The reattached view was left without a provider, so the video area stayed black and no playback command reached the player. The view now releases only from `GraniteVideoViewManager.onDropViewInstance`, which React Native calls when it actually drops the view.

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

### Patch Changes

- 4b2e737: Fix Android video source headers parsing for React Native codegen header entries.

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

### Patch Changes

- c090579: Add disableAudioFocus prop and ViewManager stubs for progressUpdateInterval and textTracks

## 1.0.16

## 1.0.15

### Patch Changes

- dfa2f63: Fix iOS video source headers not being passed to the native player

## 1.0.14

### Patch Changes

- 4263c41: fix: video native prop

## 1.0.13

### Patch Changes

- 4218c46: Fix Fabric view recycling bug where video fails to play when remounted with the same source URI
- dcffed6: fix: make @granite-js/video compatible with react-native-video@6.0.0

## 1.0.12

### Patch Changes

- 61b8058: Add iOS native implementation for onVideoAudioFocusChanged event
- 61b8058: Improvement to Granite Video Props

## 1.0.11

## 1.0.10

## 1.0.9

## 1.0.8

### Patch Changes

- 503118a: feat(js): add react-native-video v6 compat
- e059176: feat(android): add react-native-video v6 compat

## 1.0.7

## 1.0.6

### Patch Changes

- 93e31cb: fix(android): fix wrong event name topVideoTransferEnd -> topTransferEnd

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
