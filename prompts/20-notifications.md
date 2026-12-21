# DAYFLOW / notifications

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Implement opt-in per-category reminders, quiet hours, snooze, reschedule, custom sounds where supported and a test action. Ask permission only after a user action. Handle Android notification channels, modern runtime permission, reboot and timezone changes. Prefer inexact jobs; avoid unnecessary exact-alarm privileges. On web explain that reliable closed-browser local alarms are not guaranteed. Provide in-app due list and optional calendar export. Never send journal or health content. Verify denial and revoked permission do not block planning.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
