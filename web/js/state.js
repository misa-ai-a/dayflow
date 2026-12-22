/**
 * Application state and actions. One place owns the model; views only render
 * it and call actions. Every mutation goes through the storage port.
 */
import {
  dayKey, minutesOfDay, parseClock, formatClock, addDays, daysBetween, isDayKey, fromDayKey, humanDuration,
} from './core/time.js';
import { planDay, RULE_VERSION, REASON_TEXT, fitManual } from './core/rules.js';
import { buildStudentDay, revisionsDueOn, capacityReport } from './core/student.js';
import { examsFromProfile } from './core/examplan.js';
import { rampState, studyPlanFor } from './core/ramp.js';
import { durationFor } from './core/timing.js';
import { labelFor } from './core/i18n.js';
import { varyLabels } from './core/labels.js';
import { iconState, setIcon } from './core/icon.js';
import { inferType, kindForType } from './core/tasktype.js';
import { learnProposals, proposalQuestion, proposalLabel, changedThisWeek, weekKey, alreadyAnswered } from './core/learn.js';
import { nextAsk, askBudget, recordAnswer, askQuestion } from './core/asks.js';
import { buildDayForRoles, punctuality, reviewDue } from './core/days.js';
import { evaluateAll, applyDecision, logOpportunity, createLibraryHabits, fromLibrary } from './core/habits.js';
import { evaluateIntensity, applyIntensityChange, applyManualStep, undoIntensityChange, undoableChange, intensityMessage, currentTarget } from './core/intensity.js';
import { libraryFor } from './core/library-profiles.js';
import { allocate } from './core/goals.js';
import { nextWakeReview, sleepOpportunity } from './core/sleep.js';
import { energyPeak, repeatedSkips, decide as decideInsight, isQuiet } from './core/insights.js';
import { daySummary, periodSummary, reportWindows, graceDays, pillarLevel, PILLARS, sleepReport, pillarForKind, activitySummary } from './core/progress.js';
import { validateBackup, mergeBackups, emptyBackup, BACKUP_FORMAT, BACKUP_VERSION, byteSize } from './core/backup.js';
import { t } from './core/i18n.js';
import { normalizeIntent, normalizeEffort, filterByEffort, suggestedHabits as intentHabits, goalTitles as intentGoalTitles } from './core/intent.js';
import { applyNotifications, applyPendingActions, alertPlan } from './core/notify.js';
import { pushStepNotificationText } from './core/steps.js';
import { rememberView } from './core/smart-entry.js';
import { normalizeRoutine, routineFor, routineCovers } from './core/routine.js';

const DEFAULT_PROFILE = {
  roles: ['student'],
  wake: '07:00',
  bed: '22:00',
  sleepNeed: 540,
  effort: 'balanced',
  commitments: [],
  startDate: null,
  locale: 'en',
  teen: null,
  onboardingDone: false,
  intent: null,
  intentDone: false,
  createdAt: null,
};

const DEFAULT_PREFS = {
  theme: 'dark',
  skin: 'violet',
  accent: 'mint',
  drafts: {},
  surface: 'glass',
  density: 'comfortable',
  locale: 'en',
  reducedMotion: false,
  smartEntry: true,
  tracking: { steps: true, energy: true, journal: true, mood: true, movement: true, study: true, sleep: true, habits: true, food: false, water: false, screen: false, weight: false },
  reminders: { enabled: false, categories: {checkin: true, evening: true, habit: false}, quietFrom: '22:00', quietTo: '07:00' },
  widgetVisibility: { priorities: true, energy: true, insights: true },
};

function blankDay(date) {
  return {
    date,
    revision: 0,
    input: null,
    blocks: [],
    unplaced: [],
    conflicts: [],
    changes: [],
    reason: null,
    ruleVersion: RULE_VERSION,
  };
}

function isoAt(date, minutes) {
  const d = fromDayKey(date);
  d.setMinutes(minutes);
  return d.toISOString();
}

