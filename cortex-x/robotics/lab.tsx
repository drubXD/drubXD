/** @jsxImportSource preact */
import { useRef, useEffect, useState } from 'preact/hooks'
import { Engine, Bodies, Composite, Body, Vector } from 'matter-js'
import { Title, Link, Source, I, useLab, SimModes } from '../frontend/core'
import { HandsFree, useHandsFree } from '../frontend/handsFree'
import { Prediction } from '../frontend/setup'

const walls = [
  [300, 5, 600, 10],
  [300, 395, 600, 10],
  [5, 200, 10, 400],
  [595, 200, 10, 400],
  [210, 103, 22, 195],
  [385, 297, 22, 195],
]
function Rover() {
  const { s } = useLab()
  const engine = useRef<Engine | null>(null),
    car = useRef<Body | null>(null)
  const [pose, show] = useState([75, 285, 0]),
    [path, trail] = useState('75,285')
  useEffect(() => {
    const world = Engine.create({ gravity: { x: 0, y: 0, scale: 0 } })
    engine.current = world
    car.current = Bodies.rectangle(75, 285, 48, 34, { frictionAir: 0.1, restitution: 0.06 })
    Composite.add(world.world, [
      ...walls.map(([x, y, w, h]) => Bodies.rectangle(x, y, w, h, { isStatic: true })),
      car.current,
    ])
    return () => {
      Composite.clear(world.world, false)
      Engine.clear(world)
    }
  }, [])
  function move(step: number, turn: number) {
    const rover = car.current!
    if (!turn && !step) {
      Body.setPosition(rover, { x: 75, y: 285 })
      Body.setAngle(rover, 0)
      trail('75,285')
    } else {
      Body.setAngularVelocity(rover, turn * 0.067)
      Body.setVelocity(rover, Vector.rotate({ x: step * 5, y: 0 }, rover.angle))
      for (let i = 0; i < 36; i++) Engine.update(engine.current!, 1000 / 60)
      trail((p) =>
        (p + ' ' + rover.position.x + ',' + rover.position.y).split(' ').slice(-150).join(' ')
      )
    }
    Body.setVelocity(rover, { x: 0, y: 0 })
    Body.setAngularVelocity(rover, 0)
    show([rover.position.x, rover.position.y, (rover.angle * 180) / Math.PI])
  }
  const [x, y, a] = pose,
    dist = Math.hypot(520 - x, 84 - y)
  const control = useHandsFree(
    'rover',
    (event) => {
      if (event === 'left') {
        move(0, -1)
        return 'Turned left'
      }
      move(1, 0)
      return 'Moved forward'
    },
    dist < 38
  )
  function manual(step: number, turn: number) {
    control.stop('')
    move(step, turn)
  }
  return (
    <div class="panel split">
      <section>
        <small>// obstacle course · 2D physics</small>
        <svg class="scene" viewBox="0 0 600 400" aria-label="Rover position and path">
          <defs>
            <pattern id="grid" width="25" height="25" patternUnits="userSpaceOnUse">
              <circle r="1.3" fill="var(--dim)" />
            </pattern>
          </defs>
          <rect width="600" height="400" fill="url(#grid)" />
          {walls.map(([x, y, w, h]) => (
            <rect x={x - w / 2} y={y - h / 2} width={w} height={h} fill="var(--line)" />
          ))}
          <circle cx="520" cy="84" r="38" stroke="var(--hot)" fill="none" stroke-dasharray="4 4" />
          <text x="520" y="89" text-anchor="middle">
            GOAL
          </text>
          <polyline points={path} fill="none" stroke="var(--hot)" stroke-width="2" />
          <g transform={'translate(' + x + ' ' + y + ') rotate(' + a + ')'}>
            <rect x="-24" y="-17" width="48" height="34" rx="5" fill="var(--button)" />
            <path d="M-4 -9L9 0L-4 9" stroke="black" fill="none" stroke-width="3" />
            {[-17, 12].map((x) =>
              [-20, 15].map((y) => <rect x={x} y={y} width="12" height="6" fill="var(--fg)" />)
            )}
          </g>
        </svg>
        <div class="row">
          {dist < 38 ? 'Goal reached' : Math.round(dist) + ' units to goal'}
          <button onClick={() => manual(0, 0)}>
            <I name="RotateCcw" size={15} />
            Reset
          </button>
        </div>
        <HandsFree control={control} />
      </section>
      <section>
        <small>// manual controls</small>
        <h2>
          Drive the <em>rover.</em>
        </h2>
        <p>
          Pass below the first wall and above the second. Each move advances the simulation by 0.6
          seconds.
        </p>
        <div class="drive">
          {(
            [
              ['Left', 'ArrowLeft', 0, -1],
              ['Forward', 'ArrowUp', 1, 0],
              ['Back', 'ArrowDown', -1, 0],
              ['Right', 'ArrowRight', 0, 1],
            ] as const
          ).map(([label, icon, n, a]) => (
            <button class="btn" onClick={() => manual(n, a)}>
              <I name={icon} size={16} />
              {label}
            </button>
          ))}
        </div>
        <h3>Signal control</h3>
        <Prediction />
        <SimModes />
        {s.report ? (
          <>
            <p class="note">
              The vote uses clean scores before smoothing. Ties or too few votes skip a step.
              Requires 70% test accuracy. Manual driving pauses signal control.
            </p>
          </>
        ) : (
          <Link to="models" label="Set up classifier" />
        )}
      </section>
    </div>
  )
}
function Arm() {
  const [goal, aim] = useState([395, 125]),
    [up, flip] = useState(true)
  const [x, y] = goal,
    dx = x - 300,
    dy = y - 300,
    r = Math.hypot(dx, dy),
    dist = Math.max(30, Math.min(280, r))
  const elbow = Math.acos((dist ** 2 - 155 ** 2 - 125 ** 2) / (2 * 155 * 125)) * (up ? 1 : -1)
  const shoulder =
    Math.atan2(dy, dx) - Math.atan2(125 * Math.sin(elbow), 155 + 125 * Math.cos(elbow))
  const u = 300 + 155 * Math.cos(shoulder),
    v = 300 + 155 * Math.sin(shoulder),
    a = u + 125 * Math.cos(shoulder + elbow),
    b = v + 125 * Math.sin(shoulder + elbow)
  return (
    <div class="panel split">
      <section>
        <small>// two-link planar arm</small>
        <svg
          class="scene arm"
          viewBox="-20 -10 640 600"
          role="img"
          aria-label="Planar arm, select a target"
          onClick={(e) => {
            const point = new DOMPoint(e.clientX, e.clientY).matrixTransform(
              e.currentTarget.getScreenCTM()!.inverse()
            )
            aim([point.x, point.y].map((t) => Math.max(0, Math.min(600, Math.round(t)))))
          }}
        >
          {[30, 155, 280].map((r) => (
            <circle
              cx="300"
              cy="300"
              r={r}
              fill="none"
              stroke="var(--line)"
              stroke-dasharray="5 6"
              stroke-width="2"
            />
          ))}
          <path
            d={'M300 300L' + u + ' ' + v + 'L' + a + ' ' + b}
            stroke="var(--fg)"
            stroke-width="19"
            fill="none"
            stroke-linejoin="round"
          />
          {[
            [300, 300],
            [u, v],
            [a, b],
          ].map(([cx, cy]) => (
            <circle cx={cx} cy={cy} r="15" fill="var(--bg)" stroke="var(--hot)" stroke-width="5" />
          ))}
          <circle cx={x} cy={y} r="7" fill="var(--button)" />
        </svg>
      </section>
      <section>
        <small>// inverse kinematics</small>
        <h2>
          Reach a <em>target.</em>
        </h2>
        <p>
          Select any point or drag the sliders. The two links reach between 30 and 280 units from
          the base.
        </p>
        {goal.map((val, i) => (
          <label class="row">
            {i ? 'Y' : 'X'}
            <input
              type="range"
              min="0"
              max="600"
              value={val}
              onInput={(e) => aim(goal.map((t, j) => (i === j ? +e.currentTarget.value : t)))}
            />
            <code>{val}</code>
          </label>
        ))}
        <div class="row">
          Shoulder <code>{Math.round((shoulder * 180) / Math.PI)}°</code>
        </div>
        <div class="row">
          Elbow <code>{Math.round((elbow * 180) / Math.PI)}°</code>
        </div>
        <p>
          {Math.abs(r - dist) < 0.01
            ? 'Target reached'
            : 'Outside reach · ' + Math.round(Math.abs(r - dist)) + ' units away'}
        </p>
        <button class="btn" onClick={() => flip(!up)}>
          Reverse elbow
        </button>
      </section>
    </div>
  )
}
export function Robotics() {
  const [arm, choose] = useState(false)
  return (
    <>
      <Title first="Robotics" second="lab." tag="simulation only / no hardware">
        <Source />
      </Title>
      <div class="actions modes">
        <button class={'btn ' + (!arm ? 'primary' : '')} onClick={() => choose(false)}>
          Rover
        </button>
        <button class={'btn ' + (arm ? 'primary' : '')} onClick={() => choose(true)}>
          Robot arm
        </button>
      </div>
      {arm ? <Arm /> : <Rover />}
    </>
  )
}
