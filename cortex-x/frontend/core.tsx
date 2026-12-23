import { createContext, h } from 'preact'
import { useContext, useEffect, useState } from 'preact/hooks'
import {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Bluetooth,
  ChevronDown,
  Settings2,
  X,
  Pause,
  Play,
  Activity,
  Brain,
  ChartNoAxesColumn,
  SlidersHorizontal,
  MessageSquare,
  ScanLine,
  Orbit,
  FlaskConical,
  UserRound,
  Sun,
  Moon,
  Check,
  RefreshCw,
  RotateCcw,
  Move3d,
  Download,
  Send,
  Menu,
  Square,
  Microscope,
  Flag,
  Radio,
  Search,
  ArrowUp,
  ArrowDown,
  Undo2,
  Cpu,
  LoaderCircle,
  Volume2,
  ChevronRight,
  Maximize2,
  ChartSpline,
  AudioLines,
  BookOpen,
  MousePointer2,
  Hand,
  Info,
} from 'lucide'
const icons = {
  ArrowUpRight,
  ArrowRight,
  ArrowLeft,
  Bluetooth,
  ChevronDown,
  Settings2,
  X,
  Pause,
  Play,
  Activity,
  Brain,
  ChartNoAxesColumn,
  SlidersHorizontal,
  MessageSquare,
  ScanLine,
  Orbit,
  FlaskConical,
  UserRound,
  Sun,
  Moon,
  Check,
  RefreshCw,
  RotateCcw,
  Move3d,
  Download,
  Send,
  Menu,
  Square,
  Microscope,
  Flag,
  Radio,
  Search,
  ArrowUp,
  ArrowDown,
  Undo2,
  Cpu,
  LoaderCircle,
  Volume2,
  ChevronRight,
  Maximize2,
  ChartSpline,
  AudioLines,
  BookOpen,
  MousePointer2,
  Hand,
  Info,
}
export type SymbolName = keyof typeof icons
export function I({ name, size = 18 }: { name: SymbolName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width={1.7}
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      {icons[name].map(([t, p]) => h(t, p))}
    </svg>
  )
}
export const pages: Record<string, [string, SymbolName, string]> = {
  home: ['Overview', 'Activity', 'Signal preview and workspace'],
  live: ['Live EEG', 'AudioLines', 'Inspect and record four channels'],
  brain: ['Brain view', 'Brain', 'Rotate the cortical surface'],
  calibration: ['Calibration', 'ScanLine', 'Collect labeled trials'],
  models: ['Machine learning', 'Cpu', 'Train and compare classifiers'],
  communication: ['Communication', 'MessageSquare', 'Compose a message with two choices'],
  robotics: ['Robotics', 'Orbit', 'Pilot a rover or reach a target'],
  research: ['Research', 'FlaskConical', 'Review recordings and export CSV'],
  assistant: ['Lab assistant', 'ChartSpline', 'Ask about your current signal'],
  profile: ['Neural profile', 'UserRound', 'Review your calibration and model'],
  settings: ['Settings', 'Settings2', 'Adjust display and simulation'],
  connect: ['Connect Muse 2', 'Bluetooth', 'Guided Bluetooth setup'],
}
export const channels = ['TP9', 'AF7', 'AF8', 'TP10']
export const sites = ['Behind left ear', 'Left forehead', 'Right forehead', 'Behind right ear']
export const names = ['Delta', 'Theta', 'Alpha', 'Beta', 'Gamma']
export const ranges = ['1–4', '4–8', '8–13', '13–30', '30–45']
export const fmt = (s: number) =>
  [Math.floor(s / 60), Math.floor(s % 60)].map((n) => String(n).padStart(2, '0')).join(':')
