import { render } from 'preact'
import { useEffect, useState, useRef } from 'preact/hooks'
import '@fontsource-variable/dm-sans/wght.css'
import '@fontsource-variable/dm-sans/wght-italic.css'
import '@fontsource/ibm-plex-mono/latin-400.css'
import './style.css'
import { pages, Context, useStream, useLab, Source, Link, I, fmt, go } from './core'
import { Cortex, BrainPage } from './brain'
import { Scope, LivePage } from './plot'
import { Connect, Calibration, Models } from './setup'
import { Research, Communication, Assistant, Settings, Profile } from './tools'
import { Robotics } from '../robotics/lab'

const screens: Record<string, () => any> = {
  home: Home,
  live: LivePage,
  brain: BrainPage,
  connect: Connect,
  calibration: Calibration,
  models: Models,
  communication: Communication,
  robotics: Robotics,
  research: Research,
  profile: Profile,
  settings: Settings,
  assistant: Assistant,
}
function Directory({ compact = false }: { compact?: boolean }) {
  return (
    <div class={'directory ' + (compact ? 'dropdown' : '')}>
      {Object.keys(pages)
        .filter((k) => compact || !['home', 'settings', 'connect'].includes(k))
        .map((k) => (
          <a key={k} href={'#' + k}>
            <I name={pages[k][1]} size={21} />
            <div>
              {pages[k][0]}
              {!compact && <small>{pages[k][2]}</small>}
            </div>
            <I name="ArrowUpRight" size={16} />
          </a>
        ))}
    </div>
  )
}
function Header({ page }: { page: string }) {
  const [open, menu] = useState(false)
  const { s, light, toggleLight } = useLab()
  const head = useRef<HTMLElement>(null)
  useEffect(() => {
    const click = (e: Event) => {
      if (!head.current?.contains(e.target as Node) || (e.target as Element).closest('a'))
        menu(false)
    }
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') menu(false)
    }
    document.addEventListener('click', click)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('click', click)
      document.removeEventListener('keydown', esc)
    }
  }, [])
  return (
    <header ref={head}>
      <div class="wrap header">
        <a class="brand" href="#home">
          <img src="/mark.svg" alt="" />
          CORTEX<span>X</span>
        </a>
        <nav>
          {['home', 'live', 'brain'].map((k) => (
            <a class={page === k ? 'current' : ''} href={'#' + k}>
              {pages[k][0]}
            </a>
          ))}
          <button aria-expanded={open} class={open ? 'current' : ''} onClick={() => menu(!open)}>
            Workspace <I name="ChevronDown" size={15} />
          </button>
        </nav>
        <div class="actions">
          {s.rec ? (
            <a href="#live" class="status">
              <b class="dot" /> REC {fmt(s.recorded / 256)}
            </a>
          ) : (
            <a class="status" href={s.source === 'Simulation' ? '#settings' : '#connect'}>
              <Source />
            </a>
          )}
          <button
            class="icon theme"
            title={light ? 'Dark mode' : 'Light mode'}
            aria-label={light ? 'Dark mode' : 'Light mode'}
            onClick={toggleLight}
          >
            <I name={light ? 'Moon' : 'Sun'} size={19} />
          </button>
          <a href="#settings" title="Settings" aria-label="Settings" class="icon settings">
            <I name="Settings2" />
          </a>
          <button
            class="icon mobile"
            aria-label="Menu"
            aria-expanded={open}
            onClick={() => menu(!open)}
          >
            <I name={open ? 'X' : 'Menu'} />
          </button>
        </div>
        {open && <Directory compact />}
      </div>
    </header>
  )
}
function Home() {
  const { s, call } = useLab()
  return (
    <>
      <div class="hero">
        <div class="intro">
          <small>
            <b class="dot" /> EEG research workspace
          </small>
          <h1>
            Your brain,
            <br />
            <em>in real time.</em>
          </h1>
          <p>
            Record brainwaves, explore neural signals and train your own models with a Muse 2 or
            simulated EEG.
          </p>
          <div class="actions">
            {s.source === 'Muse 2' ? (
              <>
                <Link primary to="live" label="Open Live EEG" />
                <Link to="connect" label="Headset" />
              </>
            ) : (
              <>
                <a class="btn primary" href="#connect">
                  <I name="Bluetooth" size={20} />
                  Connect Muse 2
                </a>
                <button
                  class="btn ghost"
                  onClick={async () => {
                    if (s.source === 'Simulation' || (await call('simulate'))) go('live')
                  }}
                >
                  Explore simulation <I name="ArrowUpRight" />
                </button>
              </>
            )}
          </div>
        </div>
        <div class="art pixel">
          <Cortex />
        </div>
      </div>
      <Scope compact />
      <div class="title">
        <div>
          <small>// workspace</small>
          <h2>
            Explore the <em>lab.</em>
          </h2>
        </div>
      </div>
      <Directory />
    </>
  )
}
function App() {
  const { s, online } = useStream()
  const [light, day] = useState(localStorage.getItem('cx-light') === '1')
  const [motion, move] = useState(
    localStorage.getItem('cx-motion') !== '0' &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
  )
  const [page, navigate] = useState(location.hash.slice(1) || 'home')
  const [toast, say] = useState(''),
    timer = useRef(0)
  const notify = (text: string) => {
    say(text)
    clearTimeout(timer.current)
    timer.current = window.setTimeout(() => say(''), 4800)
  }
  async function call(action: string, value = '') {
    try {
      const r = await fetch('/api/' + action, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Cortex': 'local' },
        body: JSON.stringify({ value }),
      })
      const data = await r.json()
      if (!r.ok) throw Error(data.error || 'Request failed.')
      return data
    } catch (e) {
      notify((e as Error).message)
      return null
    }
  }
  useEffect(() => {
    const route = () => {
      navigate(location.hash.slice(1) || 'home')
      window.scrollTo(0, 0)
    }
    addEventListener('hashchange', route)
    return () => removeEventListener('hashchange', route)
  }, [])
  useEffect(() => {
    document.documentElement.dataset.theme = light ? 'light' : 'dark'
    document.documentElement.dataset.motion = motion ? 'on' : 'off'
    localStorage.setItem('cx-light', String(+light))
    localStorage.setItem('cx-motion', String(+motion))
  }, [light, motion])
  const Screen = Object.hasOwn(screens, page) ? screens[page] : Home
  return (
    <Context.Provider
      value={{
        s,
        online,
        light,
        motion,
        toggleLight: () => day(!light),
        toggleMotion: () => move(!motion),
        call,
        notify,
      }}
    >
      <a href="#live" class="skip">
        Open Live EEG
      </a>
      <Header page={page} />
      <main class="wrap" key={page}>
        {!online && (
          <div class="warning" role="status">
            Waiting for the local lab. If you stopped it, open Launch CORTEX X.
          </div>
        )}
        {s.warning && (
          <div class="warning" role="alert">
            {s.warning}
            <button aria-label="Dismiss" onClick={() => call('dismiss')}>
              <I name="X" />
            </button>
          </div>
        )}
        {s.trial && page !== 'calibration' && (
          <a class="warning" href="#calibration">
            Calibration in progress · Return to trial <I name="ArrowRight" />
          </a>
        )}
        <Screen />
      </main>
      <footer class="wrap">
        <small>// CORTEX X &nbsp; v1.0</small>
        <span>For exploration and research only</span>
        <a href="#assistant">
          Lab assistant <I name="ArrowUpRight" size={15} />
        </a>
      </footer>
      {toast && (
        <button class="toast" aria-live="polite" onClick={() => say('')}>
          {toast}
          <I name="X" size={15} />
        </button>
      )}
    </Context.Provider>
  )
}
render(<App />, document.getElementById('root')!)
