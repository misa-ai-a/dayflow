# DAYFLOW / daily-checkin

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Default wake field to the current local clock labelled as an estimate, never a measured wake. Allow actual date and time correction, bedtime, sleep quality, optional mood, energy 1–10 or unknown, health, location context, available windows and session count 0–N. Compute early/on-time/late versus stored target with adjustable tolerance. Branch only when needed: outside → location label and portable minutes; custom → user maps constraint; low motivation → 5-minute start. Auto mode asks only sleep/wake unless a conflict arises. Save deterministic input snapshot and allow replan with preview.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
