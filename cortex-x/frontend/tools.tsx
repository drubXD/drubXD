import { HandsFree, useHandsFree } from './handsFree'
import { modelNames } from './core'
import { useEffect, useState, useRef } from 'preact/hooks'
import { Title, Source, I, Link, Empty, useLab, pages, fmt, SimModes } from './core'
import { Prediction } from './setup'
import { BandList } from './plot'

type Session = {
  id: number
  started: string
  source: string
  n: number
  missing: number
  marks: number
  status: string
  stats: number[] | null
}
function useSessions() {
  const { s } = useLab()
  const [rows, set] = useState<Session[] | null>(null),
    [error, fail] = useState(false)
  useEffect(() => {
    fetch('/api/sessions')
      .then((r) => r.json())
      .then(set)
      .catch(() => fail(true))
  }, [s.rec])
  return { rows, error }
}
export function Research() {
  const { rows, error } = useSessions()
  const [id, pick] = useState<number>(),
    [filter, choose] = useState('All')
  const list = rows?.filter((r) => filter === 'All' || r.source === filter)
  const row = list?.find((r) => r.id === id) || list?.[0]
  return (
    <>
      <Title first="Research" second="archive." tag="recordings / local SQLite">
        <select
          aria-label="Source filter"
          value={filter}
          onChange={(e) => choose(e.currentTarget.value)}
        >
          {['All', 'Simulation', 'Muse 2'].map((x) => (
            <option>{x}</option>
          ))}
        </select>
        <Link primary to="live" label="Open Live EEG" />
      </Title>
      <div class="panel split">
        <section>
          <small>// sessions · {list?.length ?? '…'}</small>
          {!list?.length ? (
            <Empty>
              {error
                ? 'Archive unavailable.'
                : !rows
                  ? 'Loading…'
                  : 'No recordings for this source.'}
              <Link to="live" label="Record a session" />
            </Empty>
          ) : (
            <div class="scroll">
              {list.map((r) => (
                <button
                  class={'row session ' + (row?.id === r.id ? 'selected' : '')}
                  onClick={() => pick(r.id)}
                >
                  <code>#{r.id}</code>
                  <div>
                    {r.source}
                    <small>{new Date(r.started).toLocaleString()}</small>
                  </div>
                  <span>
                    {fmt(r.n / 256)} <I name="ChevronRight" size={15} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
        <section>
          {row ? (
            <>
              <small>
                // session {row.id} · {row.status}
              </small>
              <h2>{row.source}</h2>
              <div class="row">
                Samples per channel <code>{row.n.toLocaleString()}</code>
              </div>
              <div class="row">
                Missing samples <code>{row.missing}</code>
              </div>
              <div class="row">
                Markers <code>{row.marks}</code>
              </div>
              <h3>Mean relative power</h3>
              {row.stats ? (
                <BandList values={row.stats} />
              ) : (
                <p>Record at least three seconds for band estimates.</p>
              )}
              <p class="note">
                Raw CSV includes channel voltages, sample times and event markers. Gaps retain their
                timing.
              </p>
              {row.status !== 'recording' ? (
                <a class="btn primary" download href={'/api/export/' + row.id}>
                  <I name="Download" />
                  Export CSV
                </a>
              ) : (
                <Link to="live" label="Return to recording" />
              )}
            </>
          ) : (
            <Empty>Select a recording to inspect its signal.</Empty>
          )}
        </section>
      </div>
    </>
  )
}
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ ⌫'
export function Communication() {
  const { s } = useLab()
  const [message, write] = useState(''),
    [letters, select] = useState(alphabet)
  const choices = [
    letters.slice(0, Math.ceil(letters.length / 2)),
    letters.slice(Math.ceil(letters.length / 2)),
  ]
  function choose(i: number) {
    const v = choices[i]
    if (v.length === 1) {
      write(v === '⌫' ? message.slice(0, -1) : message + v)
      select(alphabet)
    } else select(v)
  }
  const control = useHandsFree('speller', (_, i) => {
    const picked = choices[i]
    choose(i)
    if (picked.length === 1)
      return picked === '⌫'
        ? 'Backspace selected'
        : picked === ' '
          ? 'Space added'
          : picked + ' added'
    return 'Selected ' + picked.replace(' ', '␣').split('').join(' ')
  })
  const highlighted = control.active && !control.waiting ? control.group : null
  return (
    <>
      <Title first="Neural" second="communication." tag="two-choice speller">
        <Source />
      </Title>
      <div class="panel split">
        <section>
          <small>// message · this page only</small>
          <div class="message" aria-live="polite">
            {message || <span>Choose a group to begin…</span>}
          </div>
          <div class="choices">
            {choices.map((v, i) => (
              <button
                class={highlighted === i ? 'picked' : ''}
                onClick={() => {
                  control.stop('')
                  choose(i)
                }}
              >
                <small>{highlighted === i ? 'Hold closed' : 'Group ' + (i + 1)}</small>
                <strong>{v.replace(' ', '␣').split('').join(' ')}</strong>
              </button>
            ))}
          </div>
          <HandsFree control={control} />
          <div class="actions">
            <button
              class="btn"
              onClick={() => {
                select(alphabet)
                control.stop('')
              }}
            >
              <I name="RotateCcw" />
              Reset choice
            </button>
            <button
              class="btn"
              disabled={!message}
              onClick={() => {
                write(message.slice(0, -1))
                select(alphabet)
                control.stop('')
              }}
            >
              <I name="Undo2" />
              Backspace
            </button>
          </div>
          <p class="note">
            Choose the half containing your letter. Repeat until one character remains. ␣ adds a
            space and ⌫ removes a character. Nothing is sent.
          </p>
        </section>
        <section>
          <small>// assisted selection</small>
          <h2>
            Signal <em>control.</em>
          </h2>
          {!s.report ? (
            <Link to="models" label="Set up classifier" />
          ) : (
            <>
              <Prediction />
              <SimModes />
              <p class="note">
                The vote uses clean scores before smoothing. Ties or too few votes repeat the same
                group. Requires 70% test accuracy.
              </p>
            </>
          )}
        </section>
      </div>
    </>
  )
}
export function Assistant() {
  const { call } = useLab()
  const [query, type] = useState(''),
    [history, set] = useState<{ q: string; msg: string; link: string }[]>([])
  const busy = useRef(false)
  async function ask(q: string) {
    if (!q.trim() || busy.current) return
    busy.current = true
    const r = await call('ask', q.trim())
    busy.current = false
    if (r) {
      set([{ q, ...r }, ...history].slice(0, 12))
      type('')
    }
  }
  return (
    <>
      <Title first="Lab" second="assistant." tag="local retrieval / read only">
        <Source />
      </Title>
      <div class="panel split">
        <section>
          <small>// ask about your session</small>
          <h2>
            What do you want <em>to check?</em>
          </h2>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              ask(query)
            }}
          >
            <input
              value={query}
              aria-label="Question"
              placeholder="How is my signal?"
              maxLength={500}
              onInput={(e) => type(e.currentTarget.value)}
            />
            <button class="btn primary" disabled={!query.trim()} aria-label="Ask">
              <I name="Send" />
            </button>
          </form>
          <div aria-live="polite">
            {history.map((r) => (
              <article>
                <strong>{r.q}</strong>
                <p>{r.msg}</p>
                {r.link && <Link to={r.link} />}
              </article>
            ))}
          </div>
        </section>
        <section>
          <small>// suggested questions</small>
          {[
            'How is my signal quality?',
            'Which band is strongest?',
            'How do I calibrate?',
            'What is my model accuracy?',
            'How do I export a recording?',
            'What can you access?',
          ].map((q) => (
            <button class="row session" onClick={() => ask(q)}>
              {q}
              <I name="ArrowUpRight" />
            </button>
          ))}
          <p class="note">
            Local text matching uses your current lab summary and a small guide. It cannot run
            commands, change settings or send messages. Questions disappear when you leave this
            page.
          </p>
        </section>
      </div>
    </>
  )
}
export function Settings() {
  const { s, light, motion, toggleLight, toggleMotion, call } = useLab()
  return (
    <>
      <Title first="Lab" second="settings." tag="preferences / this computer" />
      <div class="panel split">
        <section>
          <small>// acquisition</small>
          <h2>
            Signal <em>source.</em>
          </h2>
          <div class="row">
            Current input <Source />
          </div>
          <SimModes />
          <div class="row">
            Sample rate <code>256 Hz</code>
          </div>
          <div class="row">
            Bandpass <code>1–45 Hz</code>
          </div>
          <p>
            {s.source === 'Simulation'
              ? 'Simulated signals are generated here on your computer. The alternating pattern shifts alpha and beta power over time.'
              : 'Switching to simulation disconnects the headset. Finish any active recording or trial first.'}
          </p>
          {s.source !== 'Simulation' ? (
            <button
              class="btn"
              disabled={!!s.rec || s.trial || !!s.busy}
              onClick={() => call('simulate')}
            >
              Switch to simulation
            </button>
          ) : (
            <Link to="connect" icon="Bluetooth" />
          )}
        </section>
        <section>
          <small>// interface</small>
          <h2>
            Display <em>options.</em>
          </h2>
          <div class="row">
            Color theme
            <button class="btn" onClick={toggleLight}>
              {light ? 'Use dark' : 'Use light'} <I name={light ? 'Moon' : 'Sun'} />
            </button>
          </div>
          <div class="row">
            Decorative motion
            <button class="btn" onClick={toggleMotion}>
              {motion ? 'Reduce motion' : 'Enable motion'}
            </button>
          </div>
          <p>
            Live traces keep updating until you pause the plot. Preferences stay in this browser.
          </p>
          <small>// storage & shutdown</small>
          <p class="note">
            Recordings and models are stored under %LOCALAPPDATA%\CORTEX-X\data. They are not
            encrypted by this app. CSV downloads may go to a synced folder. Use Stop CORTEX X on the
            Desktop to close the local service.
          </p>
        </section>
      </div>
    </>
  )
}
export function Profile() {
  const { s } = useLab(),
    { rows } = useSessions()
  const records = rows?.filter((r) => r.source === s.source)
  return (
    <>
      <Title first="Neural" second="profile." tag="current source / local">
        <Source />
      </Title>
      <div class="panel split">
        <section>
          <small>// profile summary</small>
          <h2>{s.source}</h2>
          <div class="row">
            Recorded sessions <code>{records?.length ?? '—'}</code>
          </div>
          <div class="row">
            Recorded time <code>{fmt((records?.reduce((n, r) => n + r.n, 0) || 0) / 256)}</code>
          </div>
          <div class="row">
            Calibration trials{' '}
            <code>
              {s.blocks} / {s.blocks > 4 ? 16 : 4}
            </code>
          </div>
          <div class="row">
            Last calibration <code>{s.updated ? new Date(s.updated).toLocaleString() : '—'}</code>
          </div>
          <div class="row">
            Classifier <code>{s.report ? modelNames[s.report.kind] : 'Untrained'}</code>
          </div>
          <p>
            Simulation and Muse data use separate profiles. The Muse profile is shared by all
            headsets on this Windows account. Recalibrate when users change.
          </p>
          <div class="actions">
            <Link to="research" />
            <Link to="calibration" />
          </div>
        </section>
        <section>
          <small>// current signal</small>
          <h2>
            Live <em>snapshot.</em>
          </h2>
          <BandList values={s.metrics?.bands} />
          <Prediction />
        </section>
      </div>
    </>
  )
}
