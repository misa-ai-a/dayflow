# Planora design system

Version 1.5.0 replaces the interface that shipped in 1.0.0 - 1.2.0 and the two
preview directions that followed it. This document records the one direction
that was chosen, why, and the rules that keep it coherent as the app grows.

## What was wrong before

The old interface was not badly coloured. It was badly layered.

1. **Glass was on the content.** Every card was a translucent panel with a blur
   behind body copy. Three or four translucent panels stacked down a screen, each
   with its own border and glow, and the text sat on whatever the mesh did
   underneath it. That is the cheap version of glassmorphism, and it is why the
   app felt "off" even in the versions that looked tidy in a screenshot.
2. **Every action was tinted.** Each timeline row carried a solid mint "Done"
   pill. Ten rows meant ten primaries, so nothing was primary.
3. **Everything was a box inside a box.** A card held rows; each row was its own
   bordered, rounded box with a hover state. Alignment drifted because the
   timeline, the KPIs, the pillars and the habit cards each had their own
   padding.
4. **Labels shouted.** Five or six wide-tracked uppercase eyebrows per screen
   ("WELCOME BACK", "NEXT ACTION", "TIMELINE") doing the work that size, weight
   and space should do.
5. **The numbers argued.** The Home hero showed a ring at 100% coverage, a "3 / 3"
   and a separate 33% bar in the same block. Two metrics, one shape.

## The direction: quiet glass

One tinted sky behind everything. A calm, near-opaque content layer on top of it.
Real glass only where Apple's Liquid Glass guidance puts it: the navigation and
control layer that floats above the content, never the content itself.

- **Sky** - three soft lights (mint, indigo, warm) at low alpha behind the page.
  It is decoration: it is never behind text and it never moves.
- **Content layer** - cards sit at 88% surface in dark, 90% in light, with a 20px
  blur and a 1px hairline. Text on a card measures 15.6:1 (dark) and 17.2:1
  (light); the dimmest label measures 5.7:1 and 6.1:1. The sky still tints each
  card edge to edge, so the material reads as glass without the copy paying for it.
- **Chrome layer** - the app bar and the floating tab bar are genuinely
  translucent (74% dark / 78% light) with a 30px blur and a specular hairline.
  Inactive tab labels measure 6.1:1 and 5.4:1 on that composite.
- **One accent per screen.** Solid accent is reserved for exactly one thing: the
  primary button. Selected chips, the active tab and the current day use an
  accent *tint* (14% accent over the surface) with accent text. Status colours
  (amber for partly, red for danger) never decorate; they report.
- **No glass on glass.** Sheets, menus and the toast are the only surfaces that
  blur over other surfaces, and each one replaces the layer beneath it rather
  than stacking on it.

## Rules

**Type.** Inter (bundled, variable, SIL OFL) with system-ui fallback. Sizes 11 /
13 / 15 / 17 / 20 / 24 / 30 / 38. Numbers are tabular and slightly tighter than
the text around them. Sentence case everywhere except one 11px uppercase eyebrow
per screen at most. Weight and colour carry hierarchy; letterspacing does not.

**Space.** A 4px grid, 16px page gutters, 12px between cards, 12px rhythm between
blocks inside a card. Nothing is positioned by eye.

**Radius.** Concentric: cards 20px (hero 26px), rows and controls 14px, small
controls 10px, pills fully round. An inner corner is never rounder than the outer
one that contains it.

**Rows.** One list is one card. Rows are separated by a 1px hairline, not by
their own borders and backgrounds. A row is `time | title + meta | check | menu`:
the check is a 36px circle that fills with the accent when done, and every
secondary action (partly, skip, start timer, add a rep, checklist, move, split,
remove) lives behind one "..." button. Ten rows now have ten quiet controls and
exactly one accent.

**Density.** A screen shows what it needs to at a glance: nine timeline rows on
Plan, four habits on Habits, eight pillars on Progress. Density comes from tight
rows and a single card, not from shrinking text below 13px.

**Motion.** 200ms entrance (6px rise), 110ms press, spring only on the switch
knob. Nothing loops, nothing bounces for decoration, `prefers-reduced-motion`
removes all of it.

**Scroll edges.** Content dissolves into the page before it reaches the floating
tab bar, and the app bar carries the same fade underneath. Content never sits
half-visible behind a translucent control.

**Accessibility.** 48px minimum touch targets on primary actions, 40px elsewhere;
focus-visible rings in the accent; switches instead of bare checkboxes; every
row check carries `aria-pressed` and a label that names its row; the eight pillars
and the timeline are plain text and tables, not canvas.

## Screen by screen

- **Home** - date, then one focal card: what to do now, when, how long, how much of
  today is done, and the single primary action. The check-in prompt, the gap
  reminder and the priority list follow in that order, because the next action
  outranks a nag.
- **Plan** - a seven-day strip that fits without horizontal scrolling, then the
  timeline as one card of hairline rows.
- **Habits** - each habit is a row: name, target, one line of progress, a bar, and
  a four-state segmented control. Logging is one tap, and the states are mutually
  exclusive, so they read as one control instead of four buttons.
- **Progress** - the period switch, then one card with the ring, a four-number
  strip, coverage and partly-done bars, then the pillars as a two-column list.
- **Settings** - one column of labelled fields with the label above the input, so
  nothing can drift out of alignment; switches for tracking; goals as rows with an
  inline weight and one button; diagnostics as label/value rows.
