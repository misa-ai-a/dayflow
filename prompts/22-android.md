# DAYFLOW / android

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Use docs/ANDROID.md. Build Kotlin app minSdk 21, locally packaged content, no remote page loads. Replace starter file URL with a vetted local origin loader compatible with supported Android versions. Keep file access off in production. Implement native storage and document picker import/export via narrow origin-checked messages, no generic JS bridge. Include native fallback for old WebViews without required features. Test system back, edge-to-edge, rotation, process death, large text, screen reader and API 21 physical device. Never claim universal support without evidence.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