export const pct = (n: number) => Math.round(n * 100) + '%'
export type Metrics = {
  rms: number[]
  quality: string[]
  bands: number[]
  perChannel: number[][]
  peak: number
  spectrum: number[]
}
export const modelNames: Record<string, string> = {
  regularized: 'Relative power',
  movement: 'Movement aware',
  hybrid: 'Hybrid 50/50',
  gaussian: 'Gaussian Bayes',
  alpha: 'Ear alpha',
  logistic: 'Logistic regression',
  bayes: 'Gaussian naive Bayes',
}
export type Result = {
  kind: string
  score: number | null
  matrix: number[][]
  n: number
  issued: number
  correct: number
  uncertain: number
  skipped: number
  eligible: boolean
  breakdown?: Record<string, number>
  decisions: number[][]
}
export type MovementReport = {
  kind: string
  score: number | null
  byCue: Record<string, number[]>
  issued: number
  total: number
  correct: number
  falseClosed: number
  missed: number
  eligible: boolean
  skipped: number
}
export type MovementState = {
  active: boolean
  cue: string | null
  testing: boolean
  training: number
  trials: number
  results: Record<string, MovementReport>
  saved: boolean
  note: string
  skips: Record<string, number>
  available: boolean
  reading: number
}
export type GuideState = {
  movement?: MovementState
  active: boolean
  audio: boolean
  phase: string
  message: string
  target: number | null
  elapsed: number
  accepted: number
  training: number
  testing: number
  reasons: Record<string, number>
  cv: Record<string, number>
  winner: string | null
  results: Record<string, Result>
  updated: string | null
  backup: boolean
  backupKind?: string | null
  installed: boolean
}
export type State = {
  guide?: GuideState
  feedback?: {
    stage: string
    latest: number | null
    mean: number | null
    count: number
    trend: string | null
    recent: Record<string, number>
    controlScores?: [number, number][]
  }
  reason: string
  artifact: string
  source: string
  name: string
  serial: number
  busy: string
  warning: string
  n: number
  gaps: number
  mode: string
  metrics: Metrics | null
  prob: number | null
  rec: number | null
  recorded: number
  trial: boolean
  elapsed: number
  blocks: number
  updated: string
  report: { kind: string; score: number; matrix: number[][] } | null
}
export const live = { trace: [] as number[][], history: [] as { at: number; bins: number[] }[] }
export const Context = createContext({
  s: {} as State,
  online: false,
  light: false,
  motion: true,
  toggleLight: () => {},
  toggleMotion: () => {},
  call: async (action: string, value?: string): Promise<any> => {},
  notify: (msg: string) => {},
})
export const useLab = () => useContext(Context)
export const go = (p: string) => {
  location.hash = p
}
export function useStream() {
  const [s, update] = useState<State>({
    source: 'Starting',
    mode: 'cycle',
    n: 0,
    gaps: 0,
    blocks: 0,
    elapsed: 0,
    prob: null,
    metrics: null,
  } as State)
  const [online, setOnline] = useState(false)
  useEffect(() => {
    let socket: WebSocket,
      timer: number,
      disposed = false,
      prev = 0
    function start() {
      socket = new WebSocket('ws://' + location.host + '/stream')
      socket.onmessage = (e) => {
        const { state, trace, reset } = JSON.parse(e.data)
        if (reset) {
          live.trace = []
          live.history = []
          prev = 0
        }
        live.trace = live.trace.concat(trace).slice(-1024)
        if (state.metrics && state.analyzed !== prev) {
          prev = state.analyzed
          live.history = live.history.filter((column) => column.at > prev - 30 * 256)
          live.history.push({ at: prev, bins: state.metrics.spectrum })
        }
        update(state)
        setOnline(true)
      }
      socket.onclose = () => {
        setOnline(false)
        update((old) => ({ ...old, prob: null, metrics: null, feedback: undefined }))
        if (!disposed) timer = window.setTimeout(start, 1700)
      }
    }
    start()
    return () => {
      disposed = true
      socket.close()
      clearTimeout(timer)
    }
  }, [])
  return { s, online }
}
export function Link({
  to,
  label,
  primary = false,
  icon = 'ArrowRight',
}: {
  to: string
  label?: string
  primary?: boolean
  icon?: SymbolName
}) {
  return (
    <a class={'btn ' + (primary ? 'primary' : '')} href={'#' + to}>
      {label || pages[to][0]} <I name={icon} />
    </a>
  )
}
export function Title({ first, second, tag, children }: any) {
  return (
    <div class="title">
      <div>
        <small>// {tag}</small>
        <h1>
          {first} <em>{second}</em>
        </h1>
      </div>
      <div class="actions">{children}</div>
    </div>
  )
}
export function Empty({ children }: any) {
  return <div class="empty">{children}</div>
}
export function Source() {
  const { s, online } = useLab()
  return (
    <span class="source">
      <b class={'dot ' + (!online || s.source === 'Disconnected' ? 'off' : '')} />
      {online ? s.source : 'Offline'}
    </span>
  )
}
export function SimModes() {
  const { s, call } = useLab()
  if (s.source !== 'Simulation') return null
  return (
    <div class="row">
      <span>Simulated pattern</span>
      <select
        aria-label="Simulated pattern"
        disabled={s.trial}
        value={s.mode}
        onChange={(e) => call('mode', e.currentTarget.value)}
      >
        <option value="cycle">Alternating</option>
        <option value="open">Eyes open</option>
        <option value="closed">Eyes closed</option>
      </select>
    </div>
  )
}
