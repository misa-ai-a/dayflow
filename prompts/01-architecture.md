# DAYFLOW / architecture

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Set up a locked TypeScript workspace: packages/domain (pure functions and clock injection), storage, design, features, apps/web, apps/android and shared fixtures. Keep a working legacy UI path for API 21. Choose maintained dependencies based on actual engine support; transpilation alone does not supply missing Web APIs. Create ports Clock, RoutineStore, NotificationPort, BackupPort and InsightProvider. UI never writes storage directly. Add build, type-check, unit-test and offline smoke scripts, lockfile, dependency notices, CI and an architecture decision record. Verify a clean build without secrets.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
