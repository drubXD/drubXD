import test from 'node:test'
import assert from 'node:assert/strict'
import { EyeControl } from '../frontend/eyeControl.ts'

// The same history reaches the UI repeatedly. Only new half-second estimates count.
function stream(mode = 'rover', start = 0) {
  const control = new EyeControl(mode, 0, start)
  let time = 0
  const history = [[start, 0.99]]
  const run = (values) => {
    const events = []
    for (const p of values) {
      for (let t = 0; t < 5; t++) {
        time += 100
        const n = start + Math.floor(time * 0.256)
        if (t === 4 && p !== null) history.push([n, p])
        const event = control.tick(time, n, history.slice(-14))
        if (event) events.push([time, event])
      }
    }
    return events
  }
  return { run, control }
}
const open = 0.48,
  closed = 0.52
const repeat = (p, n = 10) => Array(n).fill(p)
test('six votes win even when the last four scores disagree, in both directions', () => {
  const { run, control } = stream('rover', 3482)
  assert.deepEqual(run([...repeat(closed, 6), ...repeat(open, 4)]), [[5000, 'left']])
  assert.equal(control.lastResult, '4 open · 6 closed')
  assert.deepEqual(run([...repeat(open, 6), ...repeat(closed, 4)]), [[10000, 'forward']])
  assert.equal(control.lastResult, '6 open · 4 closed')
  assert.equal(control.closed + control.open, 0)
})
test('ties, invalid scores, missing data and fewer than three votes skip', () => {
  const { run, control } = stream()
  assert.deepEqual(run([...repeat(open, 5), ...repeat(closed, 5)]), [[5000, 'skip']])
  assert.deepEqual(run([0.5, 0.5, NaN, -0.1, 1.2, null, null, closed, closed, null]), [
    [10000, 'skip'],
  ])
  assert.equal(control.lastResult, '0 open · 2 closed')
  assert.deepEqual(run(repeat(null)), [[15000, 'skip']])
  assert.deepEqual(run([closed, null, null, open, ...repeat(null, 5), closed]), [[20000, 'left']])
})
test('speller advances and selects by majority then waits for a new opening', () => {
  const { run, control } = stream('speller')
  assert.deepEqual(run(repeat(closed)), [])
  assert.deepEqual(run([open, null, open, open]), [[7000, 'ready']])
  assert.deepEqual(run([...repeat(open, 7), ...repeat(closed, 3)]), [[12000, 'advance']])
  assert.equal(control.group, 1)
  assert.deepEqual(run(repeat(null)), [[17000, 'skip']])
  assert.equal(control.group, 1)
  assert.deepEqual(run([...repeat(closed, 7), ...repeat(open, 3)]), [[22000, 'select']])
  assert.equal(control.group, 0)
  assert.deepEqual(run(repeat(closed, 20)), [])
  assert.equal(control.waiting, true)
  assert.deepEqual(run([open, open]), [[33000, 'ready']])
})
test('a burst across an interval boundary never borrows the next vote', () => {
  const c = new EyeControl('rover', 0, 120)
  for (let i = 1; i <= 4; i++)
    assert.equal(
      c.tick(i * 960, 120 + i * 246, [
        [128, open],
        [256, closed],
        [384, open],
      ]),
      null
    )
  const batch = [
    [1280, closed],
    [1408, closed],
  ]
  assert.equal(c.tick(4700, 1320, batch), null)
  assert.equal(c.tick(5100, 1428, batch), 'skip')
  assert.equal(c.lastResult, '2 open · 2 closed')
  c.tick(5150, 1428, batch)
  assert.equal(c.closed, 1)
})
test('stream stalling, rollback and timer suspension stop the session', () => {
  for (const mode of ['rover', 'speller']) {
    const c = new EyeControl(mode, 0, 0)
    for (let t = 100; t <= 1000; t += 100) assert.equal(c.tick(t, 0, []), null)
    assert.equal(c.tick(1100, 0, []), 'stop')
    assert.equal(new EyeControl(mode, 0, 100).tick(100, 20, []), 'stop')
    assert.equal(new EyeControl(mode, 0, 0).tick(5100, 1300, []), 'stop')
  }
})
