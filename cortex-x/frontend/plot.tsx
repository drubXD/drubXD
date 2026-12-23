import { useState, useRef, useEffect } from 'preact/hooks'
import {
  channels,
  names,
  ranges,
  useLab,
  live,
  I,
  Title,
  fmt,
  Empty,
  Source,
  Link,
  SimModes,
} from './core'

export function BandList({ values }: { values?: number[] }) {
  if (!values) return <Empty>Waiting for two seconds of EEG…</Empty>
  return (
    <div class="bands">
      {names.map((b, i) => (
        <div key={b}>
          <span>{b}</span>
          <small>{ranges[i]} Hz</small>
          <div class="track">
            <b style={{ width: values[i] + '%' }} />
          </div>
          <code>{values[i].toFixed(1)}%</code>
        </div>
      ))}
    </div>
  )
}

export function Scope({ compact = false }: { compact?: boolean }) {
  const { s, light, online } = useLab()
  const [view, set] = useState(0),
    [paused, pause] = useState(false),
    [gain, scale] = useState(50)
  const element = useRef<HTMLCanvasElement>(null)
  const data = useRef({ trace: live.trace, history: live.history })
  if (!paused) data.current = { trace: live.trace, history: live.history }
  useEffect(() => {
    pause(false)
  }, [s.serial])
  useEffect(() => {
    const canvas = element.current!,
      ctx = canvas.getContext('2d')!
    function draw() {
      const w = canvas.clientWidth,
        h = canvas.clientHeight,
        d = Math.min(2, Math.max(1.4, window.devicePixelRatio))
      if (!w || !h) return
      if (canvas.width !== Math.floor(w * d) || canvas.height !== Math.floor(h * d)) {
        canvas.width = w * d
        canvas.height = h * d
      }
      ctx.setTransform(d, 0, 0, d, 0, 0)
      ctx.clearRect(0, 0, w, h)
      const { trace, history } = data.current
      const left = 54,
        W = w - left - 18,
        H = h - 26
      const ink = light ? '#5e5952' : '#b7b2a9',
        accent = light ? '#087B83' : '#4ECDC4'
      ctx.font = '12px "IBM Plex Mono",monospace'
      ctx.lineWidth = 1
      ctx.strokeStyle = light ? '#d8d4cc' : '#302d2a'
      ctx.fillStyle = ink
      const ticks = view ? 6 : 4
      for (let i = 0; i <= ticks; i++) {
        const x = left + (W * i) / ticks
        ctx.beginPath()
        ctx.moveTo(x, 5)
        ctx.lineTo(x, H)
        ctx.stroke()
        ctx.fillText((i - ticks) * (view ? 5 : 1) + 's', x - 10, h - 4)
      }
      if (view === 0) {
        const row = H / 4
        channels.forEach((ch, k) => {
          const y = row * (k + 0.5)
          ctx.lineWidth = 0.7
          ctx.strokeStyle = light ? '#d8d4cc' : '#383531'
          ctx.setLineDash([3, 4])
          ctx.beginPath()
          ctx.moveTo(left, y)
          ctx.lineTo(left + W, y)
          ctx.stroke()
          ctx.setLineDash([])
          ctx.fillStyle = ink
          ctx.fillText(ch, 0, y + 4)
          ctx.save()
          ctx.beginPath()
          ctx.rect(left, k * row, W, row)
          ctx.clip()
          ctx.strokeStyle = k === 0 ? accent : light ? '#3d3933' : '#e6e0d4'
          ctx.lineWidth = compact ? 1.12 : 1.3
          ctx.beginPath()
          trace.forEach((v, i) => {
            const x = left + W * (1 - (trace.length - 1 - i) / 1024),
              p = y - (v[k] / gain) * row * 0.5
            if (i) ctx.lineTo(x, p)
            else ctx.moveTo(x, p)
          })
          ctx.stroke()
          ctx.restore()
        })
      } else {
        const last = history.at(-1)?.at ?? 0
        history.forEach(({ at, bins }, i) => {
          const width =
            (Math.min(80, at - (history[i - 1]?.at ?? at - 64), 7680 - last + at) * W) / 7680
          const right = left + W * (1 - (last - at) / 7680)
          bins.forEach((db, j) => {
            const p = Math.min(1, Math.max(0, (db + 25) / 50))
            ctx.fillStyle = 'hsl(' + (202 - 30 * p) + ' 85% ' + (5 + 86 * p) + '%)'
            ctx.fillRect(right - width, H * (1 - (j + 1) / 45), width + 0.45, H / 45 + 0.5)
          })
        })
        for (const hz of [1, 10, 20, 30, 40, 45]) {
          ctx.fillStyle = ink
          ctx.fillText(hz + ' Hz', 0, H * (1 - hz / 45) + 9)
        }
      }
    }
    draw()
    const resize = new ResizeObserver(draw)
    resize.observe(canvas)
    return () => resize.disconnect()
  }, [s.n, view, paused, light, gain, s.serial])
  return (
    <div class={'scope panel ' + (compact ? 'compact' : '')}>
      <div class="bar">
        <div class="tabs">
          {['Waveforms', 'Spectrogram'].map((label, i) => (
            <button class={view === i ? 'active' : ''} onClick={() => set(i)}>
              <I name={i ? 'ChartNoAxesColumn' : 'Activity'} size={17} />
              {label}
            </button>
          ))}
        </div>
        <div class="actions">
          <small class="hide">4 ch &nbsp; / &nbsp; 256 Hz</small>
          <button
            class="icon"
            aria-label={paused ? 'Resume plot' : 'Pause plot'}
            title={paused ? 'Resume plot' : 'Pause plot'}
            onClick={() => pause(!paused)}
          >
            <I name={paused ? 'Play' : 'Pause'} size={16} />
          </button>
          {compact && (
            <a class="icon" href="#live" aria-label="Open Live EEG" title="Open Live EEG">
              <I name="Maximize2" size={15} />
            </a>
          )}
        </div>
      </div>
      <div class="graph">
        <canvas
          ref={element}
          aria-label={
            view
              ? 'Rolling mean power spectrum across four channels'
              : 'Four filtered EEG waveforms over four seconds'
          }
        />
        {(!online || s.source === 'Disconnected') && <div class="mask">Waiting for a stream</div>}
      </div>
      <div class="foot">
        <Source />
        {paused && <small>Plot paused</small>}
        {view ? (
          <small>Mean PSD · −25 to +25 dB re 1 µV²/Hz</small>
        ) : (
          <label>
            1–45 Hz &nbsp;{' '}
            <select
              value={gain}
              aria-label="Amplitude range"
              onChange={(e) => scale(+e.currentTarget.value)}
            >
              {[25, 50, 100, 250, 500].map((x) => (
                <option value={x}>±{x} µV</option>
              ))}
            </select>
          </label>
        )}
      </div>
    </div>
  )
}

