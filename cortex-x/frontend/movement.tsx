import { useState, useEffect, useRef } from 'preact/hooks'
import { I, Link, Title, Source, MovementState, useLab, modelNames, pct, channels } from './core'

const labels: Record<string, string> = {
  focus: 'Look at the dot',
  read: 'Read silently',
  glance: 'Alternate between dots',
  shut: 'Close your eyes',
}
const passages = [
  'The first ferry of the day slipped past the pier. A flock of gulls followed it across the bay until the boat reached the open water and the birds turned back toward the shore.',
  'On Saturday mornings the market fills the square. A baker stacks loaves on a wooden table while a florist trims the stems of yellow flowers and sets them in a row of blue buckets.',
  'The old footpath follows a stream through the woods. A small bridge leads across the water to a clearing where sunlight filters through the branches and falls on the stones.',
  'In the corner of the workshop, a radio plays quietly. A clockmaker leans over a tray of tiny wheels, lifts one with a pair of tweezers and sets it carefully into place.',
  'A little bookstore stood at the end of the street. Its front window held a map of the city and a collection of travel journals with sketches of mountains on their covers.',
  'By late afternoon the wind had dropped. Two people on the shore folded their sails and pulled their boats onto the sand as the last patches of light moved across the lake.',
]
export function MovementResults({ m }: { m: MovementState }) {
  const { s, online, call, notify } = useLab()
  const [choice, choose] = useState('')
  const locked = !online || !!s.rec || !!s.busy || s.trial
  const reports = Object.values(m.results)
  if (!reports.length) return null
  return (
    <section class="panel comparison">
      <small>// Fresh test · 8 rounds</small>
      <h2>
        Reading <em>&amp; eye movement</em>
      </h2>
      <p>
        All models saw the same 40 checks. Each activity has 10 checks. The active model stays in
        place until you switch.
      </p>
      {m.results.hybrid && (
        <p class="note">
          Hybrid 50/50 averages Relative power and Ear alpha before applying the same movement
          filter and decision rules as Relative power. The hybrid is for comparison only.
        </p>
      )}
      <div class="score-scroll">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>Correct / 40</th>
              <th>False closed</th>
              <th>False open</th>
              <th>Withheld</th>
              <th>Coverage</th>
              <th>Raw balanced</th>
            </tr>
          </thead>
          <tbody>
            {reports.map((r) => (
              <tr class={s.report?.kind === r.kind ? 'chosen' : ''}>
                <td>{modelNames[r.kind]}</td>
                <td>{r.correct}</td>
                <td>{r.falseClosed} / 30</td>
                <td>{r.missed} / 10</td>
                <td>{r.total - r.issued}</td>
                <td>{pct(r.issued / r.total)}</td>
                <td>{r.score == null ? '—' : pct(r.score)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="note">
        Raw balanced accuracy uses the same {40 - reports[0].skipped} usable windows before movement
        checks and smoothing. Coverage includes all scheduled checks. A withheld call counts toward
        neither error column.
      </p>
      <div class="score-scroll">
        <table>
          <thead>
            <tr>
              <th>Activity</th>
              {reports.map((r) => (
                <th>{modelNames[r.kind]} · open / closed / withheld</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Object.keys(labels).map((k) => (
              <tr>
                <td>{labels[k]}</td>
                {reports.map((r) => (
                  <td>{r.byCue[k].join(' / ')}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p>
        Active model · {s.report ? modelNames[s.report.kind] : 'None'}. A separate copy of Relative
        power is saved.
      </p>
      <div class="actions">
        {reports
          .filter((r) => r.kind !== 'hybrid' && s.report?.kind !== r.kind)
          .map((r) => (
            <button
              class="btn"
              disabled={locked || (r.kind === 'movement' && !r.eligible)}
              onClick={async () => {
                if (choice !== r.kind) {
                  choose(r.kind)
                  return
                }
                if (await call('use-movement', r.kind))
                  notify('Active model · ' + modelNames[r.kind])
                choose('')
              }}
            >
              {choice === r.kind
                ? 'Confirm switch to '
                : r.kind === 'regularized'
                  ? 'Restore '
                  : 'Use '}
              {modelNames[r.kind]}
            </button>
          ))}
        {choice && (
          <button class="btn" onClick={() => choose('')}>
            Cancel
          </button>
        )}
      </div>
      {!m.results.movement.eligible && (
        <p class="note">
          Too few usable decisions across the four activities. Try another fresh test.
        </p>
      )}
    </section>
  )
}

export function MovementStudio({ m, back }: { m: MovementState; back: () => void }) {
  const { s, online, call } = useLab()
  const [confirm, ask] = useState(false)
  const g = s.guide!
  const target = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (m.active) target.current?.scrollIntoView({ block: 'center' })
  }, [m.active])
  const done = !!m.results.movement
  const testing = m.active ? m.testing : m.training === 16
  const n = testing ? m.trials : m.training
  const locked = !online || !!s.rec || !!s.busy || s.trial || g.audio || s.source === 'Disconnected'
  const cue = m.cue
  return (
    <>
      <Title first="Movement" second="calibration." tag="four activities / open vs closed">
        <Source />
      </Title>
      <div class="panel split guided" ref={target}>
        <section class="trial pixel">
          <small>
            {m.active
              ? (testing ? 'Test' : 'Training') +
                ' · ' +
                Math.min(n + 1, testing ? 8 : 16) +
                ' / ' +
                (testing ? 8 : 16)
              : done
                ? 'Comparison complete'
                : testing
                  ? 'Part 02 / Separate test'
                  : 'Part 01 / Personal training'}
          </small>
          {m.active ? (
            <>
              <h2 aria-live="polite">
                {g.phase === 'pausing'
                  ? 'Pausing…'
                  : cue
                    ? labels[cue]
                    : g.phase === 'scoring'
                      ? 'Saving…'
                      : 'Get ready'}
              </h2>
              <div class="movement-prompt">
                {cue === 'read' ? (
                  <p>{passages[m.reading]}</p>
                ) : cue === 'focus' || cue === 'glance' ? (
                  <div class="movement-dots">
                    <i />
                    {cue === 'glance' && <i />}
                  </div>
                ) : (
                  <p>
                    {cue === 'shut'
                      ? 'Stay gently closed until the next spoken cue.'
                      : 'Listen for the next instruction.'}
                  </p>
                )}
              </div>
              <p>
                {cue === 'glance'
                  ? 'Shift your gaze about once a second.'
                  : cue === 'read'
                    ? 'Repeat the passage if you finish.'
                    : 'Keep your head still and jaw relaxed.'}
              </p>
              <button class="btn" onClick={() => call('pause-guide')}>
                Pause session
              </button>
            </>
          ) : (
            <>
              <h2>
                {done
                  ? 'Results ready'
                  : testing
                    ? 'Take a break'
                    : n
                      ? 'Welcome back'
                      : 'Follow the voice'}
              </h2>
              <p>
                {done
                  ? 'Run a fresh test to compare Relative power, Hybrid 50/50 and Movement aware using your saved training.'
                  : testing
                    ? 'Training is saved. Follow eight fresh cues for about two minutes. All models use the same test.'
                    : 'Follow 16 cues for about four minutes. Focus on one dot, read silently, alternate between two dots or close your eyes. Keep going until the next cue.'}
              </p>
              {confirm ? (
                <>
                  <p>Archive the current movement session and start over?</p>
                  <div class="actions">
                    <button class="btn" onClick={() => ask(false)}>
                      Cancel
                    </button>
                    <button
                      class="btn"
                      disabled={locked}
                      onClick={() => {
                        ask(false)
                        call('movement', 'new')
                      }}
                    >
                      Start over
                    </button>
                  </div>
                </>
              ) : (
                <div class="actions">
                  <button
                    class="btn primary"
                    disabled={locked || (!m.saved && !m.available)}
                    onClick={() => call('movement', done ? 'retest' : 'start')}
                  >
                    <I name="Play" />
                    {done
                      ? 'Run fresh test'
                      : testing
                        ? n
                          ? 'Resume test'
                          : 'Start fresh test'
                        : n
                          ? 'Resume training'
                          : 'Start movement calibration'}
                  </button>
                  <button class="btn" disabled={locked} onClick={() => call('voice')}>
                    <I name="Volume2" /> Test voice
                  </button>
                </div>
              )}
              <p class="note">
                {m.note ||
                  (!m.saved && !m.available
                    ? 'Activate guided Relative power to start.'
                    : 'Keep this tab visible with sound on. Pause any time. Completed rounds save locally.')}
              </p>
              {m.saved && m.available && !confirm && (
                <button class="quick-link" disabled={locked} onClick={() => ask(true)}>
                  New movement session
                </button>
              )}
            </>
          )}
        </section>
        <section>
          <small>// personal model</small>
          <h2>
            Session <em>progress</em>
          </h2>
          {(
            [
              ['Training', m.training, 16],
              ['Fresh test', m.trials, 8],
            ] as const
          ).map(([title, count, total]) => (
            <div class="guide-step">
              <div class="row">
                <span>{title}</span>
                <code>
                  {count} / {total}
                </code>
              </div>
              <div class="segments">
                {Array.from({ length: total }, (_, i) => (
                  <i class={i < count ? 'filled' : ''} />
                ))}
              </div>
            </div>
          ))}
          <div class="row">
            Active model <code>{s.report ? modelNames[s.report.kind] : 'None'}</code>
          </div>
          <div class="row">
            Relative power <code>{m.saved ? 'Backup saved' : 'Saved at start'}</code>
          </div>
          <div class="sensors">
            {channels.map((ch, i) => (
              <span>
                <b class={'dot ' + (s.metrics?.quality[i] === 'stable' ? '' : 'off')} />
                {ch}
              </span>
            ))}
          </div>
          <p class="note">
            {!online ? 'Reconnecting…' : s.artifact || 'All four channels pass the current checks.'}
          </p>
          {!m.active && (
            <div class="actions">
              <button class="quick-link" onClick={back}>
                Standard calibration
              </button>
              <Link to="models" label="Live scores" />
            </div>
          )}
        </section>
      </div>
      {done && !m.active && <MovementResults m={m} />}
    </>
  )
}
