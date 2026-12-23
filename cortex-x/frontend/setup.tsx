import { MovementResults } from './movement'
import { useState, useRef, useEffect } from 'preact/hooks'
import { Guided, Comparison, RestoreProfile } from './guided'
import { Title, modelNames, I, Source, Link, channels, sites, useLab, pct, SimModes } from './core'
import { Record } from './plot'

function Head() {
  const { s } = useLab(),
    [selected, pick] = useState(1)
  return (
    <div class="head pixel">
      <svg viewBox="0 0 300 290" aria-label="Electrode positions from above">
        <g fill="none" stroke="currentColor" stroke-width="1.35">
          <ellipse cx="150" cy="151" rx="98" ry="118" />
          <path d="M133 35L150 15L167 35 M53 128 Q29 109 36 170 T55 188 M247 128 Q271 109 264 170 T245 188" />
          <path stroke-dasharray="3 5" opacity=".45" d="M150 33V269M52 151H248" />
          <path stroke="var(--hot)" stroke-width="5" d="M54 180Q38 40 150 40T246 180" />
        </g>
        {[
          [54, 179],
          [92, 55],
          [208, 55],
          [246, 179],
        ].map(([x, y], i) => (
          <g class="sensor" onClick={() => pick(i)}>
            <circle cx={x} cy={y} r="10" fill="var(--bg)" stroke="var(--hot)" stroke-width="2" />
            <circle cx={x} cy={y} r="5" fill={selected === i ? 'var(--hot)' : 'var(--fg)'} />
            <text x={x + (i < 2 ? 22 : -22)} y={y + 4} text-anchor={i < 2 ? 'start' : 'end'}>
              {channels[i]}
            </text>
          </g>
        ))}
        <text x="150" y="135" text-anchor="middle">
          front ↑
        </text>
      </svg>
      <div class="tabs">
        {channels.map((c, i) => (
          <button class={selected === i ? 'active' : ''} onClick={() => pick(i)}>
            {c}
          </button>
        ))}
      </div>
      <p>
        {sites[selected]}
        {s.source === 'Muse 2' ? ' · ' + (s.metrics?.quality[selected] || 'Checking…') : ''}
      </p>
    </div>
  )
}
type Device = { name: string; id: string; rssi: number }
export function Connect() {
  const { s, call, online } = useLab()
  const [step, next] = useState(s.source === 'Muse 2' ? 3 : 0)
  const [results, list] = useState<Device[] | null>(null),
    [waiting, wait] = useState('')
  async function scan() {
    wait('Scanning for six seconds…')
    list(null)
    const r = await call('scan')
    list(r?.devices ?? null)
    wait('')
  }
  async function connect(id: string) {
    wait('Connecting and checking all four channels…')
    const r = await call('connect', id)
    wait('')
    if (r?.source === 'Muse 2') next(3)
  }
  const active = s.source === 'Muse 2'
  const blocked = !!s.busy || !!waiting || !online || !!s.rec || s.trial
  return (
    <>
      <Title first="Connect" second="Muse 2." tag="headset guide">
        <Source />
      </Title>
      <div class="panel split wizard">
        <section>
          <div class="steps">
            {['Power', 'Fit', 'Discover', 'Verify'].map((x, i) => (
              <button
                disabled={!!waiting || (i === 3 && !active)}
                class={step === i ? 'selected' : ''}
                onClick={() => next(i)}
              >
                0{i + 1} {x}
              </button>
            ))}
          </div>
          {step === 0 && (
            <>
              <h2>
                Charge and <em>power on.</em>
              </h2>
              <p>
                Plug the supplied cable into the headset and a 5 V USB charger. Disconnect the cable
                before wearing or connecting the band.
              </p>
              <p>
                Press the small button beside the charging port once. Moving blue lights mean the
                band is looking for a connection. Press again to check the charge. Three lights mean
                full.
              </p>
            </>
          )}
          {step === 1 && (
            <>
              <h2>
                Fit the <em>headband.</em>
              </h2>
              <p>
                Extend both arms gently. Center the strip halfway between your eyebrows and
                hairline. Rest the rubber sensors behind your ears, like glasses.
              </p>
              <p>
                Move hair away from all sensors. Shorten both sides equally until the band feels
                snug. Select a sensor on the diagram to check its position.
              </p>
            </>
          )}
          {step === 2 && (
            <>
              <h2>
                Find your <em>headset.</em>
              </h2>
              <p>
                Open Windows Settings → Bluetooth & devices. Turn on Bluetooth. Return here to
                connect. Close Muse and other EEG apps on your phone and computer.
              </p>
              <p>
                Keep the band nearby. If Windows asks for Bluetooth access, approve it for this
                connection.
              </p>
              {active ? (
                <Link to="live" />
              ) : (
                <>
                  <button
                    class={'btn primary ' + (waiting ? 'spin' : '')}
                    disabled={blocked}
                    onClick={scan}
                  >
                    <I name={waiting ? 'LoaderCircle' : 'Bluetooth'} />
                    {waiting ? 'Please wait' : results ? 'Scan again' : 'Scan for Muse 2'}
                  </button>
                  <p role="status">
                    {waiting ||
                      (results?.length === 0
                        ? 'No Muse found nearby. Check that the blue lights are moving, close other Muse apps and scan again.'
                        : results
                          ? 'Choose your Muse 2. Nearby Muse models can use similar names.'
                          : '')}
                  </p>
                  {results?.map((d) => (
                    <div class="row">
                      <span>
                        {d.name} · {d.rssi} dBm
                      </span>
                      <button class="btn" disabled={blocked} onClick={() => connect(d.id)}>
                        Connect
                      </button>
                    </div>
                  ))}
                  {(s.rec || s.trial) && <p>Finish your recording or trial before scanning.</p>}
                </>
              )}
            </>
          )}
          {step === 3 && active && (
            <>
              <h2>
                Check the <em>signal.</em>
              </h2>
              <p>
                {s.name} is transmitting four channels. Look for stable readings while sitting
                still. If a channel stays flat or noisy, clear hair, clean and dry the contact area,
                and reseat the band.
              </p>
              {channels.map((c, i) => (
                <div class="row">
                  <code>{c}</code>
                  <span>{s.metrics?.rms[i] ?? '—'} µV RMS</span>
                  <code>{s.metrics?.quality[i] || 'Checking…'}</code>
                </div>
              ))}
              <p>
                Press Record, sit quietly for 20 seconds and choose Stop & save. Find the file in
                Research. Next, start Calibration.
              </p>
              <div class="actions">
                <Record />
                <Link to="calibration" />
              </div>
            </>
          )}
          {step === 3 && !active && (
            <button class="btn" onClick={() => next(2)}>
              Reconnect
            </button>
          )}
          {step < 2 && (
            <button class="btn primary" onClick={() => next(step + 1)}>
              {step === 0 ? 'Fit my headset' : 'Find my Muse'} <I name="ArrowRight" />
            </button>
          )}
          {active && (
            <p>
              <button
                disabled={blocked}
                onClick={async () => {
                  if (await call('simulate')) next(0)
                }}
              >
                Disconnect and resume simulation <I name="ArrowRight" />
              </button>
            </p>
          )}
          <details>
            <summary>Troubleshooting</summary>
            <p>
              Unplug the headset. Close other Bluetooth apps, switch the band off and back on, then
              scan again. If needed, switch Bluetooth off for 30 seconds and retry. Only complete
              four-channel packets count as a connection. The signal check estimates amplitude, not
              impedance.
            </p>
            <a
              href="https://choosemuse.com/pages/starter-guide-muse-2"
              target="_blank"
              rel="noreferrer"
            >
              Muse 2 starter guide <I name="ArrowUpRight" />
            </a>
          </details>
        </section>
        <section>
          <Head />
        </section>
      </div>
    </>
  )
}

