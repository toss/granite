# @granite-js/image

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

- acf74bc: Complete the Android Coil provider with viewless preloading, disk cache clearing, byte progress, request priority scheduling, and GIF/SVG decoding. Allow application image loaders to be reused, preserve non-bitmap image dimensions and failure causes, and apply image props before starting requests. Keep preload batches best-effort and resolve after all requests complete. Memory-cache hits bypass request scheduling, and disk cache clearing finishes before its promise resolves.

  The default provider now creates its own image loader instead of using Coil's global singleton. Applications that configured the singleton must pass it explicitly to `CoilImageProvider(applicationContext, imageLoader = Coil.imageLoader(applicationContext))` to continue sharing its caches, networking configuration, and decoders.

- 3b9c88b: Fix compilation of the default Android OkHttp and iOS SDWebImage providers by importing Android Context and using the correct SDWebImage request modifier type.

## 3.0.0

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

### Patch Changes

- 0eb0277: Fix Android GraniteImage rendering when the native provider view is replaced after the parent view is already laid out.
- 59a4ab7: Reuse the iOS image provider view across source changes.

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

### Patch Changes

- e26b4ea: refactor(android): improve GraniteImage code quality - fix bugs, reduce complexity, introduce DI
- eddab4b: feat(android): implement clearMemoryCache/clearDiskCache for GraniteImage Android

## 1.0.12

## 1.0.11

### Patch Changes

- 1ad07a5: Granite Image Props 개선

## 1.0.10

## 1.0.9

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

## 1.0.0

### Major Changes

- 260daab: feat: introduce support react native 0.84
