import {createFileRoute, useNavigate} from '@tanstack/react-router'
import {addDays, format, isValid, parseISO} from 'date-fns'
import type {ChangeEvent, FormEvent, KeyboardEvent, MouseEvent} from 'react'
import {useCallback, useState} from 'react'
import {DEFAULT_DURATION_WEEKS, RACE_DISTANCE_MILES} from '../lib/plan/constants'
import type {Finding} from '../lib/plan/feasibility'
import {assessFeasibility} from '../lib/plan/feasibility'
import type {
  PlanDay,
  PlanRequest,
  PlanWeek,
  RaceDistance,
  TrainingPlan,
  WorkoutType,
} from '../lib/plan/generate'
import {generatePlan} from '../lib/plan/generate'
import {formatPaceBand, planToIcs, workoutSummary} from '../lib/plan/ics'
import type {RaceResult} from '../lib/plan/paces'
import {parseDuration} from '../lib/plan/paces'

const DISTANCE_LABELS: Record<RaceDistance, string> = {
  fiveK: '5K',
  tenK: '10K',
  half: 'Half Marathon',
  marathon: 'Marathon',
}

const WEEKDAY_LABELS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
]

// Search params are the source of truth for the plan config, so every plan
// is a shareable URL. `today` exists so tests can pin feasibility output.
interface PlanSearch {
  dist?: RaceDistance
  race?: string
  goal?: string
  wm?: number
  weeks?: number
  rd?: RaceDistance
  rt?: string
  lrd?: number
  today?: string
}

function isDistance(value: string): value is RaceDistance {
  return Object.hasOwn(RACE_DISTANCE_MILES, value)
}

function asDistance(value: unknown): RaceDistance | undefined {
  return typeof value === 'string' && isDistance(value) ? value : undefined
}

// Shape alone is not enough: "2026-02-30" matches the pattern but is not a
// real date, and an invalid Date would throw inside date-fns during render.
function asIsoDate(value: unknown): string | undefined {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return undefined
  }
  const parsed = parseISO(value)
  return isValid(parsed) && format(parsed, 'yyyy-MM-dd') === value ? value : undefined
}

function asDurationText(value: unknown): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined
}

function asNumber(value: unknown): number | undefined {
  if (value === '' || value === undefined || value === null) {
    return undefined
  }
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : undefined
}

function durationSeconds(text: string | undefined): number | undefined {
  if (text === undefined) {
    return undefined
  }
  const seconds = parseDuration(text)
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined
}

export const Route = createFileRoute('/')({
  validateSearch: (search: Record<string, unknown>): PlanSearch => ({
    dist: asDistance(search.dist),
    race: asIsoDate(search.race),
    goal: asDurationText(search.goal),
    wm: asNumber(search.wm),
    weeks: asNumber(search.weeks),
    rd: asDistance(search.rd),
    rt: asDurationText(search.rt),
    lrd: asNumber(search.lrd),
    today: asIsoDate(search.today),
  }),
  component: HomeComponent,
})

interface ResolvedConfig {
  distance: RaceDistance
  raceDate: string
  goalTimeSeconds: number | undefined
  weeklyMileage: number
  durationWeeks: number
  recentRace: RaceResult | undefined
  longRunDay: number
  today: string
}

function toSafeWeeks(weeks: number): number {
  return Math.min(52, Math.max(4, Math.round(weeks)))
}

function toSafeMileage(mileage: number): number {
  return Math.max(1, mileage)
}

function resolveConfig(search: PlanSearch): ResolvedConfig {
  const distance = search.dist ?? 'marathon'
  const durationWeeks = toSafeWeeks(search.weeks ?? DEFAULT_DURATION_WEEKS[distance])
  const today = search.today ?? format(new Date(), 'yyyy-MM-dd')
  const recentTimeSeconds = durationSeconds(search.rt)
  return {
    distance,
    durationWeeks,
    today,
    raceDate: search.race ?? format(addDays(parseISO(today), durationWeeks * 7), 'yyyy-MM-dd'),
    goalTimeSeconds: durationSeconds(search.goal),
    weeklyMileage: toSafeMileage(search.wm ?? 20),
    recentRace:
      search.rd !== undefined && recentTimeSeconds !== undefined
        ? {distanceMiles: RACE_DISTANCE_MILES[search.rd], timeSeconds: recentTimeSeconds}
        : undefined,
    longRunDay: Math.min(6, Math.max(0, Math.round(search.lrd ?? 6))),
  }
}

