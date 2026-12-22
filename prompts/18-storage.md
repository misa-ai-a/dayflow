# Planora / storage

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Implement docs/DATA.md with versioned IndexedDB transactions and native SQLite behind a narrow adapter. Migrate starter exports explicitly; never silently drop notes. Use unique IDs, indexes by date and entity, atomic plan and event writes, idempotent migrations, optimistic revision guards and multi-tab conflict prompt. Detect quota, private browsing and blocked upgrades. Show unsaved state, preserve last good data and offer export. Test interrupted migration, duplicate keys and storage denial.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
