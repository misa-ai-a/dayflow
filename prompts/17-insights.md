# DAYFLOW / insights

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Implement local discovery with optional 2–3 one-tap energy samples per day for 7–10 days. Compare two-hour bins only with repeated samples on distinct dates. Show counts and uncertainty. Propose a peak window, never assert causation. Repeated skips → move, shrink, pause or remove. Keep Accept, Edit, Ignore and Undo. Log reason, previous value, proposed value, accepted time and rule version. Ignored suggestion stays quiet for a configurable cooldown. Test sparse, equal and conflicting signals.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
