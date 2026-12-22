# Icon bridge

The launcher icon belongs to Android, so the page can only request a variant. A browser build has no icon bridge and does not show the app-icon setting.

## Launcher artwork

The three launcher aliases in `AndroidManifest.xml` use `@mipmap/ic_launcher` and `@mipmap/ic_launcher_round`. They currently share the same Planora art. Android 26+ resolves the adaptive icon definitions in `res/mipmap-anydpi-v26/`, using background, foreground and monochrome layers in `res/drawable-nodpi/`. Older Android versions use the raster mipmap ladder.

The monochrome resource is a transparent white leaf alpha mask. Notification status icons use the separate 24dp density-aware `ic_stat_planora` alpha mask, never the colored launcher image. Notifications use the launcher artwork as their large icon.

`IconBridge.VARIANTS` still maps default, dawn and night settings to separate aliases. Since this build uses the same art for all three aliases, switching variants does not change the visible icon yet.
