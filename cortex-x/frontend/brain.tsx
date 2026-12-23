import { useEffect, useRef, useState } from 'preact/hooks'
import {
  WebGLRenderer,
  Scene,
  OrthographicCamera,
  BufferGeometry,
  BufferAttribute,
  Mesh,
  ShaderMaterial,
  Vector3,
  DoubleSide,
} from 'three'
import { channels, sites, useLab, Title, I } from './core'
import { BandList } from './plot'

let cache: Promise<ArrayBuffer>
const markers = [
  [-62, -12, 27],
  [-43, 14, -64],
  [43, 14, -64],
  [62, -12, 27],
]
const vertexShader = `
attribute float sulc;
varying vec3 norm;
varying float depth;
void main(){
 norm=normalMatrix*normal;
 depth=sulc;
 gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
const fragmentShader = `
varying vec3 norm;
varying float depth;
uniform float day;
uniform float pixel;
void main(){
 vec3 n=normalize(norm);
 if(n.z<0.) n=-n;
 float diffuse=max(dot(n,normalize(vec3(-.45,.75,.61))),0.);
 float shade=clamp(.18+.73*diffuse-.29*depth,0.,1.);
 float edge=pow(1.-abs(n.z),3.);
 vec2 p=gl_FragCoord.xy/pixel;
 vec2 uv=mat2(.906,.423,-.423,.906)*p;
 float dots=length(fract(uv/3.0)-.5);
 float ink=1.-smoothstep(-.08,.08,dots-.63*pow(shade,.7));
 float hatch=.5+.5*cos(uv.y*2.1);
 float f=clamp(.53*ink+(.32+.15*hatch)*shade+.34*edge,0.,1.);
 vec3 paper=mix(vec3(.063,.059,.055),vec3(.955,.94,.89),day);
 vec3 tone=mix(vec3(1.,.971,.909),vec3(.09,.08,.075),day);
 gl_FragColor=vec4(mix(paper,tone,f),1.);
}`

export function Cortex({
  large = false,
  onPick,
}: {
  large?: boolean
  onPick?: (i: number) => void
}) {
  const box = useRef<HTMLDivElement>(null),
    layer = useRef<HTMLDivElement>(null)
  const [error, fail] = useState(''),
    [ready, loaded] = useState(false)
  const { light, motion, s } = useLab()
  const angle = useRef({ x: 0.29, y: 1.13 }),
    drag = useRef<{ x: number; y: number } | null>(null)
  const prefs = useRef({ light, motion })
  prefs.current = { light, motion }
  useEffect(() => {
    const host = box.current!,
      area = layer.current!
    const c = document.createElement('canvas')
    area.appendChild(c)
    let disposed = false,
      frame = 0,
      destroy = () => {}
    ;(cache ??= fetch('/cortex.bin').then((r) => r.arrayBuffer()))
      .then((buf) => {
        if (disposed) return
        const n = new Uint32Array(buf, 0, 1)[0],
          xyz = new Float32Array(buf, 4, n * 3)
        const geometry = new BufferGeometry()
        geometry.setAttribute('position', new BufferAttribute(xyz, 3))
        geometry.setIndex(
          new BufferAttribute(
            new Uint16Array(buf, 4 + n * 12, (buf.byteLength - 4 - n * 16) / 2),
            1
          )
        )
        geometry.setAttribute(
          'sulc',
          new BufferAttribute(new Float32Array(buf, buf.byteLength - n * 4, n), 1)
        )
        geometry.computeVertexNormals()
        const mat = new ShaderMaterial({
          vertexShader,
          fragmentShader,
          side: DoubleSide,
          uniforms: { day: { value: 0 }, pixel: { value: 1 } },
        })
        const mesh = new Mesh(geometry, mat)
        const scene = new Scene()
        scene.add(mesh)
        const camera = new OrthographicCamera(-120, 120, 100, -100, 0.1, 1000)
        camera.position.z = 350
        const gl = c.getContext('webgl2', { alpha: true, antialias: true })
        const gpu = gl
          ? new WebGLRenderer({ canvas: c, context: gl, antialias: true, alpha: true })
          : null
        const ctx = !gpu ? c.getContext('2d') : null
        const pts = ctx
          ? Array.from({ length: n }, (_, i) => new Vector3().fromArray(xyz, i * 3))
          : []
        let last = 0,
          prev = '',
          w = 0,
          h = 0
        const render = (t: number) => {
          frame = requestAnimationFrame(render)
          if (document.hidden || t - last < (drag.current ? 16 : 42)) return
          last = t
          const { motion, light } = prefs.current
          const yaw =
            angle.current.y + (motion && !drag.current ? 0.075 * Math.sin(t * 0.00045) : 0)
          const key = [
            yaw.toFixed(4),
            angle.current.x,
            host.clientWidth,
            host.clientHeight,
            light,
          ].join()
          if (prev === key || !host.clientWidth) return
          prev = key
          w = host.clientWidth
          h = host.clientHeight
          const zoom = Math.min(w / (large ? 218 : 223), h / (large ? 195 : 176))
          const dpr = Math.min(2, Math.max(1.5, window.devicePixelRatio))
          mesh.rotation.set(angle.current.x, yaw, -0.05, 'XYZ')
          mesh.updateMatrixWorld()
          if (gpu) {
            if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
              gpu.setPixelRatio(dpr)
              gpu.setSize(w, h, false)
            }
            camera.right = -(camera.left = -w / zoom / 2)
            camera.top = -(camera.bottom = -h / zoom / 2)
            camera.updateProjectionMatrix()
            mat.uniforms.day.value = +light
            mat.uniforms.pixel.value = dpr
            gpu.render(scene, camera)
          } else if (ctx) {
            c.width = w * dpr
            c.height = h * dpr
            ctx.scale(dpr, dpr)
            ctx.fillStyle = light ? '#161513' : '#f6eee3'
            for (const point of pts) {
              const v = point.clone().applyMatrix4(mesh.matrixWorld)
              if (v.z < 0) continue
              ctx.globalAlpha = Math.min(1, 0.1 + v.z / 72)
              ctx.fillRect(
                w / 2 + v.x * zoom,
                h / 2 - v.y * zoom,
                Math.max(1.35, zoom * 0.92),
                Math.max(1.35, zoom * 0.92)
              )
            }
          }
          markers.forEach((point, i) => {
            const v = new Vector3(...point).applyMatrix4(mesh.matrixWorld)
            const el = host.querySelectorAll<HTMLElement>('.pin')[i]
            el.style.left = w / 2 + v.x * zoom + 'px'
            el.style.top = h / 2 - v.y * zoom + 'px'
            el.style.visibility = v.z < -5 ? 'hidden' : 'visible'
            el.dataset.side = v.x > 0 ? 'right' : 'left'
          })
          loaded(true)
        }
        frame = requestAnimationFrame(render)
        destroy = () => {
          geometry.dispose()
          mat.dispose()
          gpu?.dispose()
          gpu?.forceContextLoss()
        }
      })
      .catch(() => fail('Surface unavailable. Reload to try again.'))
    return () => {
      disposed = true
      cancelAnimationFrame(frame)
      destroy()
      c.remove()
    }
  }, [])
  const rotate = (x: number, y: number) => {
    angle.current.y += x
    angle.current.x = Math.max(-1.5, Math.min(1.5, angle.current.x + y))
  }
  return (
    <div class={'cortex ' + (large ? 'large' : '')} ref={box}>
      <div
        class="render"
        ref={layer}
        role="img"
        aria-label="Rotatable reference cortex. Use arrow keys to rotate."
        tabIndex={0}
        onPointerDown={(e) => {
          drag.current = { x: e.clientX, y: e.clientY }
          e.currentTarget.setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (drag.current) {
            rotate((e.clientX - drag.current.x) * 0.009, (e.clientY - drag.current.y) * 0.009)
            drag.current = { x: e.clientX, y: e.clientY }
          }
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onKeyDown={(e) => {
          if (e.key.startsWith('Arrow')) {
            e.preventDefault()
            rotate(
              e.key === 'ArrowLeft' ? -0.18 : e.key === 'ArrowRight' ? 0.18 : 0,
              e.key === 'ArrowUp' ? -0.18 : e.key === 'ArrowDown' ? 0.18 : 0
            )
          }
        }}
      />
      {!ready && <small>{error || 'Rendering cortex…'}</small>}
      {channels.map((c, i) => (
        <button
          key={c}
          class="pin"
          title={sites[i] + ' · ' + (s.metrics?.rms[i] ?? '—') + ' µV RMS'}
          aria-label={c + ' ' + sites[i]}
          onClick={() => (onPick ? onPick(i) : (location.hash = 'brain'))}
          style={{ '--size': Math.min(32, 14 + (s.metrics?.rms[i] || 0) * 0.5) + 'px' }}
        >
          <span>{c}</span>
        </button>
      ))}
      <div class="dragHint">
        <I name="Move3d" size={15} /> drag to rotate
      </div>
      <button
        class="reset icon"
        title="Reset orientation"
        aria-label="Reset orientation"
        onClick={() => (angle.current = { x: 0.29, y: 1.13 })}
      >
        <I name="RotateCcw" size={16} />
      </button>
    </div>
  )
}
export function BrainPage() {
  const [i, pick] = useState(1)
  const { s } = useLab()
  return (
    <>
      <Title first="Brain" second="view." tag="reference anatomy / fsaverage5" />
      <div class="panel split">
        <div class="pixel">
          <Cortex large onPick={pick} />
        </div>
        <section>
          <small>// sensor projection</small>
          <div class="tabs">
            {channels.map((c, j) => (
              <button class={i === j ? 'active' : ''} onClick={() => pick(j)}>
                {c}
              </button>
            ))}
          </div>
          <h2>{sites[i]}</h2>
          <p>
            {s.metrics?.rms[i] ?? '—'} µV RMS · {s.metrics?.quality[i] || 'Waiting'}
          </p>
          <BandList values={s.metrics?.perChannel[i]} />
          <p class="note">
            Markers show approximate scalp positions on a template. Ring size follows filtered RMS.
            Four channels cannot localize activity inside the brain.
          </p>
        </section>
      </div>
    </>
  )
}