function cue(audio: AudioContext) {
  const osc = audio.createOscillator(),
    volume = audio.createGain()
  osc.connect(volume)
  volume.connect(audio.destination)
  volume.gain.value = 0.07
  osc.frequency.value = 530
  volume.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 0.5)
  osc.start()
  osc.stop(audio.currentTime + 0.55)
}
export function Calibration() {
  const [quick, setQuick] = useState(false)
  const { s } = useLab()
  if (s.guide?.active || (!quick && !s.trial)) return <Guided quick={() => setQuick(true)} />
  return (
    <>
      {!s.trial && (
        <button class="quick-link" onClick={() => setQuick(false)}>
          <I name="ArrowLeft" size={14} /> Guided calibration
        </button>
      )}
      <Quick />
    </>
  )
}
function Quick() {
  const { s, call, online } = useLab()
  const [reset, confirm] = useState(false)
  const audio = useRef<AudioContext | null>(null),
    previous = useRef(s.trial)
  useEffect(() => {
    if (previous.current && !s.trial && audio.current) cue(audio.current)
    previous.current = s.trial
  }, [s.trial])
  useEffect(
    () => () => {
      audio.current?.close()
    },
    []
  )
  async function sound() {
    try {
      audio.current ??= new AudioContext()
      await audio.current.resume()
      cue(audio.current)
    } catch {}
  }
  const done = s.blocks >= 4,
    closed = !!(s.blocks % 2)
  if (s.blocks > 4)
    return (
      <section class="panel">
        <h2>Guided model active</h2>
        <p>Start a new guided session or review the active model.</p>
        <Link to="models" />
      </section>
    )
  return (
    <>
      <Title first="Calibration" second="studio." tag="training data / open vs closed">
        <Source />
      </Title>
      <div class="panel split">
        <section class="trial pixel">
          <small>// {done ? 'complete' : 'trial 0' + (s.blocks + 1) + ' of 04'}</small>
          <h2>{done ? 'Data ready.' : closed ? 'Eyes closed.' : 'Eyes open.'}</h2>
          {!done ? (
            <>
              <div class="clock">
                {(12 - s.elapsed).toFixed(1)}
                <small> sec</small>
              </div>
              <div class="track">
                <b style={{ width: pct(s.elapsed / 12) }} />
              </div>
              <p>
                {s.trial
                  ? s.elapsed < 2
                    ? 'Settle into position…'
                    : closed
                      ? 'Keep your eyes closed until the tone.'
                      : 'Look at the center of the screen.'
                  : closed
                    ? 'Press Start and gently close your eyes for 12 seconds. A second tone marks the end.'
                    : 'Sit still and look straight ahead. Relax your jaw and blink naturally.'}
              </p>
              {s.trial ? (
                <button class="btn" onClick={() => call('cancel')}>
                  Cancel trial
                </button>
              ) : (
                <div class="actions">
                  <button
                    class="btn primary"
                    disabled={!online || !!s.busy || s.source === 'Disconnected'}
                    onClick={async () => {
                      await sound()
                      await call('trial')
                    }}
                  >
                    <I name="Play" />
                    Start trial
                  </button>
                  <button class="btn" onClick={sound}>
                    <I name="Volume2" />
                    Test tone
                  </button>
                </div>
              )}
            </>
          ) : (
            <Link to="models" primary label="Train a model" />
          )}
        </section>
        <section>
          <small>// {s.source} profile</small>
          <h2>
            Four short <em>trials.</em>
          </h2>
          {['Eyes open', 'Eyes closed', 'Eyes open', 'Eyes closed'].map((x, i) => (
            <div class="row">
              <small>0{i + 1}</small>
              <span>{x}</span>
              <code>
                {i < s.blocks
                  ? 'Saved'
                  : i === s.blocks
                    ? s.trial
                      ? 'Running'
                      : 'Next'
                    : '12 sec'}
              </code>
            </div>
          ))}
          <p class="note">
            {s.source === 'Simulation'
              ? 'The simulator follows each cue automatically. You can leave your eyes open.'
              : 'Keep this tab open. Check that you can hear the test tone before closing your eyes.'}{' '}
            Each trial excludes two settling seconds and keeps five 2-second windows.
          </p>
          {s.blocks > 0 &&
            !s.trial &&
            (reset ? (
              <>
                <p>
                  Replace this source’s calibration and active model? Recordings will stay in
                  Research.
                </p>
                <div class="actions">
                  <button class="btn" onClick={() => confirm(false)}>
                    Keep
                  </button>
                  <button
                    class="btn primary"
                    onClick={() => {
                      call('reset')
                      confirm(false)
                    }}
                  >
                    Replace
                  </button>
                </div>
              </>
            ) : (
              <button onClick={() => confirm(true)}>
                <I name="RotateCcw" size={15} />
                New calibration
              </button>
            ))}
        </section>
      </div>
    </>
  )
}
export function Prediction() {
  const { s, online } = useLab()
  const f = s.feedback
  const enabled = online && !!s.report && !s.trial
  const p = enabled ? s.prob : null
  const signal = enabled && f?.stage === 'signal'
  const latest = enabled && !signal ? f?.latest : null
  const trend = enabled ? f?.trend : null
  const stage = !online
    ? 'Offline'
    : s.trial
      ? 'Calibrating'
      : !s.report
        ? 'No model'
        : signal
          ? 'Signal paused'
          : p != null
            ? p >= 0.5
              ? 'Closed'
              : 'Open'
            : trend
              ? 'Leaning ' + trend.toLowerCase()
              : f?.stage === 'changing'
                ? 'Changing'
                : f?.stage === 'weak'
                  ? 'Uncertain'
                  : f?.stage === 'warming'
                    ? 'Warming up'
                    : 'Waiting'
  const recent = f?.recent || {}
  const total = Object.values(recent).reduce((a, b) => a + b, 0)
  const note = !enabled
    ? !online
      ? 'Waiting for the lab.'
      : s.trial
        ? 'Live decisions pause during calibration.'
        : 'Train or activate a model for this source.'
    : signal
      ? s.reason + ' · Waiting for clean data.'
      : p !== null
        ? 'Several recent scores agree.'
        : trend
          ? 'Tentative trend only. Assisted controls wait for a confirmed decision.'
          : f?.stage === 'warming'
            ? 'Collecting clean scores · ' + f.count + ' of 3'
            : s.reason || 'Waiting for two seconds of signal.'
  return (
    <>
      <div class="row">
        <span>Live prediction</span>
        <code>{stage}</code>
      </div>
      {enabled && (
        <div class="score-readout">
          <div class="row">
            <span>Latest 2 s · closed</span>
            <code>{latest == null ? '—' : pct(latest)}</code>
          </div>
          <div class="track score-meter">
            {latest != null && <b style={{ width: pct(latest) }} />}
          </div>
          <div class="row">
            <span>Smoothed · closed</span>
            <code>{signal || f?.mean == null ? '—' : pct(f.mean)}</code>
          </div>
        </div>
      )}
      <p class="note">{note}</p>
      {enabled && total > 0 && (
        <details class="decision-stats">
          <summary>
            Recent decisions · {recent.decided || 0} / {total}
          </summary>
          <p class="note">
            Last {total} checks, up to 30 seconds. Scores are model estimates. Low scores favor open
            eyes.
          </p>
          {Object.entries({
            decided: 'Decisions',
            signal: 'Signal rejected',
            warming: 'Warming up',
            changing: 'Changing direction',
            weak: 'Too close to call',
          }).map(([key, label]) => (
            <div class="row" key={key}>
              <span>{label}</span>
              <code>{recent[key] || 0}</code>
            </div>
          ))}
        </details>
      )}
    </>
  )
}
export function Models() {
  const { s, call } = useLab(),
    r = s.report
  const [kind, choose] = useState((s.blocks === 4 && r?.kind) || 'logistic')
  useEffect(() => choose((s.blocks === 4 && r?.kind) || 'logistic'), [s.serial, r?.kind, s.blocks])
  const g = s.guide
  const compared = g && g.winner && g.results[g.winner]
  return (
    <>
      <Title first="Machine" second="learning." tag="classification / two conditions">
        <Source />
      </Title>
      <div class="split panel">
        <section>
          <small>// training pipeline</small>
          {r && (
            <div class="current-model">
              <span>Active model</span>
              <strong>
                {modelNames[r.kind]} · {s.blocks === 4 ? 'Quick' : 'Guided'}
              </strong>
            </div>
          )}
          <h2>
            Eyes open <em>or closed?</em>
          </h2>
          {compared && s.blocks === 4 && r && (
            <p>Your quick model is active. Choose a saved guided model below without retraining.</p>
          )}
          {s.blocks > 4 ? (
            <>
              <p>
                {r?.kind === 'movement'
                  ? 'Movement calibration uses four activities. Eight fresh rounds compare the models.'
                  : 'The standard guided session uses 16 training rounds and eight separate test rounds.'}
              </p>
              <Link to="calibration" label="View guided session" />
            </>
          ) : (
            <>
              <p>
                Compare classifiers using 20 log band-power features per window. The first trial
                pair trains the model. The second pair tests it. The live model then fits all four
                trials.
              </p>
              <div class="row">
                <span>Calibration trials</span>
                <code>{s.blocks} / 4</code>
              </div>
              <div class="row">
                Classifier
                <select
                  aria-label="Classifier"
                  value={kind}
                  onChange={(e) => choose(e.currentTarget.value)}
                >
                  <option value="logistic">Logistic regression</option>
                  <option value="bayes">Gaussian naive Bayes</option>
                </select>
              </div>
              <p class="note">
                Training replaces the active model for {s.source}. Results from 10 test windows are
                exploratory.
              </p>
              {s.blocks === 4 ? (
                <button class="btn primary" disabled={s.trial} onClick={() => call('train', kind)}>
                  <I name="Cpu" />
                  Train & evaluate
                </button>
              ) : (
                <Link primary to="calibration" label="Collect trials" />
              )}
            </>
          )}
          {r && (
            <>
              <div class="row">
                Balanced accuracy <code>{(100 * r.score).toFixed(1)}%</code>
              </div>
              <p class="note">
                {s.blocks > 4
                  ? 'Fresh test before smoothing. The live display may abstain.'
                  : 'Quick calibration. Ten test windows before smoothing.'}
              </p>
              <table>
                <thead>
                  <tr>
                    <th>Actual ↓</th>
                    <th>Pred. open</th>
                    <th>Pred. closed</th>
                  </tr>
                </thead>
                <tbody>
                  {r.matrix.map((row, i) => (
                    <tr>
                      <td>{i ? 'Closed' : 'Open'}</td>
                      {row.map((n) => (
                        <td>{n}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
          {s.blocks === 4 && (
            <p>
              <Link
                to="calibration"
                label={compared ? 'View guided session' : 'Try guided calibration'}
              />
            </p>
          )}
          {!compared && <RestoreProfile key={s.serial} />}
        </section>
        <section>
          <small>// inference</small>
          <h2>
            Live <em>scores.</em>
          </h2>
          <Prediction />
          <SimModes />
          <p>
            {s.source === 'Simulation'
              ? 'Simulated patterns are intentionally distinct. Their accuracy cannot predict headset performance.'
              : 'Eye movements, muscle noise and sensor fit can influence this classifier.'}
          </p>
          <div class="actions">
            <Link to="communication" />
            <Link to="robotics" />
          </div>
        </section>
      </div>
      {g?.movement && !g.active && <MovementResults m={g.movement} />}
      {compared && g && !g.active && <Comparison g={g} models key={s.serial + String(g.updated)} />}
    </>
  )
}
