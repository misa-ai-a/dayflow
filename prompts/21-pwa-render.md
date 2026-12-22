# Planora / pwa-render

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Create production web build with manifest, original maskable and standard PNG icons, offline shell, versioned asset hashes, staged service-worker updates and rollback. Cache only static same-origin allowlist, never backups. Provide Render Static Site configuration for actual output directory, correct MIME, HTTPS, CSP and revalidation. Test clean install, offline reload, old tabs during update, data persistence, uninstall warning and user-requested cache reset. Do not depend on network for schedule generation.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
