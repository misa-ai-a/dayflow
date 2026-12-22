# Icon bridge

The launcher icon belongs to the phone, so the page can only ask for a
different one. No bridge (a browser) means no App icon section at all.

## The page sees

```
window.DayflowIcon = {
  variants() -> '["default","dawn","night"]',   // JSON string, ship order
  current()  -> 'dawn',                          // the design really in force
  set('night') -> '{"ok":true,"current":"night"}'
                | '{"ok":false,"error":"unknown-variant"}'
}
```

`web/js/core/icon.js` wraps this and is the only caller.

## How a variant is wired

Three pieces per design, nothing else:

1. `res/drawable/dayflow_<key>.xml` (or any drawable/mipmap) with the artwork.
2. One `<activity-alias>` in `AndroidManifest.xml`:
   `android:name=".Icon<Name>"`, `android:targetActivity=".MainActivity"`,
   `android:icon` / `android:roundIcon` pointing at the artwork, and the
   `MAIN` / `LAUNCHER` intent-filter. Exactly one alias ships `enabled="true"`.
3. One line in `IconBridge.VARIANTS` (`"key" to ".Icon<Name>"`).

`MainActivity` itself carries no LAUNCHER filter: the aliases are the launcher
entries.

## Switching

`setComponentEnabledSetting` on the aliases, new one enabled before the old one
is disabled, both with `DONT_KILL_APP`. That keeps exactly one entry alive at
every moment, keeps the process (and the page) running, and leaves no dead
shortcut. The choice is also written to `dayflow_icon` preferences, and
`current()` reads the component state first, so a restart, a reboot or a
reinstall keeps the last choice.

## Placeholder artwork

`dayflow.xml`, `dayflow_dawn.xml` and `dayflow_night.xml` are the same vector
with three palettes. Dropping in the final art is a file swap: no code, no
manifest edit, as long as the keys stay.