function HomeComponent() {
  const search = Route.useSearch()
  const navigate = useNavigate({from: Route.fullPath})
  const config = resolveConfig(search)
  const request: PlanRequest = {
    race: {
      distance: config.distance,
      date: config.raceDate,
      goalTimeSeconds: config.goalTimeSeconds,
    },
    runner: {
      weeklyMileage: config.weeklyMileage,
      recentRace: config.recentRace,
      longRunDay: config.longRunDay,
    },
    durationWeeks: config.durationWeeks,
  }
  const plan = generatePlan(request)
  const findings = assessFeasibility(request, {today: config.today})

  const updateSearch = useCallback(
    (patch: Partial<PlanSearch>) => {
      void navigate({search: (previous) => ({...previous, ...patch}), replace: true})
    },
    [navigate],
  )
  const applySuggestedWeeks = useCallback((weeks: number) => updateSearch({weeks}), [updateSearch])

  return (
    <main className="p-4 flex flex-col gap-4">
      <PlanForm config={config} search={search} onChange={updateSearch} />
      <FindingsList findings={findings} onUseSuggestedWeeks={applySuggestedWeeks} />
      <PlanToolbar plan={plan} />
      <WorkoutLegend />
      <PlanGrid plan={plan} today={config.today} />
      <PlanAgenda plan={plan} today={config.today} />
    </main>
  )
}

interface PlanFormProps {
  config: ResolvedConfig
  search: PlanSearch
  onChange: (patch: Partial<PlanSearch>) => void
}

const FIELD_CLASS =
  'rounded border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-800 px-2 py-1'

const preventSubmit = (event: FormEvent) => event.preventDefault()

