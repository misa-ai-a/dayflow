# Privacy notice (draft for review)

**Draft.** The operator's name, contact and retention wording still need to be filled in and reviewed before publication. This is not legal advice.

## Short version

Planora keeps everything on your device. There is no account, no sync, no analytics and no third-party code. If you delete the app or clear site data, your entries are gone, so export a backup first.

## What is stored, and where

- Your check-ins, plans, habit logs, reflections and settings are saved in your browser's local storage (IndexedDB, or localStorage as a fallback) on this device only.
- Nothing is uploaded. The app makes no network request after the page loads; the shipped code contains no analytics, no remote fonts and no third-party scripts.
- Exported backups are plain JSON files. They contain your reflections, which are private text. Store them somewhere you trust.

## What the host can see

If you load Planora from a web address, the host of that address receives ordinary web-server request logs (IP address, user agent, time, the file requested). It does not receive your entries: they never leave the browser. Routine content stays on the device.

## Shared devices

Anyone who can open the browser profile on this device can read your entries. Local storage is not encrypted by this app. On a shared device, use your own profile, or do not enter anything you would not want read.

## Backups and deletion

- Clearing site data, uninstalling, or using Settings -> Erase everything permanently deletes local records. There is no server copy to restore from.
- Export a backup before clearing anything.
- The Android wrapper sets `allowBackup="false"`, so the operating system's backup transport does not copy the database.

## Notifications

If you turn on browser reminders, the notification text is generated on your device and contains only a task label and time. Journal text and health entries are never included. Permission is requested only after you press the button, and denying it does not affect planning.

## Minors

Planora can be used by teenagers; the student preset assumes school or college age but never asks for a birth date. The teen sleep protection keeps 8-10 hours of sleep opportunity by default. A guardian should review this notice for a minor's use.

## Future AI features

None are enabled. The app ships a local rule-based insight provider only. Any future remote provider would need separate informed opt-in, a per-field preview, and its own deletion policy; no API key is present in the web build or the Android project.

## Contact

_To be completed by the operator before publication._