export function createApp(env) {
  const store = env.store;
  const clock = env.clock || (() => new Date());
  const storage = env.storage || null; // Storage-like for backups download
  const listeners = new Set();

  const state = {
    ready: false,
    storageKind: store.backendKind,
    storageWarning: env.storageWarning || null,
    saveState: 'idle',
    saveMessage: null,
    today: dayKey(clock()),
    selectedDate: dayKey(clock()),
    view: 'home',
    locale: 'en',
    theme: 'dark',
    surface: 'glass',
    density: 'comfortable',
    reducedMotion: false,
    profile: { ...DEFAULT_PROFILE },
    prefs: JSON.parse(JSON.stringify(DEFAULT_PREFS)),
    goals: [],
    habits: [],
    events: [],
    days: {},
    journal: {},
    samples: [],
    suggestions: [],
    decisions: [],
    mode: { type: 'normal', until: null },
    toast: null,
    undo: null,
    lastPlan: null,
    error: null,
    progressPeriod: 'week',
  };

  const emit = () => {
    // One counter for the whole state: caches keyed on it drop the moment
    // anything changes, and nothing has to guess what was mutated.
    state.rev = (state.rev || 0) + 1;
    for (const fn of listeners) fn(state);
  };
  const subscribe = (fn) => {
    listeners.add(fn);
    return () => listeners.delete(fn);
  };
  const T = (key, vars) => t(state.locale, key, vars);

  const toast = (message, options = {}) => {
    state.toast = { message, kind: options.kind || 'info', actionLabel: options.actionLabel || null, action: options.action || null, at: Date.now() };
    emit();
  };

  /**
   * Hands the device what it needs to fire notifications: the plan in the
   * current language, the steps notification's words, and any button pressed
   * while the app was closed.
   */
  function syncDevice(locale = state.locale) {
    try {
      // Three days, not one: a day the app is never opened still needs its reminders.
      applyNotifications(state.prefs, locale, alertPlan(state, locale, { days: 3 }));
      pushStepNotificationText(locale);
    } catch (error) {
      // Notifications must never stop the app from starting.
    }
    try {
      const pending = applyPendingActions({ markBlock, logHabit, moveBlock });
      if (pending && typeof pending.catch === 'function') pending.catch(() => {});
    } catch (error) {
      // The outbox keeps whatever could not be applied yet.
    }
  }

  async function init() {
    await store.init();
    store.on((s) => {
      state.saveState = s.status;
      state.saveMessage = s.message;
      emit();
    });
    const profile = await store.getProfile();
    const prefs = await store.getPreferences();
    if (profile) state.profile = { ...DEFAULT_PROFILE, ...profile };
    if (prefs) {
      state.prefs = { ...JSON.parse(JSON.stringify(DEFAULT_PREFS)), ...prefs, tracking: { ...DEFAULT_PREFS.tracking, ...(prefs.tracking || {}) }, reminders: { ...DEFAULT_PREFS.reminders, ...(prefs.reminders || {}) }, widgetVisibility: { ...DEFAULT_PREFS.widgetVisibility, ...(prefs.widgetVisibility || {}) } };
      state.theme = prefs.theme || state.theme;
      state.surface = prefs.surface || state.surface;
      state.density = prefs.density || state.density;
      state.locale = prefs.locale || state.profile.locale || 'en';
    }
    state.goals = (await store.getGoals()) || [];
    state.habits = (await store.getHabits()) || [];
    state.events = (await store.getEvents()) || [];
    state.samples = (await store.getSamples()) || [];
    const days = await store.listDays();
    state.days = {};
    for (const d of days) state.days[d.date] = d;
    state.today = dayKey(clock());
    state.selectedDate = state.today;
    state.ready = true;
    emit();
    syncDevice();
    return state;
  }

  /**
   * How long the person has been away, in days. Counted from the last day that
   * had anything in it, so a gap is noticed without being turned into a lecture.
   */
  function daysAway(today = state.today) {
    // A gap is measured from the last day that had a plan, not from the last
    // tick: someone who planned every day and ticked nothing was not away.
    const dates = Object.keys(state.days || {}).filter((d) => {
      const day = state.days[d];
      return d < today && day && Array.isArray(day.blocks) && day.blocks.some((b) => b.kind !== 'break');
    }).sort();
    const last = dates[dates.length - 1];
    if (!last) return 0;
    const diff = Math.round((new Date(today + 'T00:00:00') - new Date(last + 'T00:00:00')) / 86400000);
    return Math.max(0, diff);
  }

  const currentDay = (date = state.selectedDate) => state.days[date] || blankDay(date);

  // ---- profile & preferences -------------------------------------------------
  async function saveProfile(patch) {
    state.profile = { ...state.profile, ...patch };
    if (!state.profile.startDate) state.profile.startDate = state.today;
    state.profile.createdAt = state.profile.createdAt || new Date().toISOString();
    await store.putProfile(state.profile);
    emit();
    return state.profile;
  }

  async function savePrefs(patch) {
    state.prefs = { ...state.prefs, ...patch };
    state.theme = state.prefs.theme;
    state.surface = state.prefs.surface;
    state.density = state.prefs.density;
    state.locale = state.prefs.locale;
    await store.putPreferences(state.prefs);
    emit();
  }

  /**
   * The first question's answers. They are load-bearing: the habits a fresh
   * install starts with, the goals to weight, the extra tasks the next plan
   * gets, and which block leads Home.
   */
  async function applyIntent(raw) {
    const intent = normalizeIntent({ ...raw, setAt: new Date().toISOString() });
    await saveProfile({ intent, intentDone: true });
    if (!state.habits.length) await ensureHabits();
    for (const title of intentGoalTitles(intent)) {
      if (state.goals.some((goal) => goal.title.toLowerCase() === title.toLowerCase())) continue;
      // First run has no cap: every goal they picked becomes an active goal.
      try { await addGoal(title, 70, { unlimited: true }); } catch (error) { /* reported in Settings */ }
    }
    return intent;
  }

  async function setLocale(locale) {
    await savePrefs({ locale });
    await saveProfile({ locale });
    // Notifications carry text, so a language switch reschedules them.
    syncDevice(locale);
  }

  /**
   * The plan follows the day, not the other way round. When the first pending
   * block was due more than fifteen minutes ago, the remaining day is rebuilt
   * from now: past blocks go, meals keep their own times, and whatever study
   * time still fits is placed and said out loud.
   */
  function planStale(date = state.today) {
    const day = state.days[date];
    if (!day || !Array.isArray(day.blocks) || !day.blocks.length) return false;
    if (!day.input) return false;
    const now = minutesOfDay(clock());
    const pending = day.blocks.filter((b) => b.status !== 'done' && b.status !== 'partial' && !b.locked);
    if (!pending.length) return false;
    const firstStart = pending.reduce((min, b) => Math.min(min, Number.isInteger(b.start) ? b.start : min), Infinity);
    return Number.isFinite(firstStart) && now >= firstStart + 15;
  }

  async function reanchor(date = state.today) {
    if (!planStale(date)) return false;
    const day = state.days[date];
    const pendingBefore = day.blocks.filter((b) => b.status !== 'done' && b.status !== 'partial');
    const studyMinutes = (list) => list.filter((b) => b.kind === 'study').reduce((sum, b) => sum + Math.max(0, (b.end || 0) - (b.start || 0)), 0);
    const studyBefore = studyMinutes(pendingBefore);
    const from = minutesOfDay(clock());
    await runCheckin({ ...day.input, date }, {
      silent: true,
      reanchor: { at: new Date().toISOString(), from, studyBefore, dropped: pendingBefore.length },
    });
    state.reanchorNote = state.days[date].reanchor || null;
    emit();
    return true;
  }

  async function setTracking(key, on) {
    await savePrefs({ tracking: { ...state.prefs.tracking, [key]: on } });
    if (!on) toast(T('settings.trackingHint'));
  }

  // ---- planning --------------------------------------------------------------
  /**
   * One builder per role (student, working, business, homemaker, mixed,
   * custom). The builder supplies the task sequence and any fixed locks.
   */
  /**
   * The goal answers are not decoration: study hours set how long the study
   * blocks are, focus length sets the deep-work block, wind-down becomes a real
   * block at the end of the evening, and the sleep target sets bedtime.
   */
  /**
   * A tracked habit with a slot becomes a small block on the day. A habit with
   * no slot stays a list row: the app never invents a time for it.
   */
  function habitBlocks() {
    const list = Array.isArray(state.habits) ? state.habits : [];
    return list
      .filter((habit) => habit && habit.archived !== true && habit.slot)
      .map((habit) => ({
        id: habit.id,
        label: habit.name || habit.label || 'Habit',
        slot: habit.slot === 'evening' ? 'evening' : 'morning',
        minutes: Math.max(2, Math.min(30, Number(habit.minutes) || 5)),
        notBefore: habit.notBefore || null,
      }));
  }

  /**
   * A change the person accepted, applied to the block it belongs to. Without
   * this the learned change would sit in a log and the plan would ignore it.
   */
  function applyOverrides(tasks) {
    const overrides = state.prefs.blockOverrides || {};
    const out = [];
    for (const task of tasks) {
      const change = overrides[task.id];
      if (!change) { out.push(task); continue; }
      if (change.hidden) continue;
      const next = { ...task };
      if (Number.isFinite(change.minutes)) {
        next.minutes = change.minutes;
        next.microMinutes = change.minutes;
        next.minChunk = Math.min(Number(next.minChunk) || change.minutes, change.minutes);
      }
      if (Number.isFinite(change.start)) next.notBefore = clockText(change.start);
      out.push(next);
    }
    return out;
  }

  function applyGoalDetail(tasks, detail, bed) {
    const out = tasks.map((task) => ({ ...task }));
    const d = detail || {};
    // The ramp sets the total; the onboarding answer is the fallback when no
    // ramp is stored yet. Total grows, sittings grow, no sitting over an hour.
    const ramp = d.ramp && Number(d.ramp.capacity)
      ? studyPlanFor(rampState({
        capacity: d.ramp.capacity,
        sittings: d.ramp.sittings,
        completion: d.ramp.completion,
        misses: d.ramp.misses,
        examDaysLeft: d.ramp.examDaysLeft,
      }))
      : null;
    const studyHours = ramp ? ramp.totalMinutes / 60 : (Number(d.studyHours) || 0);
    if (ramp) {
      // The ramp owns both numbers: how many sittings, and how long each one is.
      // Extra sittings the template carries are removed, not shortened, so the
      // day never quietly holds more study than the person agreed to.
      const study = out.filter((t) => t.kind === 'study');
      const keep = study.slice(0, ramp.sittings);
      const drop = new Set(study.slice(ramp.sittings).map((t) => t.id));
      for (let i = out.length - 1; i >= 0; i -= 1) if (drop.has(out[i].id)) out.splice(i, 1);
      for (const task of keep) {
        task.minutes = ramp.minutesPerSitting;
        task.microMinutes = ramp.minutesPerSitting;
        task.minChunk = ramp.minutesPerSitting;
      }
    } else if (studyHours > 0) {
      const study = out.filter((t) => t.kind === 'study');
      if (study.length) {
        // No single sitting longer than an hour: the answer is a total, and a
        // total is spread over sittings a person actually finishes.
        const per = Math.min(60, Math.max(15, Math.round(((studyHours * 60) / study.length) / 5) * 5));
        for (const task of study) {
          // The answer is the length of a sitting: a 3-hour answer across four
          // blocks is 45 minutes each, not four 30-minute pieces.
          task.minutes = per;
          task.microMinutes = per;
          task.minChunk = per;
        }
      }
    }
    const focusLength = Number(d.focusLength) || 0;
    if (focusLength > 0) {
      for (const task of out) {
        if (task.kind === 'focus' || /focus|deep work/i.test(task.label || '')) {
          task.minutes = focusLength;
          task.minChunk = Math.min(Number(task.minChunk) || 25, focusLength);
        }
      }
    }
    const windDown = Number(d.windDown) || 0;
    if (windDown > 0 && !out.some((t) => t.kind === 'wind-down')) {
      out.push({
        id: 'goal-winddown',
        label: 'Wind-down',
        kind: 'wind-down',
        minutes: windDown,
        microMinutes: 10,
        order: 2000,
        notBefore: Math.max(0, parseClock(bed) - windDown),
        tags: [],
      });
    }
    return out;
  }

  // ---- the day's questions ------------------------------------------------
  /** The one question worth asking right now, or null. */
  function currentAsk() {
    const day = currentDay();
    // The mode is live, not baked into the day: a recovery set at 11:05 has to
    // silence the 11:10 question, not wait for tomorrow's plan.
    const raw = state.mode || { type: 'normal', until: null };
    const live = !raw.until || new Date(raw.until).getTime() > clock().getTime() ? (raw.type || 'normal') : 'normal';
    const mode = live !== 'normal' ? live : (day.mode || 'normal');
    const ask = nextAsk({
      now: minutesOfDay(clock()),
      date: state.today,
      day,
      profile: state.profile,
      prefs: state.prefs,
      mode,
      // The stage reads the days that actually have a plan, so a return after a
      // gap is detected from evidence, not from a counter.
      days: state.days,
    });
    if (!ask) return null;
    return { ...ask, question: askQuestion(ask, state.locale) };
  }

  /** Answer it: the budget, the cooldown and the small effects it carries. */
  async function answerAsk(kind, value) {
    const ask = currentAsk();
    if (!ask || ask.key !== kind) return null;
    const budget = askBudget(state.prefs, state.today);
    const next = recordAnswer(budget, ask, value, clock().toISOString());
    await savePrefs({ asks: next });
    if (kind === 'wake' && value) await saveProfile({ wake: value, wakeConfirmedFor: state.today });
    if (kind === 'energy' && value) {
      state.events = state.events.concat([{
        id: 'ev:energy:' + state.today,
        date: state.today,
        taskKey: null,
        label: 'Energy',
        kind: 'energy',
        minutes: null,
        pillar: null,
        status: value,
        occurredAt: clock().toISOString(),
        recordedAt: clock().toISOString(),
        source: 'ask',
      }]);
    }
    emit();
    return next;
  }

  // ---- what the app has learned -------------------------------------------
  /**
   * Proposals, not changes. Each one needs the person's yes, one per block per
   * week, and every accepted change is written down so it can be read or undone.
   */
  function learnState() {
    const learn = state.prefs.learn || {};
    return { log: Array.isArray(learn.log) ? learn.log : [], dismissed: Array.isArray(learn.dismissed) ? learn.dismissed : [] };
  }

  function learnQueue() {
    const { log, dismissed } = learnState();
    return learnProposals({
      days: state.days,
      today: state.today,
      profile: state.profile,
      prefs: state.prefs,
      habits: state.habits,
    })
      .filter((proposal) => !dismissed.includes(proposal.id))
      .filter((proposal) => !alreadyAnswered(proposal, log))
      .filter((proposal) => !changedThisWeek(proposal, log, state.today))
      .map((proposal) => ({ ...proposal, ask: proposalQuestion(proposal, state.locale) }));
  }

  async function acceptProposal(proposal) {
    if (!proposal || !proposal.id) return null;
    const { log } = learnState();
    const overrides = { ...(state.prefs.blockOverrides || {}) };
    if (proposal.blockId) {
      const current = overrides[proposal.blockId] || {};
      if (proposal.kind === 'drop') overrides[proposal.blockId] = { ...current, hidden: true };
      else if (proposal.kind === 'longer' || proposal.kind === 'shorter') overrides[proposal.blockId] = { ...current, minutes: proposal.to };
      else if (proposal.kind === 'shift-time') overrides[proposal.blockId] = { ...current, start: proposal.to };
    }
    const entry = {
      id: 'learn-' + Date.now().toString(36),
      proposalId: proposal.id,
      blockId: proposal.blockId,
      kind: proposal.kind,
      label: proposalLabel(proposal, state.locale),
      from: proposal.from,
      to: proposal.to,
      reason: proposal.reason,
      evidence: proposal.evidence,
      week: weekKey(state.today),
      at: clock().toISOString(),
      accepted: true,
    };
    await savePrefs({ blockOverrides: overrides, learn: { ...learnState(), log: log.concat([entry]) } });
    // The plan changes from tomorrow: today already happened.
    state.learnNote = proposal.ask;
    emit();
    return entry;
  }

  async function dismissProposal(proposal) {
    if (!proposal || !proposal.id) return;
    const { log, dismissed } = learnState();
    await savePrefs({
      learn: {
        ...learnState(),
        dismissed: dismissed.concat([proposal.id]),
        log: log.concat([{
          id: 'learn-' + Date.now().toString(36),
          proposalId: proposal.id,
          blockId: proposal.blockId,
          kind: proposal.kind,
          label: proposal.label,
          at: clock().toISOString(),
          accepted: false,
          week: weekKey(state.today),
        }]),
      },
    });
    emit();
  }

  async function undoLearn(entryId) {
    const { log } = learnState();
    const entry = log.find((item) => item.id === entryId);
    if (!entry) return;
    const overrides = { ...(state.prefs.blockOverrides || {}) };
    if (entry.blockId) delete overrides[entry.blockId];
    await savePrefs({
      blockOverrides: overrides,
      learn: { ...learnState(), log: log.filter((item) => item.id !== entryId) },
    });
    emit();
  }

  /**
   * What fills a long empty stretch for this role. A student practices, a job
   * has work to do, a home has its own work, and anyone can read or walk.
   */
  function fillersFor(roles, mode) {
    const list = Array.isArray(roles) ? roles : [];
    // On a travel day the fill of a long stretch has to be something that works
    // in a seat: reading, a recall pass, a walk at a stop.
    if (mode === 'travel') return [
      { label: 'Reading', kind: 'optional' },
      { label: 'Recall', kind: 'recall' },
      { label: 'Walk', kind: 'movement' },
    ];
    if (list.includes('student')) return [
      { label: 'Practice', kind: 'practice' },
      { label: 'Reading', kind: 'optional' },
      { label: 'Revision', kind: 'revision' },
    ];
    if (list.includes('working') || list.includes('business') || list.includes('mixed')) return [
      { label: 'Deep work', kind: 'focus' },
      { label: 'Reading', kind: 'optional' },
      { label: 'Walk or stretch', kind: 'movement' },
    ];
    if (list.includes('homemaker')) return [
      { label: 'Ghar ka kaam', kind: 'essential' },
      { label: 'Reading', kind: 'optional' },
      { label: 'Walk or stretch', kind: 'movement' },
    ];
    if (list.includes('fitness') && !list.includes('student')) return [
      { label: 'Walk', kind: 'movement' },
      { label: 'Stretch', kind: 'movement' },
      { label: 'Mobility', kind: 'movement' },
    ];
    return [
      { label: 'Practice', kind: 'practice' },
      { label: 'Reading', kind: 'optional' },
      { label: 'Walk or stretch', kind: 'movement' },
    ];
  }

  function tasksFor(input) {
    const built = buildDayForRoles(state.profile.roles || [], {
      date: input.date,
      classes: Number.isFinite(Number(input.classes)) ? Number(input.classes) : null,
      classCount: Number.isFinite(Number(input.classes)) ? Number(input.classes) : 0,
      classStart: input.classStart,
      classMinutes: input.classMinutes,
      includeGames: input.includeGames !== false,
      commuteMinutes: input.commuteMinutes,
      focusMinutes: input.focusMinutes,
      meetings: input.meetings,
      deadline: input.deadline,
      locks: input.locks,
      tasks: input.customTasks,
      intent: state.profile.intent,
      // Every exam the student named, so a sitting carries the subject and the
      // exam it belongs to instead of a generic "Study".
      exams: examsFromProfile(state.profile),
      coaching: (state.profile.goalDetail || {}).coaching || null,
      habits: habitBlocks(),
      fillers: fillersFor(state.profile.roles || [], state.mode.type),
    });
    const bed = input.bed || (state.profile.goalDetail && state.profile.goalDetail.sleepTarget) || state.profile.bed;
    return {
      tasks: applyOverrides(applyGoalDetail(built.tasks, state.profile.goalDetail, bed)),
      locks: built.locks || [],
      heavy: built.heavy,
      breaks: built.breaks || [],
      variant: built.variant,
      overflow: built.overflow === true,
      role: built.role,
    };
  }

  /**
   * Build or rebuild the day. Completed and manual rows are preserved: a new
   * plan never erases evidence that something already happened.
   */
  async function runCheckin(input, options = {}) {
    const date = input.date || state.selectedDate;
    const day = currentDay(date);
    const built = tasksFor({ ...input, date });
    const locks = (built.locks || []).concat(input.locks || []).map((l, i) => ({ ...l, id: l.id || 'lock-' + i }));
    // A skip is a real answer about the day: rebuilding must not quietly undo it.
    // A setup sketch is not history: its rows are dropped before the first real
    // build, not carried along as "manual" work that was already there.
    const sketch = Boolean(day.needsBuild);
    const doneBlocks = day.blocks.filter((b) => b.status === 'done' || b.status === 'partial' || (b.source === 'manual' && !sketch));
    const doneIds = new Set(doneBlocks.map((b) => b.id));
    // A skip is not a decision to never do it again: the app handles it by
    // bringing the block back shorter later in the day, and says so. The
    // skipped row itself stays on the day as the record of what happened.
    const skippedBlocks = day.blocks.filter((b) => b.status === 'skipped');
    const skippedById = new Map(skippedBlocks.map((b) => [b.id, b]));
    const completed = doneBlocks.filter((b) => Number.isInteger(b.start) && Number.isInteger(b.end))
      .map((b) => ({ id: b.id, label: b.label, start: b.start, end: b.end }));

    const effort = normalizeEffort(input.effort || state.profile.effort);
    // First build of the day or a rebuild of one that exists: the difference is
    // whether this morning is history worth showing or a plan that was never
    // made. Only a rebuild keeps the rows that already passed.
    const alreadyPlanned = day.blocks.some((b) => b.source === 'plan' || b.source === 'lock');
    const result = planDay({
      fresh: options.fresh != null ? options.fresh === true : !alreadyPlanned,
      now: options.now != null ? options.now : Math.max(0, minutesOfDay(clock())),
      wake: input.wake || state.profile.wake,
      bed: input.bed || (state.profile.goalDetail && state.profile.goalDetail.sleepTarget) || state.profile.bed,
      windows: input.from && input.until ? [{ start: input.from, end: input.until }] : undefined,
      locks,
      completed,
      // Long empty stretches get the role's own useful work, not a blank row.
      fillers: fillersFor(state.profile.roles || [], state.mode.type),
      // What is already done today is not planned again: a walk that happened
      // at seven does not reappear at noon.
      tasks: filterByEffort(built.tasks, effort)
        .filter((task) => !doneIds.has(task.id))
        .map((task) => {
          const deps = (task.deps || []).filter((dep) => !doneIds.has(dep));
          const skipped = skippedById.get(task.id);
          if (!skipped) return { ...task, deps };
          // Half the length, never under a quarter hour: the second ask is
          // smaller than the first, so it is easier to say yes to.
          const original = Number(task.minutes) || Number(skipped.minutes) || 30;
          const shorter = Math.max(15, Math.round(original / 2));
          return { ...task, deps, minutes: shorter, microMinutes: shorter, minChunk: Math.min(shorter, 15) };
        }),
      mode: input.mode || activeMode(),
      heavy: built.heavy,
      date,
    });

    const lockBlocks = locks.map((lock) => ({
      id: lock.id,
      label: lock.label,
      kind: lock.kind || 'fixed',
      start: parseClock(lock.start),
      end: parseClock(lock.end) > parseClock(lock.start) ? parseClock(lock.end) : parseClock(lock.end) + 1440,
      minutes: (parseClock(lock.end) > parseClock(lock.start) ? parseClock(lock.end) : parseClock(lock.end) + 1440) - parseClock(lock.start),
      locked: true,
      source: 'lock',
      status: 'unknown',
      reason: null,
    }));
    // Meals whose window closed before the plan was built stay on the day,
    // marked as past: nothing new is placed in the past, but what the day
    // already contained is never erased.
    const pastBlocks = (result.pastBlocks || []).map((b) => ({
      id: b.id,
      label: b.label,
      kind: b.kind,
      start: b.start,
      end: b.end,
      minutes: b.minutes,
      locked: false,
      reason: b.reason,
      status: 'unknown',
      source: 'plan',
      tier: b.tier,
      // The engine says whether the row is behind the clock: a class still
      // running keeps its own row and is not labelled past.
      past: b.past !== false,
      running: b.running === true,
    }));
    const blocks = result.placed.map((b) => ({
      id: b.id,
      label: b.label,
      kind: b.kind,
      start: b.start,
      end: b.end,
      minutes: b.minutes,
      locked: b.locked,
      reason: b.reason,
      status: 'unknown',
      source: 'plan',
      tier: b.tier,
      topic: b.topic || null,
      subject: b.subject || null,
      // A meal that had to wait for a long block says so on its own row.
      late: b.late === true,
    }));

    // Preserve manual rows and completed statuses by id.
    const merged = lockBlocks.concat(blocks, pastBlocks).map((b) => {
      const previous = day.blocks.find((old) => old.id === b.id);
      if (!previous) return b;
      if (previous.status === 'done' || previous.status === 'partial') {
        return { ...b, status: previous.status, completedAt: previous.completedAt };
      }
      // A skipped block keeps its own row when nothing replaced it, so the day
      // still says what was skipped. If a shorter version came back, that new
      // row is the plan and the change line records the skip.
      if (previous.status === 'skipped' && !result.placed.some((p) => p.id === previous.id)) {
        return { ...previous, past: true };
      }
      return b;
    });
    // A setup sketch is a shape the person accepted before answering the day's
    // own questions, not a second set of tasks. Keeping it next to the real plan
    // is what put two Breakfasts and two Lunches on the screen.
    const manual = sketch
      ? []
      : day.blocks.filter((b) => b.source === 'manual' && !merged.some((m) => m.id === b.id));
    const manualMerged = manual.map((b) => ({ ...b, source: 'manual' }));

    // The skip handling is written where every other plan decision is written.
    if (skippedBlocks.length) {
      for (const skipped of skippedBlocks) {
        const placedNow = result.placed.find((b) => b.id === skipped.id);
        const original = Number(skipped.minutes) || 30;
        result.changes = (result.changes || []).concat([placedNow
          ? { id: skipped.id, type: 'shrunk', reason: 'SKIP_MOVED', before: original, after: placedNow.minutes }
          : { id: skipped.id, type: 'dropped', reason: 'SKIP_MOVED', before: original, after: 0 }]);
      }
    }
    const next = {
      ...day,
      // The day has now been built for real, so the setup sketch flag is spent.
      needsBuild: false,
      revision: (day.revision || 0) + 1,
      input: {
        ...input,
        effort,
        date,
        punctuality: punctuality(input.wake || state.profile.wake, state.profile.wake),
        role: built.role || null,
      },
      blocks: merged.concat(manualMerged).sort((a, b) => a.start - b.start),
      unplaced: result.unplaced,
      conflicts: result.conflicts,
      changes: result.changes,
      reason: describePlan(result, built, input),
      ruleVersion: result.ruleVersion,
      planRevision: (day.planRevision || 0) + 1,
      built,
      updatedAt: new Date().toISOString(),
    };
    // Two sittings of the same kind that end up next to each other are one
    // sitting: one row of 50 minutes reads better than 40 + 10 with a gap.
    const joined = [];
    for (const block of next.blocks.slice().sort((a, b) => (a.start || 0) - (b.start || 0))) {
      const prev = joined[joined.length - 1];
      // Joining two sittings is only worth it while the result is still one
      // sitting. Past an hour it reads as a wall and people leave it, so the
      // second block keeps its own row and the break marker stays.
      const MAX_JOINED = 60;
      // Only the same kind with the same name joins. A class recall and the
      // evening revision are both "recall", and joining them hid the revision
      // inside another row: the plan showed 40 minutes of one thing.
      const joinable = prev && prev.kind === block.kind && (block.kind === 'study' || block.kind === 'recall')
        && String(prev.label || '') === String(block.label || '')
        && block.status !== 'done' && prev.status !== 'done'
        && (block.start || 0) - (prev.end || 0) <= 20
        && (Math.max(prev.end, block.end) - prev.start) <= MAX_JOINED;
      if (joinable) {
        prev.end = Math.max(prev.end, block.end);
        prev.minutes = prev.end - prev.start;
        prev.endLabel = formatClock(prev.end);
        continue;
      }
      joined.push({ ...block });
    }
    // The screen should not repeat one word five times: the kind stays, the
    // name on the row moves through the words a person uses for that work.
    next.blocks = varyLabels(joined);

    // A long sitting gets a short break marker after it when the day leaves
    // room. It is a marker, not a timer: nothing is forced, nothing is scored.
    const withBreaks = [];
    const ordered = next.blocks.slice().sort((a, b) => (a.start || 0) - (b.start || 0));
    for (let i = 0; i < ordered.length; i += 1) {
      const block = ordered[i];
      withBreaks.push(block);
      const length = (block.end || 0) - (block.start || 0);
      const nextStart = ordered[i + 1] ? ordered[i + 1].start : null;
      if (length < 50 || block.kind === 'meal' || block.kind === 'break' || block.kind === 'wind-down') continue;
      if (nextStart == null || nextStart - block.end < 10) continue;
      withBreaks.push({
        id: 'break-' + block.id,
        label: T('plan.break'),
        kind: 'break',
        start: block.end,
        end: block.end + 10,
        minutes: 10,
        locked: false,
        status: 'unknown',
        source: 'plan',
        optional: true,
        after: block.id,
      });
    }
    next.blocks = withBreaks;

    // A finished row stays on the day as history: it happened, it counts, it is
    // simply not scheduled a second time.
    const history = doneBlocks.filter((b) => !next.blocks.some((row) => row.id === b.id));
    if (history.length) next.blocks = next.blocks.concat(history).sort((a, b) => (a.start || 0) - (b.start || 0));

    // One identity, one row. Two blocks with the same id are the same task; two
    // meals with the same name are the same meal, whichever build made them. A
    // meal that already happened outranks a fresh copy of itself, so a ticked
    // lunch is not joined by a second lunch from the rebuild.
    const mealRank = (b) => {
      if (b.status === 'done' || b.status === 'partial') return 0;
      if (b.source === 'manual') return 3;
      return b.past ? 2 : 1;
    };
    const byIdentity = new Map();
    const order = [];
    for (const block of next.blocks) {
      const mealKey = block.kind === 'meal' ? 'meal:' + String(block.label || '').trim().toLowerCase() : null;
      const keys = mealKey ? [block.id, mealKey] : [block.id];
      let replaced = false;
      for (const key of keys) {
        const existing = byIdentity.get(key);
        if (!existing) continue;
        if (mealKey && mealRank(block) < mealRank(existing)) {
          // This one is the better copy: swap it in where the other one sat.
          const at = order.indexOf(existing);
          if (at >= 0) order[at] = block;
          for (const k of (existing.kind === 'meal' ? [existing.id, 'meal:' + String(existing.label || '').trim().toLowerCase()] : [existing.id])) {
            if (byIdentity.get(k) === existing) byIdentity.delete(k);
          }
          for (const k of keys) byIdentity.set(k, block);
        }
        replaced = true;
        break;
      }
      if (replaced) continue;
      for (const key of keys) byIdentity.set(key, block);
      order.push(block);
    }
    next.blocks = order.sort((a, b) => (a.start || 0) - (b.start || 0));

    if (options.reanchor) {
      const studyAfter = next.blocks
        .filter((b) => b.kind === 'study' && b.status !== 'done' && b.status !== 'partial')
        .reduce((sum, b) => sum + Math.max(0, (b.end || 0) - (b.start || 0)), 0);
      const doneLabels = doneBlocks.filter((b) => b.status === 'done').map((b) => b.label);
      next.reanchor = { ...options.reanchor, studyAfter, doneLabels };
    }
    await store.putDay(next);
    state.days[date] = next;
    state.lastPlan = result;

    // The check-in already knows when the person woke and went to bed, so the
    // night is recorded here; Progress reads kind 'sleep' events.
    if (input.wake && input.bed) {
      const minutes = ((parseClock(input.wake) - parseClock(input.bed) + 1440) % 1440) || 1440;
      if (minutes > 0 && minutes <= 16 * 60) {
        const existing = state.events.find((e) => e.kind === 'sleep' && e.date === date);
        const event = {
          id: existing ? existing.id : 'sleep-' + date,
          kind: 'sleep',
          date,
          status: 'done',
          value: minutes,
          unit: 'min',
          source: 'checkin',
          occurredAt: isoAt(date, parseClock(input.wake)),
          recordedAt: clock().toISOString(),
        };
        state.events = state.events.filter((e) => !(e.kind === 'sleep' && e.date === date)).concat([event]);
        await store.putEvents([event]);
      }
    }
    // The mode the person picked in the check-in is the day's mode everywhere,
    // not only inside the plan: the questions, the targets and the copy all
    // read the same answer.
    if (date === state.today && typeof input.mode === 'string') {
      state.mode = { type: input.mode, until: null, setAt: clock().toISOString() };
    }
    // A silent rebuild is used when the screen that follows already shows the
    // result, so no toast lands on top of it.
    if (!options.silent) {
      // Say what actually happened, in the day's own words: a count of dropped
      // tasks tells nobody which part of their day moved or went.
      const lateMeals = result.placed.filter((b) => b.late).map((b) => b.label);
      const droppedLabels = result.unplaced.map((u) => u.label).filter((label) => !lateMeals.includes(label));
      const parts = [];
      if (lateMeals.length) parts.push(T('toast.mealsLate', { names: lateMeals.join(', ') }));
      if (droppedLabels.length) {
        const shown = droppedLabels.slice(0, 3).join(', ');
        parts.push(T('toast.dropped', {
          names: droppedLabels.length > 3 ? T('toast.droppedMore', { names: shown, n: droppedLabels.length - 3 }) : shown,
        }));
      }
      if (parts.length) toast(parts.join(' · '), { kind: 'warn' });
      else if (built.overflow) toast(capacityReport(Number(input.classes), (parseClock(input.until || state.profile.bed) - parseClock(input.from || state.profile.wake) + 1440) % 1440).message || T('toast.notFit', { n: 0 }), { kind: 'warn' });
      else toast(T('checkin.saved'));
    }
    emit();
    return next;
  }

  function describePlan(result, built, input) {
    const parts = [];
    if (built.variant) parts.push(built.variant.label);
    if (input.mode && input.mode !== 'normal') parts.push('mode: ' + input.mode);
    parts.push(result.placed.length + ' placed');
    if (result.unplaced.length) parts.push(result.unplaced.length + ' not scheduled');
    return parts.join(' \u00b7 ');
  }

  async function updateDay(date, mutate, options = {}) {
    const day = currentDay(date);
    const before = JSON.parse(JSON.stringify(day));
    const draft = JSON.parse(JSON.stringify(day));
    mutate(draft);
    draft.revision = (day.revision || 0) + 1;
    draft.updatedAt = new Date().toISOString();
    try {
      await store.putDay(draft, options.expectedRevision);
    } catch (error) {
      state.error = error;
      toast(error.code === 'CONFLICT' ? T('error.conflict') : (error.message || T('error.generic')), { kind: 'error' });
      emit();
      throw error;
    }
    state.days[date] = draft;
    if (options.undo !== false) {
      state.undo = { label: options.undoLabel || '', date, before };
    }
    emit();
    return draft;
  }

  /** Mark one block done / partial / skipped. Records occurredAt and recordedAt. */
  async function markBlock(blockId, status, date = state.selectedDate, options = {}) {
    if (!['done', 'partial', 'skipped', 'unknown'].includes(status)) throw new Error('Bad status');
    const now = clock();
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      if (!block) throw new Error('Unknown block ' + blockId);
      block.status = status;
      block.completedAt = status === 'unknown' ? null : now.toISOString();
      block.occurredAt = Number.isInteger(block.start) ? isoAt(date, block.start) : null;
      // The tick itself is evidence: when it landed. A duration is only claimed
      // once the person says when it really started and ended.
      if (status === 'done') block.tickedAt = now.toISOString();
    }, { undoLabel: status });
    const day = currentDay(date);
    const block = day.blocks.find((b) => b.id === blockId);
    const event = {
      id: 'ev:' + date + ':' + blockId,
      date,
      taskKey: blockId,
      label: block ? block.label : blockId,
      kind: block ? block.kind : null,
      minutes: block ? block.minutes : null,
      pillar: block ? pillarForKind(block.kind) : null,
      status,
      occurredAt: block ? block.occurredAt : null,
      recordedAt: now.toISOString(),
      source: 'manual',
    };
    state.events = state.events.filter((e) => e.id !== event.id).concat([event]);
    await store.putEvents([event]);
    emit();
    // A tick is one tap away from being wrong. The undo stays on screen for a
    // few seconds, and it takes back the mark, not the block.
    if (options.silent !== true) {
      const label = labelFor(event.label || '', state.locale);
      const line = status === 'done'
        ? T('plan.markedDone', { label })
        : status === 'skipped' ? T('plan.markedSkipped', { label }) : T('plan.markedPartial', { label });
      toast(line, { actionLabel: T('home.undo'), action: () => undo() });
    }
    return event;
  }

  /**
   * The real window a block happened in. This is the only writer of
   * actualMinutes, so a duration is either given by the person or absent.
   */
  async function setBlockTiming(blockId, window = {}, date = state.selectedDate) {
    const day = state.days[date];
    const block = day && day.blocks.find((b) => b.id === blockId);
    if (!block) return null;
    const start = Number.isInteger(window.start) ? window.start : null;
    const end = Number.isInteger(window.end) ? window.end : null;
    const minutes = start != null && end != null ? durationFor(start, end) : null;
    await updateDay(date, (draft) => {
      const target = draft.blocks.find((b) => b.id === blockId);
      if (!target) return;
      if (start != null) target.actualStart = start;
      if (end != null) target.actualEnd = end;
      target.actualMinutes = minutes;
      target.actualSource = window.source || 'asked';
    }, { undo: false });
    emit();
    return minutes;
  }

  /**
   * The day does NOT plan itself.
   *
   * It used to: on every open, a day was built silently from the setup answers.
   * That is how the app stopped asking - there was always a plan, so the plan
   * question never fired, and the one thing that changes daily (how many classes
   * today, what the day actually looks like) was never asked. The build now
   * happens in the builder, once the person answers for today.
   *
   * The function stays as the honest answer to "is there a plan": it reports why
   * a day is empty instead of filling it behind the person's back.
   */
  // ---- the class routine -----------------------------------------------------
  /**
   * The timetable the person told us once. Until it expires, the day's plan is
   * built from it without asking again: the daily question was the app's job,
   * not the person's.
   */
  function classRoutine() {
    return normalizeRoutine(state.profile && state.profile.classRoutine);
  }

  function routineForDate(dateKey) {
    return routineFor(classRoutine(), dateKey);
  }

  async function saveClassRoutine(routine) {
    const normal = normalizeRoutine(routine);
    await saveProfile({ classRoutine: normal });
    return normal;
  }

  async function clearClassRoutine() {
    await saveProfile({ classRoutine: null });
  }

  async function ensureTodayPlan() {
    const date = state.today;
    if (!state.profile || !state.profile.onboardingDone) return { built: false, reason: 'no-onboarding' };
    const day = state.days[date];
    if (day && Array.isArray(day.blocks) && day.blocks.some((b) => b.kind !== 'break')) return { built: false, reason: 'already' };
    // A routine is an answer, not a guess: when the person has told the app how
    // their classes run, the day is built from it and nobody is asked again.
    const routine = routineForDate(date);
    if (!routine) return { built: false, reason: 'needs-answers' };
    const mode = activeMode();
    // An off day has no classes and no plan to make from a timetable.
    if (mode === 'off' || mode === 'recovery' || mode === 'illness') return { built: false, reason: 'off-day' };
    const wake = state.profile.wake || '07:00';
    const bed = state.profile.bed || '22:00';
    const now = minutesOfDay(clock());
    const from = Math.max(parseClock(wake), Math.min(now, Math.max(parseClock(wake), parseClock(bed) - 30)));
    try {
      await runCheckin({
        date,
        wake,
        bed,
        from: formatClock(from),
        until: bed,
        classes: routine.count,
        classStart: routine.count ? routine.start : undefined,
        classMinutes: routine.count ? routine.minutes : undefined,
        mode,
        effort: state.profile.effort,
      // Silent: the screen already shows the plan, so no toast lands on it.
      }, { now, silent: true });
    } catch (error) {
      return { built: false, reason: 'build-failed' };
    }
    return { built: true, reason: 'routine' };
  }

  async function addBlock(label, minutes, date = state.selectedDate, type = null) {
    if (!label || !label.trim()) throw new Error(T('plan.needName'));
    const value = Number(minutes);
    if (!Number.isFinite(value) || value < 5 || value > 480) throw new Error(T('plan.needMinutes'));
    const day = currentDay(date);
    // The day decides where it goes and how long it runs: a task dropped at the
    // end of the last block used to land past bedtime or on top of nothing in
    // particular. It now takes the first window that fits, shrinks to a window
    // that is too short, and grows into a window that would leave a sliver.
    const wake = parseClock(state.profile.wake || '07:00');
    const bed = parseClock(state.profile.bed || '22:00');
    const nowMinutes = date === state.today ? Math.max(0, minutesOfDay(clock())) : wake;
    const busy = day.blocks
      .filter((b) => Number.isInteger(b.start) && Number.isInteger(b.end) && b.kind !== 'break')
      .map((b) => ({ start: b.start, end: b.end }));
    const fit = fitManual({ busy, minutes: value, from: Math.max(wake, nowMinutes), until: bed });
    if (!fit) throw new Error(T('plan.noRoom', { minutes: value }));
    await updateDay(date, (draft) => {
      const taskType = type || inferType(label);
      draft.blocks.push({
        id: 'manual-' + Date.now().toString(36),
        label: label.trim(),
        type: taskType,
        kind: kindForType(taskType),
        start: fit.start,
        end: fit.end,
        minutes: fit.minutes,
        status: 'unknown',
        source: 'manual',
        locked: false,
        autoFit: fit.changed ? { asked: fit.asked, changed: fit.changed } : null,
      });
      draft.blocks.sort((a, b) => a.start - b.start);
    }, { undoLabel: 'add' });
    if (fit.changed === 'shrunk') toast(T('plan.fitShrunk', { asked: value, given: fit.minutes, time: formatClock(fit.start) }));
    else if (fit.changed === 'grown') toast(T('plan.fitGrown', { asked: value, given: fit.minutes, time: formatClock(fit.start) }));
    else toast(T('plan.fitKept', { minutes: fit.minutes, time: formatClock(fit.start) }));
  }

  async function moveBlock(blockId, newStart, date = state.selectedDate) {
    const start = Number(newStart);
    if (!Number.isFinite(start) || start < 0 || start > 1439) throw new Error(T('error.invalidTime'));
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      if (!block) throw new Error('Unknown block');
      if (block.locked) throw new Error('A fixed commitment cannot be moved silently. Unlock it first.');
      const length = block.end - block.start;
      block.start = start;
      block.end = start + length;
      block.reason = 'USER_EDIT';
      draft.blocks.sort((a, b) => a.start - b.start);
    }, { undoLabel: 'move' });
    const block = currentDay(date).blocks.find((b) => b.id === blockId);
    toast(T('plan.moved', { label: block.label, time: formatClock(block.start) }), { actionLabel: T('home.undo'), action: () => undo() });
  }

  async function splitBlock(blockId, atMinutes, date = state.selectedDate) {
    await updateDay(date, (draft) => {
      const index = draft.blocks.findIndex((b) => b.id === blockId);
      if (index < 0) throw new Error('Unknown block');
      const block = draft.blocks[index];
      const cut = Number(atMinutes);
      if (!(cut > block.start && cut < block.end)) throw new Error('Split point must be inside the block');
      const second = { ...block, id: block.id + '-b' + Date.now().toString(36), start: cut, minutes: block.end - cut };
      block.end = cut;
      block.minutes = cut - block.start;
      draft.blocks.splice(index + 1, 0, second);
      draft.blocks.sort((a, b) => a.start - b.start);
    }, { undoLabel: 'split' });
    toast(T('common.saved'));
  }

  async function removeBlock(blockId, date = state.selectedDate) {
    let label = '';
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      label = block ? block.label : '';
      draft.blocks = draft.blocks.filter((b) => b.id !== blockId);
    }, { undoLabel: 'remove' });
    toast(T('plan.removed', { label }), { actionLabel: T('home.undo'), action: () => undo() });
  }

  /** Running timer. The start time is persisted, so a reload keeps counting. */
  async function startTimer(blockId, date = state.selectedDate) {
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      if (!block) throw new Error('Unknown block');
      block.timer = { startedAt: clock().toISOString() };
      block.occurredAt = block.occurredAt || clock().toISOString();
    }, { undoLabel: 'timer' });
    // A running block is shown in the notification shade, and a foreground
    // service is what keeps the phone from clearing the app mid-block.
    const block = currentDay(date).blocks.find((b) => b.id === blockId);
    const bridge = typeof window !== 'undefined' ? window.PlanoraSteps : null;
    if (block && bridge && typeof bridge.startBlock === 'function') {
      try {
        const endsAt = Number.isInteger(block.end) ? new Date(date + 'T00:00:00').getTime() + block.end * 60000 : 0;
        bridge.startBlock(block.label || 'Block', endsAt);
      } catch (error) { /* the timer still runs without the notification */ }
    }
    emit();
  }

  async function stopTimer(blockId, date = state.selectedDate) {
    const day = currentDay(date);
    const block = day.blocks.find((b) => b.id === blockId);
    if (!block || !block.timer) return null;
    const bridge = typeof window !== 'undefined' ? window.PlanoraSteps : null;
    if (bridge && typeof bridge.stopBlock === 'function') {
      try { bridge.stopBlock(); } catch (error) { /* nothing to clear */ }
    }
    const elapsed = Math.max(1, Math.round((clock().getTime() - new Date(block.timer.startedAt).getTime()) / 60000));
    await updateDay(date, (draft) => {
      const target = draft.blocks.find((b) => b.id === blockId);
      target.actualMinutes = (target.actualMinutes || 0) + elapsed;
      target.timer = null;
      target.status = target.status === 'done' ? 'done' : (elapsed >= Math.round(target.minutes * 0.8) ? 'done' : 'partial');
      target.completedAt = clock().toISOString();
    }, { undoLabel: 'timer' });
    const event = {
      id: 'ev:' + date + ':' + blockId,
      date,
      taskKey: blockId,
      label: block.label,
      kind: block.kind,
      minutes: elapsed,
      pillar: pillarForKind(block.kind),
      status: 'partial',
      occurredAt: block.timer.startedAt,
      recordedAt: clock().toISOString(),
      source: 'timer',
    };
    state.events = state.events.filter((e) => e.id !== event.id).concat([event]);
    await store.putEvents([event]);
    toast(T('common.saved'));
    return elapsed;
  }

  /** Interval capture: one tap adds a timestamped rep. */
  async function addRep(blockId, date = state.selectedDate) {
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      if (!block) throw new Error('Unknown block');
      block.reps = (block.reps || []).concat([clock().toISOString()]);
    }, { undoLabel: 'rep' });
    const block = currentDay(date).blocks.find((b) => b.id === blockId);
    toast(block.reps.length + ' reps');
  }

  /** Checklist capture: sub-items inside one block. */
  async function addChecklistItem(blockId, label, date = state.selectedDate) {
    if (!label || !label.trim()) throw new Error('Give the item a name');
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      if (!block) throw new Error('Unknown block');
      const nextId = 'c' + Date.now().toString(36) + '-' + ((block.checklist || []).length + 1);
      block.checklist = (block.checklist || []).concat([{ id: nextId, label: label.trim(), done: false }]);
    }, { undoLabel: 'checklist' });
  }

  async function toggleChecklistItem(blockId, itemId, date = state.selectedDate) {
    await updateDay(date, (draft) => {
      const block = draft.blocks.find((b) => b.id === blockId);
      const item = block && (block.checklist || []).find((c) => c.id === itemId);
      if (!item) throw new Error('Unknown item');
      item.done = !item.done;
      if (block.checklist.every((c) => c.done)) block.status = 'done';
    }, { undoLabel: 'checklist' });
  }

  async function deleteJournal(date = state.selectedDate) {
    await store.putJournal({ date, fields: null, deletedAt: clock().toISOString() });
    delete state.journal[date];
    emit();
    toast(T('common.saved'));
  }

  async function setAccent(accent) {
    if (!['mint', 'violet', 'amber'].includes(accent)) throw new Error('Unknown accent');
    await savePrefs({ accent });
  }

  /** The shipped themes. One of these is always active; 'violet' is the default. */
  const SKINS = ['gold', 'violet', 'monolith'];

  async function setSkin(skin) {
    if (!SKINS.includes(skin)) throw new Error('Unknown theme');
    await savePrefs({ skin });
  }

  async function setQuietHours(from, to) {
    await savePrefs({ reminders: { ...state.prefs.reminders, quietFrom: from, quietTo: to } });
  }

  /** A draft survives process death; it is only applied when the user says so. */
  async function saveDraft(date, draft) {
    const drafts = { ...(state.prefs.drafts || {}), [date]: { ...draft, savedAt: clock().toISOString() } };
    state.prefs = { ...state.prefs, drafts };
    await store.putPreferences(state.prefs);
  }

  function loadDraft(date) {
    const drafts = state.prefs.drafts || {};
    return drafts[date] || null;
  }

  async function clearDraft(date) {
    const drafts = { ...(state.prefs.drafts || {}) };
    delete drafts[date];
    state.prefs = { ...state.prefs, drafts };
    await store.putPreferences(state.prefs);
    emit();
  }

  async function undo() {
    if (!state.undo) return false;
    const { date, before } = state.undo;
    state.undo = null;
    await updateDay(date, (draft) => {
      Object.keys(draft).forEach((k) => delete draft[k]);
      Object.assign(draft, JSON.parse(JSON.stringify(before)));
    }, { undo: false });
    toast(T('common.saved'));
    return true;
  }

  // ---- habits ---------------------------------------------------------------
  /**
   * A fresh install starts with three suggested habits, not the whole library:
   * the library is a picker, and an unasked-for list of twelve is noise.
   */
  async function ensureHabits() {
    if (!state.habits.length) {
      // The library follows the profile: same habit, different amount for a
      // student, a job, a business, a home.
      const all = libraryFor(state.profile).map((entry) => fromLibrary(entry));
      const detail = state.profile.goalDetail || {};
      // What they picked on the habits screen wins over anything suggested.
      const picked = Array.isArray(detail.habits) ? detail.habits.filter(Boolean) : [];
      const wanted = picked.length ? picked : intentHabits(state.profile.intent);
      const chosen = all.filter((habit) => wanted.includes(habit.label));
      const missing = wanted.filter((label) => !chosen.some((habit) => habit.label === label));
      state.habits = chosen.concat(missing.map((label, i) => ({
        id: 'habit-pick-' + i,
        label,
        unit: 'times',
        target: 1,
        start: 1,
        step: 1,
        direction: 'increase',
        createdAt: new Date().toISOString(),
      })));
      await store.putHabits(state.habits);
    }
    return state.habits;
  }

  function habitHistory(habitId) {
    return state.events.filter((e) => e.habitId === habitId).map((e) => ({
      date: e.date, status: e.status, value: e.value, accuracy: e.accuracy,
    }));
  }

  function habitDecisions() {
    // Recovery is a chosen easy day, not being unwell: habits must not all pause for it.
    const illness = state.mode.type === 'illness';
    const nights = state.events
      .filter((e) => e.kind === 'sleep' && Number.isFinite(e.value))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .slice(-3);
    const sleepAdequate = nights.length < 3 ? null : nights.every((n) => n.value >= state.profile.sleepNeed - 30);
    const history = {};
    for (const h of state.habits) history[h.id] = habitHistory(h.id);
    return evaluateAll(state.habits, history, {
      today: state.today,
      illness,
      sleepAdequate: sleepAdequate === false ? false : undefined,
    });
  }

  async function logHabit(habitId, status, value) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) throw new Error('Unknown habit');
    const date = state.selectedDate;
    const before = state.events.filter((e) => e.habitId === habitId);
    const next = logOpportunity(before, habitId, date, status, {
      value: value == null ? null : Number(value),
      unit: habit.unit,
      occurredAt: isoAt(date, minutesOfDay(clock())),
      recordedAt: clock().toISOString(),
    });
    state.events = state.events.filter((e) => !(e.habitId === habitId && e.date === date)).concat(next);
    await store.putEvents(next);
    toast(T('habits.logged', { label: habit.label }));
    emit();
  }

  /** Log for an explicit date (used by the preview seeder and by catch-up). */
  async function logHabitOn(habitId, date, status, value) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) throw new Error('Unknown habit');
    const next = logOpportunity(state.events.filter((e) => e.habitId === habitId), habitId, date, status, {
      value: value == null ? null : Number(value),
      unit: habit.unit,
      recordedAt: new Date().toISOString(),
    });
    state.events = state.events.filter((e) => !(e.habitId === habitId && e.date === date)).concat(next);
    await store.putEvents(next);
    emit();
  }

  async function addSampleOn(date, minutes, energy) {
    const sample = { id: 'sample-' + date + '-' + minutes, date, minutes, energy: Number(energy), at: new Date().toISOString() };
    state.samples = state.samples.filter((s) => s.id !== sample.id).concat([sample]);
    await store.putSamples([sample]);
    emit();
    return sample;
  }

  async function acceptHabitDecision(habitId) {
    const decisions = habitDecisions();
    const decision = decisions.find((d) => d.habitId === habitId);
    if (!decision) return;
    state.habits = state.habits.map((h) => (h.id === habitId ? applyDecision(h, decision) : h));
    await store.putHabits(state.habits);
    toast(T('habits.logged', { label: decision.label }));
    emit();
  }

  /**
   * The intensity decision for one habit, from its own log and the profile's
   * numbers. The card and the detail screen both read this, so they can never
   * disagree about where the target stands.
   */
  function habitIntensity(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return null;
    const log = state.events.filter((e) => e.habitId === habitId).map((e) => ({
      date: e.date,
      amount: Number.isFinite(e.value) ? e.value : null,
      ticked: e.status === 'done',
      offDay: e.off === true || e.status === 'off',
    }));
    return evaluateIntensity({
      habit,
      log,
      profile: { ...state.profile, examWindows: examsFromProfile(state.profile).map((exam) => ({ from: exam.date, to: exam.date })) },
      today: state.today,
      habitMinutesUsed: habitMinutesToday(),
    });
  }

  /** Minutes the day's habits already claim, for the plan-fits gate. */
  function habitMinutesToday() {
    let total = 0;
    for (const habit of state.habits) {
      if (habit.pausedAt || habit.archivedAt) continue;
      const minutes = Number(habit.minutesPerUnit);
      if (!Number.isFinite(minutes)) continue;
      total += Math.round(currentTarget(habit) * minutes);
    }
    return total;
  }

  /** Write a rise, drop or restart onto the habit. */
  async function applyHabitIntensity(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    const decision = habitIntensity(habitId);
    if (!habit || !decision) return null;
    const next = applyIntensityChange(habit, decision, state.today);
    if (!next) return null;
    state.habits = state.habits.map((h) => (h.id === habitId ? next : h));
    await store.putHabits(state.habits);
    const message = intensityMessage({ ...decision, unit: habit.unit });
    if (message) toast(T(message.key, message.vars));
    emit();
    return next;
  }

  /** A level the person picked themselves. It wins, and holds rises for a fortnight. */
  async function setHabitStep(habitId, step) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return null;
    const next = applyManualStep(habit, step, state.today);
    if (!next) return habit;
    state.habits = state.habits.map((h) => (h.id === habitId ? next : h));
    await store.putHabits(state.habits);
    emit();
    return next;
  }

  /** Undo the last automatic change while its seven days are open. */
  async function undoHabitIntensity(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit || !undoableChange(habit, state.today)) return null;
    const next = undoIntensityChange(habit, state.today);
    state.habits = state.habits.map((h) => (h.id === habitId ? next : h));
    await store.putHabits(state.habits);
    toast(T('intensity.undone'));
    emit();
    return next;
  }

  async function addHabit(draft) {
    const record = fromLibrary(draft, state.habits.length);
    record.id = 'habit-custom-' + Date.now().toString(36);
    state.habits = state.habits.concat([record]);
    await store.putHabits(state.habits);
    emit();
    return record;
  }

  async function pauseHabit(habitId, paused) {
    state.habits = state.habits.map((h) => (h.id === habitId ? { ...h, pausedAt: paused ? new Date().toISOString() : null } : h));
    await store.putHabits(state.habits);
    emit();
  }

  /**
   * Change a habit that already exists. The name, the unit, the target and the
   * minimum are the person's own words about their own act, so they stay
   * editable; the step ladder and its history are left alone.
   */
  async function updateHabit(habitId, patch = {}) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return null;
    const next = { ...habit };
    if (patch.label != null) {
      const label = String(patch.label).trim();
      if (!label) throw new Error(T('habits.needName'));
      next.label = label;
      next.name = label;
    }
    if (patch.unit != null) next.unit = String(patch.unit).trim();
    if (patch.target != null) {
      const target = Number(patch.target);
      if (!Number.isFinite(target) || target <= 0) throw new Error(T('habits.needTarget'));
      next.target = target;
      next.baseTarget = target;
    }
    if (patch.minViable != null) {
      const min = Number(patch.minViable);
      next.minViable = Number.isFinite(min) && min > 0 ? min : null;
    }
    state.habits = state.habits.map((h) => (h.id === habitId ? next : h));
    await store.putHabits(state.habits);
    emit();
    return next;
  }

  /** Take a habit off the list for good, with everything logged against it. */
  async function deleteHabit(habitId) {
    const habit = state.habits.find((h) => h.id === habitId);
    if (!habit) return null;
    state.habits = state.habits.filter((h) => h.id !== habitId);
    state.events = state.events.filter((event) => event.habitId !== habitId);
    await store.putHabits(state.habits);
    await store.putEvents(state.events);
    toast(T('habits.deleted'));
    emit();
    return habit;
  }

  /** Bring an archived habit back onto the list. */
  async function restoreHabit(habitId) {
    state.habits = state.habits.map((h) => (h.id === habitId ? { ...h, archivedAt: null, pausedAt: null } : h));
    await store.putHabits(state.habits);
    emit();
  }

  async function archiveHabit(habitId) {
    state.habits = state.habits.map((h) => (h.id === habitId ? { ...h, archivedAt: new Date().toISOString() } : h));
    await store.putHabits(state.habits);
    emit();
  }

  // ---- goals ----------------------------------------------------------------
  async function addGoal(title, weight, options = {}) {
    if (!title || !title.trim()) throw new Error('Give the goal a title');
    if (!options.unlimited && state.goals.filter((g) => g.state !== 'parked').length >= 3) throw new Error('Three active goals is the limit. Park one first.');
    const goal = { id: 'goal-' + Date.now().toString(36), title: title.trim(), weight: Number(weight) || 0, state: 'active', createdAt: new Date().toISOString() };
    state.goals = state.goals.concat([goal]);
    await store.putGoals(state.goals);
    emit();
    return goal;
  }

  async function setGoalWeight(goalId, weight) {
    const value = Number(weight);
    if (!Number.isFinite(value) || value < 0 || value > 100) throw new Error('Weight is 0 to 100');
    state.goals = state.goals.map((g) => (g.id === goalId ? { ...g, weight: value } : g));
    await store.putGoals(state.goals);
    emit();
  }

  async function parkGoal(goalId) {
    state.goals = state.goals.map((g) => (g.id === goalId ? { ...g, state: g.state === 'parked' ? 'active' : 'parked' } : g));
    await store.putGoals(state.goals);
    emit();
  }

  function goalAllocation(flexibleMinutes) {
    return allocate(state.goals, flexibleMinutes);
  }

  // ---- journal --------------------------------------------------------------
  async function saveJournal(fields, date = state.selectedDate) {
    const entry = { date, fields, updatedAt: clock().toISOString() };
    await store.putJournal(entry);
    state.journal[date] = entry;
    toast(T('journal.saved'));
    emit();
    return entry;
  }

  function journalFor(date = state.selectedDate) {
    return state.journal[date] || null;
  }

  /** Entries newest first, for the journal screen and for Home. */
  function journalEntries() {
    return Object.values(state.journal || {})
      .filter((entry) => entry && entry.date)
      .sort((a, b) => (a.date < b.date ? 1 : -1));
  }

  // ---- energy samples & insights -------------------------------------------
  /** One glass at a time: the day's total is the sum of its entries. */
  async function logWater(delta, date = state.selectedDate) {
    const before = (state.events || []).filter((e) => e.kind === 'water' && e.date === date)
      .reduce((sum, e) => sum + (Number(e.value) || 0), 0);
    const next = Math.max(0, before + Number(delta || 0));
    const event = {
      id: 'water:' + date, date, kind: 'water', label: 'Paani', pillar: 'body',
      status: next > 0 ? 'done' : 'unknown', value: next,
      recordedAt: clock().toISOString(),
    };
    state.events = state.events.filter((e) => e.id !== event.id).concat([event]);
    await store.putEvents([event]);
    emit();
    return next;
  }

  /** What was eaten, when. One line is enough; the time comes from the clock. */
  async function logFood(text, date = state.selectedDate) {
    const label = String(text || '').trim();
    if (!label) return null;
    const now = clock();
    const event = {
      id: 'food:' + date + ':' + now.getTime().toString(36),
      date, kind: 'food', label, pillar: 'body', status: 'done',
      occurredAt: minutesOfDay(now), recordedAt: now.toISOString(),
    };
    state.events = state.events.filter((e) => e.id !== event.id).concat([event]);
    await store.putEvents([event]);
    emit();
    return event;
  }

  async function addSample(energy) {
    const value = Number(energy);
    if (!(value >= 1 && value <= 10)) throw new Error('Energy is 1 to 10');
    const now = clock();
    const sample = {
      id: 'sample-' + state.today + '-' + now.getTime().toString(36),
      date: state.today,
      minutes: minutesOfDay(now),
      energy: value,
      at: now.toISOString(),
    };
    state.samples = state.samples.concat([sample]);
    await store.putSamples([sample]);
    toast(T('home.energySaved', { time: formatClock(sample.minutes) }));
    emit();
    return sample;
  }

  function insights() {
    const peak = energyPeak(state.samples);
    const skips = repeatedSkips(state.events, { threshold: 3, windowDays: 14 })
      .filter((s) => !isQuiet(s.id, state.decisions, state.today));
    return { peak, skips };
  }

  async function decideSuggestion(suggestion, decision) {
    const record = decideInsight(suggestion, decision, { at: clock().toISOString() });
    state.decisions = state.decisions.concat([record]);
    await store.putSuggestions([record]);
    toast(decision === 'ignored' ? T('insights.ignored') : T('common.saved'));
    emit();
    return record;
  }

  // ---- progress -------------------------------------------------------------
  function summaryFor(date) {
    return daySummary(currentDay(date));
  }

  function period(periodKey) {
    const windows = reportWindows(state.today);
    const win = windows[periodKey] || windows.week;
    const days = Object.values(state.days).filter((d) => d.date >= win.from && d.date <= win.to);
    const summary = periodSummary(days, win.from, win.to);
    const sleepEvents = state.events.filter((e) => e.kind === 'sleep' && e.date >= win.from && e.date <= win.to);
    return {
      ...summary,
      label: win.label,
      pillars: PILLARS.map((p) => {
        const successes = state.events.filter((e) => e.date >= win.from && e.date <= win.to && e.pillar === p.key && e.status === 'done').length;
        return { ...p, ...pillarLevel(successes, { recoveryAdequate: state.mode.type !== 'recovery' }) };
      }),
      sleep: sleepReport(sleepEvents.map((e) => ({ date: e.date, minutes: e.value })), state.profile.sleepNeed),
      grace: graceDays(state.events, state.today),
    };
  }

  function gaps() {
    const today = state.today;
    const start = state.profile.startDate || today;
    const out = [];
    for (let i = 1; i <= 7; i += 1) {
      const date = addDays(today, -i);
      if (date < start) break;
      if (!state.days[date] || state.days[date].blocks.length === 0) out.push(date);
    }
    return out.reverse();
  }

  async function fillGaps(dates, status) {
    for (const date of dates) {
      const day = state.days[date];
      if (!day) continue;
      await updateDay(date, (draft) => {
        for (const block of draft.blocks) if (!block.status || block.status === 'unknown') block.status = status;
      }, { undo: false });
    }
    toast(T('return.filled', { count: dates.length }));
  }

  // ---- backup ---------------------------------------------------------------
  async function exportBackup() {
    const doc = await store.exportAll();
    doc.collections.journal = Object.values(state.journal);
    doc.collections.profile = [state.profile];
    doc.collections.preferences = [state.prefs];
    doc.zone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    return doc;
  }

  async function importBackup(text, mode = 'replace') {
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      throw new Error('That file is not valid JSON.');
    }
    if (byteSize(text) > 5 * 1024 * 1024) throw new Error('Backup is larger than 5 MB.');
    const check = validateBackup(parsed);
    if (!check.ok) throw new Error(check.errors.join(' '));
    const snapshot = await store.exportAll();
    const incoming = check.data;
    const doc = mode === 'merge' ? mergeBackups(snapshot, incoming) : incoming;
    await store.replaceAll(doc);
    state.days = {};
    for (const day of doc.collections.days || []) state.days[day.date] = day;
    state.events = doc.collections.events || [];
    state.habits = doc.collections.habits || [];
    state.goals = doc.collections.goals || [];
    state.samples = doc.collections.samples || [];
    state.journal = {};
    for (const entry of doc.collections.journal || []) state.journal[entry.date] = entry;
    if (Array.isArray(doc.collections.profile) && doc.collections.profile[0]) state.profile = { ...DEFAULT_PROFILE, ...doc.collections.profile[0] };
    if (Array.isArray(doc.collections.preferences) && doc.collections.preferences[0]) {
      state.prefs = { ...state.prefs, ...doc.collections.preferences[0] };
      state.theme = state.prefs.theme || state.theme;
      state.locale = state.prefs.locale || state.locale;
    }
    state.lastSnapshot = snapshot;
    emit();
    return { days: (doc.collections.days || []).length, events: (doc.collections.events || []).length, warnings: check.warnings };
  }

  async function restoreSnapshot() {
    if (!state.lastSnapshot) throw new Error('No snapshot from this session.');
    await store.replaceAll(state.lastSnapshot);
    state.days = {};
    for (const day of state.lastSnapshot.collections.days || []) state.days[day.date] = day;
    state.events = state.lastSnapshot.collections.events || [];
    emit();
    return true;
  }

  async function eraseAll() {
    await store.eraseAll();
    state.days = {};
    state.events = [];
    state.habits = [];
    state.journal = {};
    state.goals = [];
    state.samples = [];
    state.profile = { ...DEFAULT_PROFILE };
    toast(T('settings.erased'));
    emit();
    return true;
  }

  // ---- wake progression -----------------------------------------------------
  function wakeReview() {
    const nights = state.events
      .filter((e) => e.kind === 'sleep' && Number.isFinite(e.value))
      .sort((a, b) => (a.date < b.date ? -1 : 1))
      .slice(-3)
      .map((e) => ({ date: e.date, minutes: e.value }));
    return nextWakeReview({
      startDate: state.profile.startDate || state.today,
      today: state.today,
      currentWake: state.profile.wake,
      goalWake: state.profile.aspiration || '05:00',
      sleepNeed: state.profile.sleepNeed,
      bed: state.profile.bed,
      nights,
      consent: state.profile.wakeConsent === true,
      illness: state.mode.type === 'illness',
      fatigue: state.mode.type === 'recovery',
      teen: state.profile.teen === true,
    });
  }

  async function acceptWakeStep() {
    const review = wakeReview();
    if (!review.change) return false;
    await saveProfile({ wake: review.change.to, bed: review.requiredBedtime || state.profile.bed });
    toast(T('common.saved'));
    return true;
  }

  /** A temporary mode expires on its own; an expired mode is normal again. */
  function activeMode() {
    const mode = state.mode || { type: 'normal', until: null };
    if (!mode.until) return mode.type || 'normal';
    return new Date(mode.until).getTime() > clock().getTime() ? mode.type : 'normal';
  }

  function activity(periodKey = 'week') {
    const windows = reportWindows(state.today);
    const win = windows[periodKey] || windows.week;
    return { ...activitySummary(state.events, win.from, win.to), from: win.from, to: win.to };
  }

  function goalReviews() {
    return state.goals
      .filter((goal) => goal.state !== 'parked' && reviewDue(goal.createdAt ? goal.createdAt.slice(0, 10) : null, state.today))
      .map((goal) => ({ id: goal.id, title: goal.title, due: true }));
  }

  function nextAction(date = state.selectedDate) {
    const day = currentDay(date);
    const now = date === state.today ? minutesOfDay(clock()) : 0;
    const pending = day.blocks.filter((b) => !b.status || b.status === 'unknown');
    if (!pending.length) return null;
    const upcoming = pending.filter((b) => b.end > now);
    return upcoming[0] || pending[0];
  }

  return {
    state,
    subscribe,
    init,
    emit,
    toast,
    T,
    // selectors
    currentDay,
    learnQueue,
    currentAsk,
    answerAsk,
    acceptProposal,
    dismissProposal,
    undoLearn,
    daysAway,
    nextAction,
    summaryFor,
    period,
    gaps,
    insights,
    habitDecisions,
    habitIntensity,
    applyHabitIntensity,
    setHabitStep,
    undoHabitIntensity,
    habitHistory,
    journalFor,
    journalEntries,
    goalAllocation,
    goalReviews,
    activity,
    activeMode,
    wakeReview,
    // actions
    setView: (view) => {
      state.view = view;
      // A tab the person picked by hand is remembered and outranks smart entry.
      state.userPickedView = true;
      rememberView(view);
      if (location.hash !== '#' + view) history.replaceState(null, '', '#' + view);
      emit();
    },
    setDate: (date) => { if (!isDayKey(date)) throw new Error('Bad date'); state.selectedDate = date; emit(); },
    setLocale,
    setTheme: (theme) => savePrefs({ theme }),
    setSurface: (surface) => savePrefs({ surface }),
    setDensity: (density) => savePrefs({ density }),
    setTracking,
    planStale,
    reanchor,
    saveProfile,
    savePrefs,
    updateDay,
    applyIntent,
    runCheckin,
    markBlock,
    addBlock,
    moveBlock,
    splitBlock,
    removeBlock,
    undo,
    ensureHabits,
    logHabit,
    logHabitOn,
    logWater,
    logFood,
    addSampleOn,
    storeEvents: (events) => store.putEvents(events),
    acceptHabitDecision,
    addHabit,
    pauseHabit,
    updateHabit,
    deleteHabit,
    restoreHabit,
    archiveHabit,
    addGoal,
    setGoalWeight,
    parkGoal,
    saveJournal,
    addSample,
    decideSuggestion,
    fillGaps,
    exportBackup,
    importBackup,
    restoreSnapshot,
    eraseAll,
    acceptWakeStep,
    startTimer,
    stopTimer,
    addRep,
    addChecklistItem,
    toggleChecklistItem,
    deleteJournal,
    setAccent,
    setSkin,
    setQuietHours,
    saveDraft,
    loadDraft,
    clearDraft,
    setBlockTiming,
    ensureTodayPlan,
    classRoutine,
    routineForDate,
    saveClassRoutine,
    clearClassRoutine,
    iconState,
    setIcon,
    setMode: (type, until) => {
      state.mode = { type, until: until || null, setAt: clock().toISOString() };
      emit();
    },
    setPeriod: (key) => { state.progressPeriod = key; emit(); },
    humanDuration,
  };
}

function clockText(minutes) {
  const h = String(Math.floor(minutes / 60) % 24).padStart(2, '0');
  const m = String(minutes % 60).padStart(2, '0');
  return h + ':' + m;
}
