# DAYFLOW / future-ai

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Implement contracts/insights.ts with deterministic local rules as sole default. A future remote provider must require separate informed opt-in, per-field preview, revocation and deletion policy. Do not include an API key in web or APK. Exclude private notes and health by default. Limit provider to typed suggestions; enforce constraints locally and require human confirmation. Network failure, invalid output and cancellation must fall back locally. Test with a fake provider only; no live AI integration in this release.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