- **First run** - four steps, a page title, a progress line, and one primary action
  that takes the width it needs.

## Measured contrast (final colours, composited)

The worst case is text on a card over the brightest light in the sky. `tests/design-contrast.test.mjs`
builds that composite from the real tokens and fails the build below 4.5:1.

| pair | dark | light | minimum |
| --- | --- | --- | --- |
| body text on a card | 15.59:1 | 17.24:1 | 4.5 |
| secondary text on a card | 8.25:1 | 7.62:1 | 4.5 |
| small labels on a card | 5.72:1 | 6.05:1 | 4.5 |
| accent on a card | 12.21:1 | 6.34:1 | 3.0 |
| primary label on accent | 11.05:1 | 6.49:1 | 4.5 |
| inactive tab label on the bar | 6.10:1 | 5.44:1 | 4.5 |
| active tab label on the bar | 9.37:1 | 4.80:1 | 4.5 |

The test also refuses to let the primary button regress into a fill and a label
of the same colour, and refuses a content layer that is transparent enough to
put body copy back on the sky.

## Sources

- Apple, *Meet Liquid Glass* (WWDC25 session 219, 9 June 2025) - "it is best
  reserved for the navigation layer that floats above the content of your app";
  "making it Liquid Glass would make it compete with other elements and muddy the
  hierarchy"; "always avoid glass on glass"; tinting "should only be used to bring
  emphasis to primary elements and actions ... avoid tinting all your elements";
  scroll edge effects dissolve content into the background; reduced transparency,
  increased contrast and reduced motion are material modifiers.
  https://developer.apple.com/videos/play/wwdc2025/219/
- Apple, *Human Interface Guidelines: Materials* - material hierarchy and when a
  material is appropriate.
  https://developer.apple.com/design/human-interface-guidelines/materials
- Google Material Design 3, *Start building with Material 3 Expressive* (13 May
  2025) - emphasis through type weight and scale rather than decoration; group
  content into containers; contrast to emphasise the main takeaway; "hero moments"
  limited to one or two per product; motion springs for hierarchy.
  https://m3.material.io/blog/building-with-m3-expressive
- Material Design 3, *Typography* - the role-based scale (display, headline,
  title, body, label) and emphasized styles used for the one focal card per screen.
  https://m3.material.io/styles/typography/overview

The screen-level patterns - one accent per screen, hairline list rows with a
trailing check, a floating translucent tab bar, a single focal card - are the
ones that hold across the current iOS system apps and the well-made third-party
apps in this category (Things 3, Structured, Fantastical, Linear mobile): a calm
content plane, a single loud element, and navigation that floats rather than
frames.

## First open: one question

`web/js/ui/intent.js` asks "What are you here for?" before setup, one question per screen, then a
confirm screen that states what changes. The answers are load-bearing, not decoration
(`web/js/core/intent.js`):

| Answer | Leads Home with | Habits a fresh install starts with | Tasks the plan adds |
| --- | --- | --- | --- |
| Study | Study (next block, done count) | Recall, Reading, Focus, Plan | Recall, 20m |
| Focus | Focus (minutes focused vs planned) | Focus, Mindfulness, Screen limit | Deep work, 45m |
| Habits | Habits (three rows, tap to log) | Reading, Walking, Mindfulness, Journal | Daily reps, 15m |
| Fitness | Movement (minutes moved) | Walking, Plan, Journal | Training, 30m |
| Sleep | Sleep (last night, bed target) | Journal, Screen limit, Mindfulness | Wind down, 30m |
| Everything | No extra block; the day decides | Reading, Walking, Recall | none |

"Everything" replaces the other answers rather than stacking with them, and the leading goal is the
first specific one picked. Named goals (School, Entrance exam, College, Self-learning) come from the
study follow-up, which appears only when Study is picked. Settings keeps the same question, in the
same words, as a sheet; `applyIntent` never deletes habits or goals the person already has.

## Journal

`web/js/ui/journal.js` is a screen (sixth tab), not a card. Mood (five words, not emoji, so it renders
the same everywhere) then the three prompts, one per step, with `1 of 4` and a 2px progress rule.
The field is a borderless 19px textarea between two hairlines that grows with the text; `Next`,
`Back`, `Skip` on every prompt, `Save entry` on the last. Saved entries appear on the Journal screen
under Today, then a dated history (day, weekday, first line, one line of meta, mood); tapping a row
opens a sheet with the full entry and delete. Home links to the screen in one row and never shows a
form.

## Tabs

Six tabs share the floating glass bar with `flex: 1 1 0` and no fixed column count, so the bar never
wraps; labels are 9.5px, icons 20px, and every screen's footer keeps clear of the bar.

## Setup order, and the sample day

First open runs, in this order: the question, its follow-up (only for Study), the confirm that says
what changes, then setup (roles, wake and bed, goals), then a sample day, then the person's own
confirmation. The sample can never come first: `app.render` shows the question whenever
`intentDone` is false, and setup only after it.

The sample is a preview, not a plan: a dashed panel with a `SAMPLE` badge and "Not your plan yet",
four rows and a count of the rest, times muted, and one primary action (`Use this plan`) with `Back`
and `Skip setup` beside it. Setup's actions sit in a full-bleed bar that fades up from the page, so
the primary is never in the scroll edge's dissolve and never looks disabled.

Confirming setup runs the check-in over the whole day the person described (`from` wake, `until`
bed), so a first open at 11pm still produces a real day instead of an empty one.