export function Record() {
  const { s, call, online, notify } = useLab()
  const [marker, choose] = useState('Event')
  return s.rec ? (
    <>
      <select
        aria-label="Marker label"
        value={marker}
        onChange={(e) => choose(e.currentTarget.value)}
      >
        {['Event', 'Blink', 'Eyes open', 'Eyes closed'].map((x) => (
          <option>{x}</option>
        ))}
      </select>
      <button
        class="btn"
        onClick={async () => {
          if (await call('mark', marker)) notify(marker + ' marked')
        }}
      >
        <I name="Flag" />
        Mark
      </button>
      <button
        class="btn primary"
        onClick={async () => {
          if (await call('stop')) notify('Saved in Research')
        }}
      >
        <I name="Square" size={14} />
        Stop & save · {fmt(s.recorded / 256)}
      </button>
    </>
  ) : (
    <button
      class="btn primary"
      disabled={!online || !!s.busy || s.source === 'Disconnected'}
      onClick={() => call('record')}
    >
      <span class="circle" />
      Record
    </button>
  )
}
export function LivePage() {
  const { s } = useLab()
  return (
    <>
      <Title first="Live" second="EEG." tag="signal laboratory">
        <Record />
      </Title>
      <Scope />
      <div class="twins">
        <section>
          <small>// relative power · last 2 s</small>
          <h2>
            Frequency <em>bands.</em>
          </h2>
          <BandList values={s.metrics?.bands} />
          <p class="note">
            Power across four channels, normalized over 1–45 Hz. Peak at {s.metrics?.peak ?? '—'}{' '}
            Hz.
          </p>
        </section>
        <section>
          <small>// amplitude check · {s.gaps} missing samples</small>
          <h2>
            Channel <em>quality.</em>
          </h2>
          {channels.map((c, i) => (
            <div class="row">
              <code>{c}</code>
              <span>{s.metrics?.rms[i] ?? '—'} µV RMS</span>
              <code>{s.metrics?.quality[i] ?? '—'}</code>
            </div>
          ))}
          <SimModes />
          <p class="note">
            The display is bandpass filtered. Recordings preserve raw samples. Pausing the plot
            keeps acquisition running.
          </p>
          <div class="actions">
            <Link to="calibration" />
            <Link to="research" />
          </div>
        </section>
      </div>
    </>
  )
}