function PlanForm({config, search, onChange}: PlanFormProps) {
  const handleDistanceChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) =>
      onChange({dist: asDistance(event.target.value), weeks: undefined}),
    [onChange],
  )
  const handleRaceDateChange = useCallback((race?: string) => onChange({race}), [onChange])
  const handleGoalChange = useCallback((goal?: string) => onChange({goal}), [onChange])
  const handleWeeksChange = useCallback((weeks?: number) => onChange({weeks}), [onChange])
  const handleMileageChange = useCallback((wm?: number) => onChange({wm}), [onChange])
  const handleRecentDistanceChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => onChange({rd: asDistance(event.target.value)}),
    [onChange],
  )
  const handleRecentTimeChange = useCallback((rt?: string) => onChange({rt}), [onChange])
  const handleLongRunDayChange = useCallback(
    (event: ChangeEvent<HTMLSelectElement>) => onChange({lrd: asNumber(event.target.value)}),
    [onChange],
  )
  return (
    <form className="grid grid-cols-2 md:grid-cols-4 gap-3 items-end" onSubmit={preventSubmit}>
      <label className="flex flex-col gap-1 text-sm">
        Race
        <select className={FIELD_CLASS} value={config.distance} onChange={handleDistanceChange}>
          {Object.entries(DISTANCE_LABELS).map(([distance, label]) => (
            <option key={distance} value={distance}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <DateField label="Race date" value={config.raceDate} onChange={handleRaceDateChange} />
      <TextField
        label="Goal time"
        placeholder="4:30:00"
        value={search.goal ?? ''}
        onChange={handleGoalChange}
      />
      <NumberField
        label="Plan length (weeks)"
        min={4}
        max={52}
        value={config.durationWeeks}
        toSafeValue={toSafeWeeks}
        onChange={handleWeeksChange}
      />
      <NumberField
        label="Current weekly mileage"
        min={1}
        value={config.weeklyMileage}
        toSafeValue={toSafeMileage}
        onChange={handleMileageChange}
      />
      <label className="flex flex-col gap-1 text-sm">
        Recent race
        <select
          className={FIELD_CLASS}
          value={search.rd ?? ''}
          onChange={handleRecentDistanceChange}
        >
          <option value="">None</option>
          {Object.entries(DISTANCE_LABELS).map(([distance, label]) => (
            <option key={distance} value={distance}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <TextField
        label="Recent race time"
        placeholder="25:00"
        value={search.rt ?? ''}
        onChange={handleRecentTimeChange}
      />
      <label className="flex flex-col gap-1 text-sm">
        Long run day
        <select className={FIELD_CLASS} value={config.longRunDay} onChange={handleLongRunDayChange}>
          {WEEKDAY_LABELS.map((label, weekday) => (
            <option key={label} value={weekday}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </form>
  )
}

interface NumberFieldProps {
  label: string
  min: number
  max?: number
  value: number
  toSafeValue: (value: number) => number
  onChange: (value: number | undefined) => void
}

// A new stored value, such as from a "Use N weeks" click or browser back, replaces the typed text.
function useDraft(storedValue: number | string) {
  const [draft, setDraft] = useState<string>()
  const [previousStoredValue, setPreviousStoredValue] = useState(storedValue)
  if (storedValue !== previousStoredValue) {
    setPreviousStoredValue(storedValue)
    setDraft(undefined)
  }
  return [draft, setDraft] as const
}

// Without the draft, the safe value would replace a partly typed number at each keystroke.
function NumberField({label, min, max, value, toSafeValue, onChange}: NumberFieldProps) {
  const [draft, setDraft] = useDraft(value)
  const acceptedNumber = useCallback(
    (text: string) => {
      const typed = asNumber(text)
      return typed !== undefined && toSafeValue(typed) === typed ? typed : undefined
    },
    [toSafeValue],
  )
  const storeDraft = useCallback(() => {
    // The URL has an accepted draft already; a second write could undo a browser back or forward.
    if (draft !== undefined && acceptedNumber(draft) === undefined) {
      onChange(asNumber(draft))
    }
    setDraft(undefined)
  }, [draft, acceptedNumber, onChange, setDraft])
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setDraft(event.target.value)
      const accepted = acceptedNumber(event.target.value)
      if (accepted !== undefined) {
        onChange(accepted)
      }
    },
    [acceptedNumber, onChange, setDraft],
  )
  const handleKeyDown = useCallback(
    (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.key === 'Enter') {
        storeDraft()
      }
    },
    [storeDraft],
  )
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        type="number"
        min={min}
        max={max}
        className={FIELD_CLASS}
        value={draft ?? value}
        onChange={handleChange}
        onBlur={storeDraft}
        onKeyDown={handleKeyDown}
      />
    </label>
  )
}

interface TextFieldProps {
  label: string
  placeholder: string
  value: string
  onChange: (value: string | undefined) => void
}

// Without the draft, the caret jumps to the end of the text at each keystroke.
function TextField({label, placeholder, value, onChange}: TextFieldProps) {
  const [draft, setDraft] = useDraft(value)
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setDraft(event.target.value)
      onChange(event.target.value || undefined)
    },
    [onChange, setDraft],
  )
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        type="text"
        className={FIELD_CLASS}
        placeholder={placeholder}
        value={draft ?? value}
        onChange={handleChange}
      />
    </label>
  )
}

interface DateFieldProps {
  label: string
  value: string
  onChange: (value: string | undefined) => void
}

// A date with a part missing has an empty value; without the draft, the default date replaces it.
function DateField({label, value, onChange}: DateFieldProps) {
  const [draft, setDraft] = useDraft(value)
  const handleChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      setDraft(event.target.value)
      const date = asIsoDate(event.target.value)
      if (date !== undefined) {
        onChange(date)
      }
    },
    [onChange, setDraft],
  )
  const handleBlur = useCallback(() => {
    if (draft !== undefined && asIsoDate(draft) === undefined) {
      onChange(undefined)
    }
    setDraft(undefined)
  }, [draft, onChange, setDraft])
  return (
    <label className="flex flex-col gap-1 text-sm">
      {label}
      <input
        type="date"
        className={FIELD_CLASS}
        value={draft ?? value}
        onChange={handleChange}
        onBlur={handleBlur}
      />
    </label>
  )
}

// A blur of the edited field can store its draft and remove the button before the click.
const keepFocusInField = (event: MouseEvent) => event.preventDefault()

