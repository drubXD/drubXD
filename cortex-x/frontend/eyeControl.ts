// The backend produces one timestamped, artifact-screened score per 128 samples.
// Count scores by sample index rather than the number of times the UI rendered.
export type Mode = 'rover' | 'speller'
export type Event = 'forward' | 'left' | 'select' | 'advance' | 'skip' | 'ready' | 'stop'
export type Score = readonly [sample: number, probabilityClosed: number]
export const interval = 5000
const hz = 256
const length = (hz * interval) / 1000
export const minimumVotes = 3

export class EyeControl {
  mode: Mode
  group = 0
  waiting: boolean
  remaining = interval
  open = 0
  closed = 0
  lastResult = ''
  private sample: number
  private lastChange: number
  private lastTick: number
  private start: number
  private counted: number
  private lastOpen: number | null = null

  constructor(mode: Mode, time: number, sample: number) {
    this.mode = mode
    this.waiting = mode === 'speller'
    this.lastChange = this.lastTick = time
    this.sample = this.start = this.counted = sample
  }

  private reset(start: number) {
    this.start = this.counted = start
    this.open = this.closed = 0
    this.remaining = interval
    this.lastOpen = null
  }

  tick(time: number, sample: number, scores: readonly Score[]): Event | null {
    if (time - this.lastTick > 1000 || time - this.lastChange > 1000 || sample < this.sample)
      return 'stop'
    this.lastTick = time
    if (sample > this.sample) {
      this.sample = sample
      this.lastChange = time
    }
    const end = this.start + length
    if (!this.waiting && sample - end >= hz) return 'stop'
    for (const [at, p] of scores) {
      if (at <= this.counted || at > sample || (!this.waiting && at > end)) continue
      this.counted = at
      if (!Number.isFinite(p) || p < 0 || p > 1 || p === 0.5) continue
      if (this.waiting) {
        // Require a fresh reopening, without another full five-second wait.
        if (p < 0.5 && this.lastOpen === at - hz / 2 && sample - at < hz / 2) {
          this.waiting = false
          this.reset(sample)
          return 'ready'
        }
        this.lastOpen = p < 0.5 ? at : null
      } else if (p > 0.5) this.closed++
      else this.open++
    }
    if (this.waiting) return null
    this.remaining = Math.max(0, ((end - sample) * 1000) / hz)
    if (sample < end) return null

    const { open, closed } = this
    this.lastResult = open + ' open · ' + closed + ' closed'
    this.reset(end)
    if (open + closed < minimumVotes || open === closed) return 'skip'
    if (this.mode === 'rover') return open > closed ? 'forward' : 'left'
    if (open > closed) {
      this.group = 1 - this.group
      return 'advance'
    }
    this.waiting = true
    this.group = 0
    return 'select'
  }
}
