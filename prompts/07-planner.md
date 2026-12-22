# DAYFLOW / planner

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Implement docs/RULES.md with half-open intervals, local timezone, midnight and daylight saving handling. Subtract locked commitments, meals, rest, sleep and completed or running blocks. Never move a fixed event silently. Place flexible demands by priority, deadline and stable ID. Try full, then approved micro, else list unscheduled with reason. Replan only unlocked future tasks. Persist decisions, explanation codes and reversible diffs. Property-test no overlap, no negative durations, stable repeated planning and no task duplication after reopening.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