const FINDING_STYLES: Record<Finding['level'], string> = {
  info: 'border-sky-500 bg-sky-50 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  warning: 'border-amber-500 bg-amber-50 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  danger: 'border-rose-500 bg-rose-50 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
}

interface FindingsListProps {
  findings: Finding[]
  onUseSuggestedWeeks: (weeks: number) => void
}

function FindingsList({findings, onUseSuggestedWeeks}: FindingsListProps) {
  if (findings.length === 0) {
    return null
  }
  return (
    <div className="flex flex-col gap-2">
      {findings.map((finding) => (
        <div
          key={finding.code}
          className={`border-l-4 rounded px-3 py-2 text-sm flex flex-wrap items-center gap-3 ${FINDING_STYLES[finding.level]}`}
        >
          <span className="grow">{finding.message}</span>
          {finding.suggestedWeeks !== undefined && (
            <SuggestedWeeksButton weeks={finding.suggestedWeeks} onUse={onUseSuggestedWeeks} />
          )}
        </div>
      ))}
    </div>
  )
}

function SuggestedWeeksButton({weeks, onUse}: {weeks: number; onUse: (weeks: number) => void}) {
  const handleClick = useCallback(() => onUse(weeks), [onUse, weeks])
  return (
    <button
      type="button"
      className="shrink-0 rounded border border-current px-2 py-1"
      onMouseDown={keepFocusInField}
      onClick={handleClick}
    >
      Use {weeks} weeks
    </button>
  )
}

function PlanToolbar({plan}: {plan: TrainingPlan}) {
  const totalMiles = Math.round(plan.weeks.reduce((sum, week) => sum + week.totalMiles, 0))
  const downloadIcs = useCallback(() => {
    const blob = new Blob([planToIcs(plan)], {type: 'text/calendar'})
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'ravrun-plan.ics'
    anchor.click()
    URL.revokeObjectURL(url)
  }, [plan])
  return (
    <div className="flex flex-wrap items-center gap-3 text-sm">
      <span>
        {plan.startDate} → {plan.raceDate} · {plan.weeks.length} weeks · ~{totalMiles} miles total
      </span>
      <button
        type="button"
        className="rounded border border-gray-400 dark:border-gray-600 px-3 py-1 hover:bg-gray-100 dark:hover:bg-gray-800"
        onClick={downloadIcs}
      >
        Download .ics
      </button>
      <CopyLinkButton />
    </div>
  )
}

// The URL already encodes the whole plan config; sharing it is one click.
function CopyLinkButton() {
  const [copied, setCopied] = useState(false)
  const copyLink = useCallback(() => {
    const writeLink = async () => {
      try {
        await navigator.clipboard.writeText(window.location.href)
      } catch {
        // Clipboard can be denied (permissions, insecure context); the URL bar
        // still has the link, so failing quietly is fine.
        return
      }
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    }
    void writeLink()
  }, [])
  return (
    <button
      type="button"
      className="rounded border border-gray-400 dark:border-gray-600 px-3 py-1 hover:bg-gray-100 dark:hover:bg-gray-800"
      onClick={copyLink}
    >
      {copied ? 'Copied!' : 'Copy link'}
    </button>
  )
}

function WorkoutLegend() {
  return (
    <div className="flex flex-wrap gap-2 text-xs">
      {Object.entries(WORKOUT_STYLES).map(([type, style]) => (
        <span key={type} className={`rounded px-2 py-0.5 capitalize ${style}`}>
          {type}
        </span>
      ))}
    </div>
  )
}

const WORKOUT_STYLES: Record<WorkoutType, string> = {
  easy: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200',
  long: 'bg-violet-100 text-violet-900 dark:bg-violet-950 dark:text-violet-200',
  recovery: 'bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200',
  tempo: 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200',
  interval: 'bg-rose-100 text-rose-900 dark:bg-rose-950 dark:text-rose-200',
  shakeout: 'bg-teal-100 text-teal-900 dark:bg-teal-950 dark:text-teal-200',
  race: 'bg-yellow-200 text-yellow-950 dark:bg-yellow-900 dark:text-yellow-100 font-bold',
}

