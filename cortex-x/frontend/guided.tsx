import { MovementStudio } from './movement'
import { useState } from 'preact/hooks'
import { Title, I, Source, Link, channels, useLab, pct, modelNames, GuideState } from './core'

export function RestoreProfile() {
  const { s, online, call, notify } = useLab()
  const [confirm, ask] = useState(false)
  const backup = s.guide?.backupKind
  const name = backup ? modelNames[backup] : 'untrained profile'
  if (!s.guide?.backup) return null
  return confirm ? (
    <div>
      <p>Switch to {name}? The current profile will become the backup.</p>
      <div class="actions">
        <button class="btn" onClick={() => ask(false)}>
          Cancel
        </button>
        <button
          class="btn"
          disabled={!online || s.trial || !!s.rec || !!s.busy}
          onClick={async () => {
            ask(false)
            if (await call('restore')) notify('Restored ' + name)
          }}
        >
          Restore {name}
        </button>
      </div>
    </div>
  ) : (
    <button
      class="quick-link"
      disabled={!online || s.trial || !!s.rec || !!s.busy}
      onClick={() => ask(true)}
    >
      Restore {name} from backup
    </button>
  )
}

export function Comparison({ g, models = false }: { g: GuideState; models?: boolean }) {
  const { call, s, online, notify } = useLab()
  const [selection, select] = useState('')
  const selected = g.results[selection]
    ? selection
    : g.installed && s.report?.kind && g.results[s.report.kind]
      ? s.report.kind
      : g.winner
  const live = s.report?.kind
  const attached = g.installed && live === selected
  if (!g.winner || !g.results[g.winner]) return null
  const winner = g.results[g.winner]
  const choice = g.results[selected || g.winner]
  const percent = (n: number) => (n * 100).toFixed(1) + '%'
  const blocked = !online || !!s.rec || s.trial || !!s.busy
  return (
    <section class="panel comparison">
      <small>// Independent test · 8 rounds</small>
      <h2>
        Same cues, <em>three models.</em>
      </h2>
      <p>
        Training selected <strong>{modelNames[g.winner]}</strong> before the test. All models saw
        the same {winner.n} clean windows. {winner.skipped} of 48 windows were excluded.
      </p>
      <div class="current-model">
        <span>Active model</span>
        <strong>
          {live ? modelNames[live] : 'None'}
          {live && !g.installed
            ? s.blocks === 4
              ? ' · Quick calibration'
              : ' · Previous session'
            : ''}
        </strong>
      </div>
      <div class="score-scroll">
        <table>
          <thead>
            <tr>
              <th>Model</th>
              <th>Training CV</th>
              <th>Test</th>
              <th>Coverage</th>
              <th>Correct calls</th>
              <th>Uncertain</th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(g.results).map(([kind, r]) => (
              <tr key={kind} class={kind === selected ? 'chosen' : ''}>
                <td>
                  {modelNames[kind]} {g.installed && live === kind ? '· Active' : ''}
                </td>
                <td>{percent(g.cv[kind])}</td>
                <td>{r.score == null ? '—' : percent(r.score)}</td>
                <td>{r.n ? pct(r.issued / r.n) : '—'}</td>
                <td>
                  {r.correct} / {r.issued}
                </td>
                <td>
                  {r.uncertain} / {r.n}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p class="note">
        Training CV checks four held-out rounds at a time. Test shows balanced accuracy before
        smoothing. Coverage is the share of clean windows with a decision. Correct calls exclude all
        uncertain windows, including warm-up.
      </p>
      <div class="actions">
        <select
          aria-label="Guided model"
          value={selected || g.winner}
          disabled={blocked}
          onChange={(e) => select(e.currentTarget.value)}
        >
          {Object.keys(g.results).map((k) => (
            <option value={k}>{modelNames[k]}</option>
          ))}
        </select>
        {attached ? (
          models ? (
            <span>Active now</span>
          ) : (
            <Link to="models" primary label="View active model" />
          )
        ) : (
          <button
            class="btn primary"
            disabled={blocked || !choice.eligible}
            onClick={async () => {
              if (await call('use-guide', choice.kind))
                notify('Active model · ' + modelNames[choice.kind])
            }}
          >
            Use {modelNames[choice.kind]}
          </button>
        )}
        {!models && (
          <button class="btn" disabled={blocked} onClick={() => call('guide', 'retest')}>
            Run fresh test
          </button>
        )}
      </div>
      {choice.breakdown && Object.keys(choice.breakdown).length > 0 && (
        <p class="note">
          Withheld for {modelNames[choice.kind]} · {choice.breakdown.warming || 0} warming up ·{' '}
          {choice.breakdown.changing || 0} changing · {choice.breakdown.weak || 0} weak
        </p>
      )}
      {!choice.eligible ? (
        <p class="note">
          Too few decisions in one or both conditions. Check contact and repeat the test.
        </p>
      ) : (
        !attached && (
          <p class="note">
            Switching saves the current profile as your backup.{' '}
            {choice.kind !== g.winner
              ? 'Test this choice on new cues to get an independent result.'
              : 'The training choice was made before the test.'}
          </p>
        )
      )}
      <RestoreProfile key={String(live) + s.serial} />
    </section>
  )
}

export function Guided({ quick }: { quick: () => void }) {
  const { s, online, call } = useLab()
  const [confirm, setConfirm] = useState(false)
  const [personal, showPersonal] = useState<boolean | null>(null)
  const g = s.guide
  if (!g) return <section>Waiting for the calibration service…</section>
  const m = g.movement
  if (m && (m.active || (!g.active && (personal ?? (m.saved || m.available)))))
    return <MovementStudio m={m} back={() => showPersonal(false)} />
  const testing = g.training === 16,
    done = !!g.winner && !!g.results[g.winner],
    n = testing ? g.testing : g.training,
    total = testing ? 8 : 16
  const blocked =
    !online || !!s.rec || !!s.busy || s.source === 'Disconnected' || g.active || g.audio
  const bad = s.artifact || (!s.metrics ? 'Waiting for signal' : '')
  const voice = () => call('voice')
  const cue =
    g.target === null
      ? g.phase === 'scoring'
        ? 'Scoring…'
        : g.phase === 'pausing'
          ? 'Pausing…'
          : 'Get ready'
      : g.target
        ? 'Eyes closed'
        : 'Eyes open'
  const btn = done
    ? 'New guided session'
    : testing
      ? n
        ? 'Resume test'
        : 'Start fresh test'
      : n
        ? 'Resume calibration'
        : s.source === 'Simulation'
          ? 'Practice in simulation'
          : 'Start guided calibration'
  const start = () => {
    if (done && !confirm) {
      setConfirm(true)
      return
    }
    setConfirm(false)
    call('guide', done ? 'new' : 'start')
  }
  const skipped = Object.values(g.reasons).reduce((a, b) => a + b, 0)
  return (
    <>
      <Title first="Calibration" second="studio." tag="guided session / open vs closed">
        <Source />
      </Title>
      <div class="panel split guided">
        <section class="trial pixel">
          <small>
            {g.active
              ? g.phase === 'scoring'
                ? 'Saving results'
                : (testing ? 'Test' : 'Training') + ' · ' + Math.min(total, n + 1) + ' / ' + total
              : done
                ? 'Complete'
                : testing
                  ? 'Part 02 / Fresh test'
                  : 'Part 01 / Guided training'}
          </small>
          <h2 aria-live="polite">
            {g.active
              ? cue
              : done
                ? 'Results ready'
                : testing
                  ? 'Take a break'
                  : n
                    ? 'Welcome back'
                    : 'Follow the voice'}
          </h2>
          {g.active ? (
            <>
              <div class="fixation" aria-hidden="true">
                <i />
              </div>
              <p>
                {g.phase === 'scoring'
                  ? 'Comparing models…'
                  : g.phase === 'starting'
                    ? 'Listen for the next instruction.'
                    : g.elapsed < 2
                      ? 'Settle into position…'
                      : testing
                        ? 'Hold until the next cue.'
                        : g.accepted + ' of 6 clean windows'}
              </p>
              <div class="track">
                <b style={{ width: pct(Math.min(1, testing ? g.elapsed / 14 : g.accepted / 6)) }} />
              </div>
              <button
                class="btn"
                disabled={g.phase === 'pausing' || g.phase === 'scoring'}
                onClick={() => call('pause-guide')}
              >
                <I name="Pause" /> Pause session
              </button>
            </>
          ) : (
            <>
              <p>
                {confirm
                  ? 'Archive this comparison and begin new training? Your active model stays in place.'
                  : done
                    ? 'See the comparison below. Your active model changes only when you choose to use a result.'
                    : testing
                      ? 'Your training data is saved. When ready, follow eight new cues for about two minutes.'
                      : 'Follow 16 spoken cues, about four to five minutes. Look at the center dot or close your eyes gently. Keep holding each cue until the next one.'}
              </p>
              <div class="actions">
                {s.source === 'Simulation' && !confirm && (
                  <Link to="connect" primary label="Connect Muse 2" />
                )}
                <button
                  class={
                    'btn ' + ((done && !confirm) || s.source === 'Simulation' ? '' : 'primary')
                  }
                  disabled={blocked}
                  onClick={start}
                >
                  <I name="Play" />
                  {confirm ? 'Start over' : btn}
                </button>
                {confirm ? (
                  <button class="btn" onClick={() => setConfirm(false)}>
                    Keep results
                  </button>
                ) : (
                  <button class="btn" disabled={blocked} onClick={voice}>
                    <I name="Volume2" /> Test voice
                  </button>
                )}
              </div>
              <p class="note">
                {s.source === 'Simulation'
                  ? 'Simulation uses generated data. Connect your headset to train your personal model.'
                  : s.source === 'Disconnected'
                    ? 'Connect your Muse to continue.'
                    : s.rec
                      ? 'Stop recording before you begin.'
                      : 'Check your speakers first. Cues can repeat. Completed rounds save locally.'}
              </p>
              {s.source === 'Disconnected' && <Link to="connect" />}
            </>
          )}
          {g.message && (
            <div class="guide-message" role="status">
              {g.message}
            </div>
          )}
        </section>
        <section>
          {!g.active && m && (
            <div class="actions">
              <button class="btn" onClick={() => showPersonal(true)}>
                Movement calibration
              </button>
            </div>
          )}
          <small>// session progress</small>
          <h2>
            Training <em>&amp; test</em>
          </h2>
          {[
            [g.training, 16, 'Training'],
            [g.testing, 8, 'Fresh test'],
          ].map(([count, max, name]) => (
            <div class="guide-step" key={name}>
              <div class="row">
                <span>{name}</span>
                <code>
                  {count} / {max}
                </code>
              </div>
              <div class="segments">
                {Array.from({ length: Number(max) }, (_, i) => (
                  <i class={i < Number(count) ? 'filled' : ''} />
                ))}
              </div>
            </div>
          ))}
          <div class="row">
            <span>Clean training data</span>
            <code>{g.training * 12} / 192 s</code>
          </div>
          <div class="row">
            <span>Skipped windows</span>
            <code>{skipped}</code>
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
            {bad || 'All four channels pass the current checks.'}{' '}
            {testing
              ? 'The test is separate from training.'
              : 'Each round allows two seconds to settle. Movement can extend training.'}
          </p>
          {skipped > 0 && (
            <details>
              <summary>Why windows were skipped</summary>
              {Object.entries(g.reasons).map(([r, v]) => (
                <div class="row">
                  {r}
                  <code>{v}</code>
                </div>
              ))}
            </details>
          )}
          {!g.active && !done && (
            <button class="quick-link" onClick={quick}>
              Quick calibration <I name="ArrowRight" size={14} />
            </button>
          )}
        </section>
      </div>
      {done && !g.active && <Comparison g={g} key={s.serial + String(g.updated)} />}
    </>
  )
}
