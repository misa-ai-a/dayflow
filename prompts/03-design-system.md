# DAYFLOW / design-system

Read README.md, prompts/00-master.md and the current implementation before changing files. This is a build request: deliver working code and tests in the repository.

Use assets/tokens.json and web/icon.svg. Create semantic Surface, Button, Chip, TimeField, Sheet, TimelineRow, Meter, Alert and UndoToast with focus, pressed, disabled, busy and error states. Supply dark/light/system plus glass, flat and soft surfaces. Respect system motion and transparency settings. No blur dependency on old devices. Guarantee readable opaque fallback; measure 4.5:1 body text and 3:1 control contrast. Test 320px, tablets, landscape, 200% text and keyboard focus order. Provide a component gallery and per-theme snapshots.

Completion contract: list changed paths, assumptions, acceptance checks, commands actually run, failures and remaining risks. Keep existing data readable, no unrelated rewrites, no placeholder buttons. Do not advance to the next phase until reviewed.