const PHASE_STYLES: Record<PlanWeek['phase'], string> = {
  base: 'text-emerald-700 dark:text-emerald-400',
  build: 'text-amber-700 dark:text-amber-400',
  peak: 'text-rose-700 dark:text-rose-400',
  taper: 'text-sky-700 dark:text-sky-400',
  race: 'text-yellow-700 dark:text-yellow-400',
}

// Phones get a stacked agenda instead of the 7-column grid — every day
// readable without horizontal scrolling.
function PlanAgenda({plan, today}: {plan: TrainingPlan; today: string}) {
  return (
    <div className="md:hidden flex flex-col gap-4 text-sm">
      {plan.weeks.map((week) => (
        <section key={week.index} className="flex flex-col gap-1">
          <h3 className="font-semibold">
            Week {week.index + 1}
            <span className={`ml-2 capitalize font-normal ${PHASE_STYLES[week.phase]}`}>
              {week.phase}
              {week.isStepback ? ' · stepback' : ''}
            </span>
            <span className="ml-2 font-normal text-gray-500 dark:text-gray-400">
              {Math.round(week.totalMiles)} mi
            </span>
          </h3>
          {week.days.map((day) => (
            <div
              key={day.date}
              className={`flex items-center gap-2 rounded border px-2 py-1 ${
                day.date === today
                  ? 'border-sky-500 border-2'
                  : 'border-gray-200 dark:border-gray-800'
              }`}
            >
              <span className="w-16 shrink-0 text-gray-500 dark:text-gray-400">
                {format(parseISO(day.date), 'EEE M/d')}
              </span>
              {day.workout ? (
                <span className={`rounded px-1.5 py-0.5 ${WORKOUT_STYLES[day.workout.type]}`}>
                  {workoutSummary(day.workout)}
                  {day.workout.paceBand ? ` · ${formatPaceBand(day.workout.paceBand)}` : ''}
                </span>
              ) : (
                <span className="text-gray-400 dark:text-gray-600">Rest</span>
              )}
            </div>
          ))}
        </section>
      ))}
    </div>
  )
}

function PlanGrid({plan, today}: {plan: TrainingPlan; today: string}) {
  const headerDates = plan.weeks[0]?.days ?? []
  return (
    <div className="hidden md:block overflow-x-auto">
      <div className="grid grid-cols-[auto_repeat(7,minmax(0,1fr))] gap-1 text-xs min-w-[56rem]">
        <div />
        {headerDates.map((day) => (
          <div key={day.date} className="p-1 text-center font-semibold">
            {format(parseISO(day.date), 'EEE')}
          </div>
        ))}
        {plan.weeks.map((week) => (
          <WeekRow key={week.index} week={week} today={today} />
        ))}
      </div>
    </div>
  )
}

function WeekRow({week, today}: {week: PlanWeek; today: string}) {
  return (
    <>
      <div className="p-2 pr-3 text-right">
        <div className="font-semibold text-sm">Week {week.index + 1}</div>
        <div className={`capitalize ${PHASE_STYLES[week.phase]}`}>
          {week.phase}
          {week.isStepback ? ' · stepback' : ''}
        </div>
        <div className="text-gray-500 dark:text-gray-400">{Math.round(week.totalMiles)} mi</div>
      </div>
      {week.days.map((day) => (
        <DayCell key={day.date} day={day} isToday={day.date === today} />
      ))}
    </>
  )
}

function DayCell({day, isToday}: {day: PlanDay; isToday: boolean}) {
  const date = parseISO(day.date)
  return (
    <div
      className={`p-1 rounded border flex flex-col gap-1 min-h-16 ${
        isToday ? 'border-sky-500 border-2' : 'border-gray-200 dark:border-gray-800'
      }`}
    >
      <span className="text-gray-500 dark:text-gray-400">{format(date, 'MMM d')}</span>
      {day.workout ? (
        <span className={`rounded px-1 py-0.5 ${WORKOUT_STYLES[day.workout.type]}`}>
          {workoutSummary(day.workout)}
          {day.workout.paceBand && (
            <span className="block opacity-80">{formatPaceBand(day.workout.paceBand)}</span>
          )}
        </span>
      ) : (
        <span className="text-gray-400 dark:text-gray-600">Rest</span>
      )}
    </div>
  )
}
