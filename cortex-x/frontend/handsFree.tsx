import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { I, useLab } from './core'
import { EyeControl, minimumVotes, interval, type Mode, type Event } from './eyeControl'

const sounds = {
  forward: [523, 784],
  left: [784, 523],
  select: [523, 659, 784],
  advance: [440],
  skip: [247],
  ready: [659],
}
function play(ctx: AudioContext, event: Exclude<Event, 'stop'>) {
  sounds[event].forEach((frequency, i) => {
    const osc = ctx.createOscillator(),
      volume = ctx.createGain()
    const start = ctx.currentTime + 0.015 + i * 0.115
    osc.frequency.value = frequency
    osc.connect(volume).connect(ctx.destination)
    volume.gain.setValueAtTime(0, start)
    volume.gain.linearRampToValueAtTime(
      event === 'skip' || event === 'advance' ? 0.035 : 0.085,
      start + 0.012
    )
    volume.gain.exponentialRampToValueAtTime(0.0001, start + 0.19)
    osc.start(start)
    osc.stop(start + 0.2)
  })
}

type Action = 'forward' | 'left' | 'select'
const idle = {
  active: false,
  waiting: false,
  group: 0,
  remaining: interval,
  open: 0,
  closed: 0,
  lastResult: '',
  note: '',
}
export function useHandsFree(
  mode: Mode,
  act: (action: Action, group: number) => string,
  complete = false
) {
  const { s, online } = useLab()
  const [view, display] = useState(idle)
  const audio = useRef<AudioContext | null>(null)
  const run = useRef<{ clock: EyeControl; key: string } | null>(null)
  const key = [s.serial, s.source, s.name, s.gaps, s.report?.kind, s.updated].join('|')
  const blocked =
    !online || s.source === 'Disconnected'
      ? 'Connect a signal to start.'
      : s.trial || s.busy
        ? 'Wait for the current session to finish.'
        : !s.report
          ? 'Set up a classifier to start.'
          : !(s.report.score >= 0.7)
            ? 'Requires at least 70% test accuracy.'
            : complete
              ? 'Goal reached. Reset the rover to drive again.'
              : ''
  const scores = s.feedback?.controlScores ?? []
  function stop(note = 'Paused') {
    run.current = null
    display({ ...idle, note })
  }
  function toggle() {
    if (run.current) {
      stop()
      return
    }
    if (blocked || document.hidden) return
    try {
      const ctx = (audio.current ??= new AudioContext())
      const session = { clock: new EyeControl(mode, performance.now(), s.n), key }
      run.current = session
      display({ ...idle, active: true, waiting: session.clock.waiting })
      void ctx.resume().catch(() => {
        if (run.current === session) stop('Audio unavailable. Enable sound and restart.')
      })
    } catch {
      stop('Audio unavailable. Enable sound and restart.')
    }
  }
  const latest = useRef({ key, blocked, scores, n: s.n, act, toggle })
  useLayoutEffect(() => {
    latest.current = { key, blocked, scores, n: s.n, act, toggle }
    if (run.current && (blocked || run.current.key !== key))
      stop(blocked || 'Signal changed. Start again when ready.')
  })
  useEffect(() => {
    function keydown(e: KeyboardEvent) {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return
      if (e.key === 'Escape' && run.current) stop()
      if (
        e.code === 'Space' &&
        !(
          e.target instanceof HTMLElement &&
          e.target.closest('button,input,select,a,textarea,[contenteditable]')
        )
      ) {
        e.preventDefault()
        latest.current.toggle()
      }
    }
    const leave = () => {
      if (run.current) stop('Paused while away.')
    }
    const timer = window.setInterval(() => {
      const session = run.current
      if (!session) return
      const { clock } = session
      const v = latest.current
      if (document.hidden || v.key !== session.key || v.blocked) {
        leave()
        return
      }
      const now = performance.now()
      const group = clock.group
      const event = clock.tick(now, v.n, v.scores)
      if (event === 'stop') {
        stop('Stream interrupted. Start again when ready.')
        return
      }
      let note = ''
      if (event) {
        const ctx = audio.current
        if (!ctx || ctx.state !== 'running') {
          stop('Audio paused. Enable sound and restart.')
          return
        }
        play(ctx, event)
        if (event === 'skip')
          note = mode === 'speller' ? 'Uncertain · same group' : 'Uncertain · no move'
        else if (event === 'ready' || event === 'advance')
          note = 'Hold closed to select · Esc to pause'
        else note = v.act(event, group)
      }
      display((old) => ({
        ...old,
        remaining: clock.remaining,
        open: clock.open,
        closed: clock.closed,
        lastResult: clock.lastResult,
        waiting: clock.waiting,
        group: clock.group,
        note: note || old.note,
      }))
    }, 80)
    document.addEventListener('keydown', keydown)
    document.addEventListener('visibilitychange', leave)
    window.addEventListener('pagehide', leave)
    window.addEventListener('hashchange', leave)
    return () => {
      run.current = null
      clearInterval(timer)
      document.removeEventListener('keydown', keydown)
      document.removeEventListener('visibilitychange', leave)
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('hashchange', leave)
      void audio.current?.close()
    }
  }, [mode])
  return { ...view, blocked, mode, stop, toggle }
}

export function HandsFree({ control: c }: { control: ReturnType<typeof useHandsFree> }) {
  const scanning = c.mode === 'speller'
  const panel = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (c.active) panel.current?.scrollIntoView({ block: 'end' })
  }, [c.active])
  const title = c.waiting
    ? 'Open your eyes to continue'
    : scanning
      ? 'Group ' + (c.group + 1) + ' highlighted'
      : 'Next rover step'
  return (
    <div class="hands-free" ref={panel}>
      <div class="hands-head">
        <strong>{scanning ? 'Hands-free spelling' : 'Hands-free drive'}</strong>
        <button
          class={'btn ' + (c.active ? '' : 'primary')}
          onClick={c.toggle}
          disabled={!c.active && !!c.blocked}
        >
          <I name={c.active ? 'Pause' : 'Play'} size={16} />
          {c.active ? 'Pause' : 'Start'}
        </button>
      </div>
      <p>
        {scanning
          ? 'Every 5 seconds, an open majority advances the highlight. A closed majority selects it. Reopen after the three-note chime.'
          : 'Every 5 seconds, an open majority moves forward with a rising chime. A closed majority turns left with a falling chime.'}
      </p>
      {c.active && (
        <>
          <div class="hands-head">
            <span>{title}</span>
            <code>{c.waiting ? '—' : Math.ceil(c.remaining / 1000) + ' s'}</code>
          </div>
          {!c.waiting && (
            <div class="hands-head">
              <code>Open {c.open}</code>
              <code>Closed {c.closed}</code>
            </div>
          )}
          <div class="track">
            <b style={{ width: (c.waiting ? 0 : 100 * (1 - c.remaining / interval)) + '%' }} />
          </div>
        </>
      )}
      {c.active && c.lastResult && <div>Last vote · {c.lastResult}</div>}
      <div class="hands-status" role="status">
        {c.blocked ||
          c.note ||
          (c.active ? 'Counting clean votes' : 'Space to start · Esc to pause')}
      </div>
      <small>At least {minimumVotes} votes · ties skip</small>
    </div>
  )
}
