import { Edges, OrbitControls, useGLTF } from "@react-three/drei"
import { Canvas, useFrame, useThree } from "@react-three/fiber"
import { useQueryClient } from "@tanstack/react-query"
import { ScanSearchIcon } from "lucide-react"
import { Suspense, useEffect, useMemo, useRef, useState } from "react"
import { CanvasTexture, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, type Color } from "three"
import { StatusBadge } from "@/components/status"
import { buttonVariants } from "@/components/ui/button"
import { API_BASE } from "@/lib/api"
import { ago, words } from "@/lib/format"
import { tokenColor } from "@/lib/three-colors"
import type { Booth, FeedItem, InvestigationSummary } from "@/lib/types"
import { cn } from "@/lib/utils"
import { prefersReducedMotion } from "@/lib/webgl"

// The plant floor in 3D: three paint lines, each a conveyor running through its three
// booths. A booth is coloured by its state (DESIGN.md: colour only means state), rings
// pulse out of it when a step of one of its investigations arrives on the plant feed,
// and clicking it opens its telemetry, its recent investigations and the close-up. Car
// bodies (a CC BY model pack) ride the conveyors as illustrative traffic, not line data.

type Props = {
  booths: Booth[]
  investigations: InvestigationSummary[]
  activeRuns: number
  feed: FeedItem[]
  selected: string | null
  onSelect: (id: string | null) => void
  className?: string
}

export type BoothState = "running" | "waiting" | "failed" | "ok" | "idle"

const STATE_TOKEN: Record<BoothState, string> = {
  running: "--st-run",
  waiting: "--st-wait",
  failed: "--st-fail",
  ok: "--st-ok",
  idle: "--st-idle",
}
const STATE_TEXT: Record<BoothState, string> = {
  running: "Investigation running",
  waiting: "Needs review",
  failed: "Last run failed",
  ok: "Last run done",
  idle: "No investigations",
}

/**
 * Running beats waiting beats the latest finished run's outcome. An investigation left
 * `processing` by an API restart is not running (known gap until Phase 13), so "running"
 * also needs the API to report active runs.
 */
export function boothState(booth: Booth, investigations: InvestigationSummary[], activeRuns: number): BoothState {
  const mine = investigations.filter((i) => i.booth_id === booth.booth_id)
  if (activeRuns > 0 && mine.some((i) => i.status === "processing")) return "running"
  if (booth.awaiting_approval > 0) return "waiting"
  const latest = mine.find((i) => i.status !== "processing") // the API lists newest first
  if (!latest) return "idle"
  return latest.status === "failed" ? "failed" : "ok"
}

// World layout (metres, roughly): lines run along x, 7 m apart; booths 6 m apart.
const BOOTH = { w: 4.2, h: 2.4, d: 3.0 }
const PITCH_X = 6
const PITCH_Z = 7
const PULSE_S = 1.4
// Traffic: the car pack prepared by scripts/models/prepare.mjs (each body a node, front
// toward +x, centred, its lowest point at y = 0), scaled so the longest fits in a booth.
const CARS_URL = `${import.meta.env.BASE_URL}models/cars.glb`
const CAR_SCALE = 0.66
const CAR_SPEED = 0.5 // m/s, sped up so the flow reads (a real line moves about 0.06 m/s)
const CONVEYOR_TOP = 0.1
// Each conveyor runs this far past its outer booths, so cars are seen entering and leaving
// (between booths there is only 1.8 m of open conveyor).
const QUEUE = 3.5
const conveyorLength = (count: number) => count * PITCH_X + 2 + 2 * QUEUE

export default function PlantFloor3D({ booths, investigations, activeRuns, feed, selected, onSelect, className }: Props) {
  const reduced = useMemo(() => prefersReducedMotion(), [])
  const qc = useQueryClient()

  const lines = useMemo(() => {
    const m = new Map<string, Booth[]>()
    for (const b of booths) m.set(b.production_line, [...(m.get(b.production_line) ?? []), b])
    return [...m.entries()]
  }, [booths])

  const place = useMemo(() => {
    const m = new Map<string, { x: number; z: number }>()
    lines.forEach(([, list], li) =>
      list.forEach((b, bi) => m.set(b.booth_id, { x: (bi - (list.length - 1) / 2) * PITCH_X, z: (li - (lines.length - 1) / 2) * PITCH_Z })),
    )
    return m
  }, [lines])

  // Feed items name an investigation; the investigations list says which booth it is at.
  // An unknown id is a run that just started: refetch the list so its booth is found.
  const boothOf = useMemo(() => new Map(investigations.map((i) => [i.investigation_id, i.booth_id])), [investigations])
  const pulses = useRef(new Map<string, number>()) // booth id -> pulse start (performance.now ms)
  const seen = useRef(new Set<string>())
  const [lastPulse, setLastPulse] = useState(0)
  const primed = useRef(false)
  useEffect(() => {
    // Items already in the feed when the floor opens are history, not news: no pulse.
    if (!primed.current) {
      if (!investigations.length) return
      primed.current = true
      for (const item of feed) seen.current.add(`${item.investigation_id}:${item.seq}`)
    }
    let missing = false
    let pulsed = false
    let started = false
    for (const item of feed) {
      const key = `${item.investigation_id}:${item.seq}`
      const booth = boothOf.get(item.investigation_id)
      if (!booth) {
        missing = true
        continue
      }
      if (seen.current.has(key)) continue
      seen.current.add(key)
      pulses.current.set(booth, performance.now())
      pulsed = true
      if (item.kind === "run_started") started = true
    }
    if (missing || started) qc.invalidateQueries({ queryKey: ["investigations"] })
    if (started) qc.invalidateQueries({ queryKey: ["stats"] })
    if (pulsed) setLastPulse(performance.now())
  }, [feed, boothOf, investigations.length, qc])

  const states = useMemo(
    () => new Map(booths.map((b) => [b.booth_id, boothState(b, investigations, activeRuns)])),
    [booths, investigations, activeRuns],
  )
  const bg = tokenColor("--background")
  const sel = booths.find((b) => b.booth_id === selected) ?? null

  return (
    <div data-tone="dark" className={cn("relative text-foreground panel overflow-hidden", className)}>
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        shadows
        camera={{ position: [-7, 21, 24], fov: 36 }}
        onPointerMissed={() => onSelect(null)}
        aria-hidden
      >
        <color attach="background" args={[bg]} />
        <fog attach="fog" args={[bg, 30, 60]} />
        <ambientLight intensity={0.5} />
        <directionalLight
          position={[8, 18, 10]}
          intensity={1.7}
          castShadow
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-16}
          shadow-camera-right={16}
          shadow-camera-top={16}
          shadow-camera-bottom={-16}
        />
        <Ticker animate={!reduced} lastPulse={lastPulse} />
        <Floor />
        {lines.map(([line, list], li) => (
          <PaintLine key={line} name={line} z={(li - (lines.length - 1) / 2) * PITCH_Z} count={list.length} />
        ))}
        <Suspense fallback={null}>
          <Traffic lines={lines.map(([, list], li) => ({ z: (li - (lines.length - 1) / 2) * PITCH_Z, count: list.length }))} reduced={reduced} />
        </Suspense>
        {booths.map((b) => {
          const p = place.get(b.booth_id)
          if (!p) return null
          return (
            <BoothBox
              key={b.booth_id}
              booth={b}
              x={p.x}
              z={p.z}
              state={states.get(b.booth_id) ?? "idle"}
              selected={selected === b.booth_id}
              reduced={reduced}
              pulses={pulses}
              onClick={() => onSelect(selected === b.booth_id ? null : b.booth_id)}
            />
          )
        })}
        <OrbitControls makeDefault target={[-1.5, 0, 0.5]} maxPolarAngle={Math.PI / 2.25} minDistance={8} maxDistance={45} enableDamping={!reduced} />
      </Canvas>

      {/* Keyboard and screen-reader route to the same selection as clicking a booth. */}
      <ul className="sr-only">
        {booths.map((b) => (
          <li key={b.booth_id}>
            <button type="button" aria-pressed={selected === b.booth_id} onClick={() => onSelect(selected === b.booth_id ? null : b.booth_id)}>
              {b.booth_id}, {b.production_line}, {STATE_TEXT[states.get(b.booth_id) ?? "idle"]}
            </button>
          </li>
        ))}
      </ul>

      <Legend />
      {sel && <BoothPanel booth={sel} state={states.get(sel.booth_id) ?? "idle"} investigations={investigations} />}
      <p className="pointer-events-none absolute bottom-2 left-3 hidden text-xs text-muted-foreground sm:block">
        Drag to orbit, scroll to zoom, right-drag to pan. Click a booth.
      </p>
    </div>
  )
}

/**
 * Car bodies riding each line's conveyor through its booths, one per booth pitch, entering
 * and leaving at the conveyor's ends. With reduced motion they stand still.
 */
function Traffic({ lines, reduced }: { lines: { z: number; count: number }[]; reduced: boolean }) {
  const { scene } = useGLTF(CARS_URL, false)
  const cars = useMemo(() => {
    const paint = new MeshStandardMaterial({ color: tokenColor("--muted-foreground"), roughness: 0.45, metalness: 0.2 })
    const types = scene.children
    return lines.flatMap(({ z, count }, li) => {
      const span = conveyorLength(count)
      const n = Math.round(span / PITCH_X)
      return Array.from({ length: n }, (_, ci) => {
        // Wrap the model's node in a group and move the group: the node carries the
        // mesh's dequantisation transform (KHR_mesh_quantization), which must stay as is.
        const group = new Group()
        const body = types[(li * 4 + ci * 3) % types.length].clone()
        body.traverse((o) => {
          if (o instanceof Mesh) {
            o.material = paint
            o.castShadow = true
          }
        })
        group.add(body)
        group.position.set(0, CONVEYOR_TOP, z)
        const car = { group, span, start: (ci * span) / n }
        pose(car, 0)
        return car
      })
    })
  }, [scene, lines])

  const offset = useRef(0)
  useFrame((_, dt) => {
    if (reduced) return
    offset.current += Math.min(dt, 0.1) * CAR_SPEED
    for (const c of cars) pose(c, offset.current)
  })
  return (
    <>
      {cars.map((c, i) => (
        <primitive key={i} object={c.group} />
      ))}
    </>
  )
}

/** Places a car `offset` metres further along its conveyor, looping at the ends. */
function pose(c: { group: Group; span: number; start: number }, offset: number) {
  const u = (((c.start + offset) % c.span) + c.span) % c.span // 0..span along the conveyor
  c.group.position.x = u - c.span / 2
  // grow in at the start of the conveyor and shrink out at its end
  c.group.scale.setScalar(CAR_SCALE * Math.min(1, Math.min(u, c.span - u) / 1.2))
}

/** Keeps the demand frameloop drawing while something moves: the traffic, or a pulse. */
function Ticker({ animate, lastPulse }: { animate: boolean; lastPulse: number }) {
  const invalidate = useThree((s) => s.invalidate)
  useEffect(() => invalidate(), [lastPulse, invalidate])
  useFrame(() => {
    if (animate || performance.now() - lastPulse < PULSE_S * 1000 + 100) invalidate()
  })
  return null
}

function Floor() {
  return (
    <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <planeGeometry args={[80, 80]} />
      <meshStandardMaterial color={tokenColor("--background")} roughness={0.95} />
    </mesh>
  )
}

/** A paint line: the conveyor through its booths and the line's name painted at its start. */
function PaintLine({ name, z, count }: { name: string; z: number; count: number }) {
  const length = conveyorLength(count)
  const label = usePaintedText(name, "--muted-foreground", 640)
  return (
    <group position={[0, 0, z]}>
      <mesh position={[0, 0.05, 0]} receiveShadow castShadow>
        <boxGeometry args={[length, 0.1, 1.1]} />
        <meshStandardMaterial color={tokenColor("--sidebar")} roughness={0.8} />
      </mesh>
      {/* Walkway tape on both sides of the conveyor. */}
      {[-1, 1].map((s) => (
        <mesh key={s} position={[0, 0.006, s * (BOOTH.d / 2 + 0.6)]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[length, 0.08]} />
          <meshBasicMaterial color={tokenColor("--st-wait")} transparent opacity={0.35} />
        </mesh>
      ))}
      {/* The line's name on the walkway beside the start of its conveyor. */}
      <mesh position={[-length / 2 + 2, 0.01, 1.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[4, 0.8]} />
        <meshBasicMaterial map={label} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  )
}

function BoothBox(props: {
  booth: Booth
  x: number
  z: number
  state: BoothState
  selected: boolean
  reduced: boolean
  pulses: React.RefObject<Map<string, number>>
  onClick: () => void
}) {
  const { booth, x, z, state, selected, reduced, pulses, onClick } = props
  const [hover, setHover] = useState(false)
  const shell = useRef<MeshStandardMaterial>(null)
  const ring = useRef<Mesh>(null)
  const color = tokenColor(STATE_TOKEN[state])
  const roof = usePaintedText(booth.booth_id, state === "idle" ? "--muted-foreground" : "--foreground", 512)

  useFrame(({ clock }) => {
    if (shell.current) {
      const base = state === "idle" ? 0 : state === "ok" ? 0.02 : 0.06
      const beat = state === "running" && !reduced ? 0.05 * (1 + Math.sin(clock.elapsedTime * 4)) : 0
      shell.current.emissiveIntensity = base + beat + (hover ? 0.05 : 0)
    }
    if (ring.current) {
      const start = pulses.current.get(booth.booth_id)
      const age = start === undefined ? Infinity : (performance.now() - start) / 1000
      const on = !reduced && age < PULSE_S
      ring.current.visible = on
      if (on) {
        const u = age / PULSE_S
        ring.current.scale.setScalar(1 + u * 1.6)
        ;(ring.current.material as MeshStandardMaterial).opacity = 0.7 * (1 - u)
      }
    }
  })

  return (
    <group position={[x, 0, z]}>
      <mesh
        position={[0, BOOTH.h / 2 + 0.1, 0]}
        castShadow
        receiveShadow
        onClick={(e) => {
          e.stopPropagation()
          onClick()
        }}
        onPointerOver={(e) => {
          e.stopPropagation()
          setHover(true)
          document.body.style.cursor = "pointer"
        }}
        onPointerOut={() => {
          setHover(false)
          document.body.style.cursor = ""
        }}
      >
        <boxGeometry args={[BOOTH.w, BOOTH.h, BOOTH.d]} />
        <meshStandardMaterial ref={shell} color={tokenColor("--card")} emissive={color} roughness={0.7} />
        <Edges color={selected ? tokenColor("--foreground") : state === "idle" ? tokenColor("--st-idle") : color} />
      </mesh>
      {/* Booth id painted on the roof. */}
      <mesh position={[0, BOOTH.h + 0.105, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[BOOTH.w * 0.9, BOOTH.w * 0.9 / 4]} />
        <meshBasicMaterial map={roof} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      {/* State band across the booth's front, so state reads from any angle. */}
      <mesh position={[0, BOOTH.h * 0.82, BOOTH.d / 2 + 0.012]}>
        <planeGeometry args={[BOOTH.w * 0.9, 0.16]} />
        <meshBasicMaterial color={color} toneMapped={false} />
      </mesh>
      {(state === "waiting" || selected) && <Tape color={selected ? tokenColor("--foreground") : tokenColor("--st-wait")} />}
      <mesh ref={ring} position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]} visible={false}>
        <ringGeometry args={[BOOTH.w * 0.62, BOOTH.w * 0.68, 48]} />
        <meshStandardMaterial color={tokenColor("--st-run")} emissive={tokenColor("--st-run")} transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  )
}

/** Floor tape: L-shaped marks on two opposite corners of the booth's footprint. */
function Tape({ color }: { color: Color }) {
  const t = 0.12
  const len = 0.9
  const hx = BOOTH.w / 2 + 0.35
  const hz = BOOTH.d / 2 + 0.35
  const bars: [number, number, number, number][] = [
    [-hx + len / 2, -hz, len, t],
    [-hx, -hz + len / 2, t, len],
    [hx - len / 2, hz, len, t],
    [hx, hz - len / 2, t, len],
  ]
  return (
    <>
      {bars.map(([bx, bz, w, d], i) => (
        <mesh key={i} position={[bx, 0.012, bz]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w, d]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      ))}
    </>
  )
}

/** Text drawn into a texture, to lie on a surface like painted lettering. */
function usePaintedText(text: string, token: string, width: number) {
  const texture = useMemo(() => {
    const H = width / 4
    const canvas = document.createElement("canvas")
    canvas.width = width
    canvas.height = H
    const ctx = canvas.getContext("2d")!
    ctx.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(token).trim() || "#eee"
    ctx.font = `600 ${Math.round(H * 0.5)}px ui-monospace, 'Cascadia Mono', Consolas, monospace`
    ctx.textAlign = "center"
    ctx.textBaseline = "middle"
    ctx.fillText(text, width / 2, H / 2, width - 16)
    const t = new CanvasTexture(canvas)
    t.colorSpace = SRGBColorSpace
    t.anisotropy = 8
    return t
  }, [text, token, width])
  useEffect(() => () => texture.dispose(), [texture])
  return texture
}

function Legend() {
  const items: [BoothState, string][] = [
    ["running", "Running"],
    ["waiting", "Needs review"],
    ["ok", "Done"],
    ["failed", "Failed"],
    ["idle", "Idle"],
  ]
  return (
    <ul className="pointer-events-none absolute top-3 left-3 flex flex-wrap gap-x-3 gap-y-1 rounded-sm bg-background/80 px-2 py-1 text-xs text-muted-foreground">
      {items.map(([s, label]) => (
        <li key={s} className="flex items-center gap-1.5">
          <span className="size-2 rounded-[2px]" style={{ background: `var(${STATE_TOKEN[s]})` }} aria-hidden />
          {label}
        </li>
      ))}
    </ul>
  )
}

function BoothPanel({ booth, state, investigations }: { booth: Booth; state: BoothState; investigations: InvestigationSummary[] }) {
  const t = booth.latest_telemetry
  const recent = investigations.filter((i) => i.booth_id === booth.booth_id).slice(0, 4)
  const closeUp = `sims/booth.html?booth=${encodeURIComponent(booth.booth_id)}&api=${encodeURIComponent(API_BASE)}`
  return (
    <aside
      aria-label={`${booth.booth_id} details`}
      className="absolute top-3 right-3 bottom-3 flex w-[min(300px,calc(100%-24px))] flex-col gap-3 overflow-y-auto rounded-sm border border-border bg-card/95 p-3 text-sm shadow-[0_2px_8px_oklch(0_0_0/0.25)]"
    >
      <div className="flex items-baseline justify-between gap-2">
        <span className="font-mono font-semibold">{booth.booth_id}</span>
        <span className="text-xs text-muted-foreground capitalize">
          {booth.production_line}, {booth.booth_type}
        </span>
      </div>
      <span className="flex items-center gap-1.5 text-xs">
        <span className="size-2 rounded-[2px]" style={{ background: `var(${STATE_TOKEN[state]})` }} aria-hidden />
        {STATE_TEXT[state]}
      </span>
      {t ? (
        <dl className="tabular grid grid-cols-2 gap-x-4 gap-y-0.5 text-xs">
          <dt className="text-muted-foreground">Temp</dt>
          <dd className="text-right">{t.temperature_c.toFixed(1)} °C</dd>
          <dt className="text-muted-foreground">Humidity</dt>
          <dd className="text-right">{t.humidity_pct.toFixed(1)} %</dd>
          <dt className="text-muted-foreground">Airflow</dt>
          <dd className="text-right">{t.airflow_m_s.toFixed(2)} m/s</dd>
          <dt className="text-muted-foreground">Filter dp</dt>
          <dd className="text-right">{t.filter_dp_pa.toFixed(0)} Pa</dd>
          <dt className="text-muted-foreground">Reading</dt>
          <dd className="text-right text-muted-foreground">{ago(t.ts)}</dd>
        </dl>
      ) : (
        <span className="text-xs text-muted-foreground">No telemetry yet</span>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-xs font-semibold">Recent investigations</span>
        {recent.length === 0 ? (
          <span className="text-xs text-muted-foreground">None yet.</span>
        ) : (
          recent.map((r) => (
            <a
              key={r.investigation_id}
              href={`#/investigations/${r.investigation_id}`}
              className="flex items-center justify-between gap-2 rounded-sm px-1 py-0.5 text-xs hover:bg-accent"
            >
              <span className="truncate capitalize">
                {words(r.defect_type)} <span className="text-muted-foreground">{ago(r.created_at)}</span>
              </span>
              <StatusBadge status={r.status} />
            </a>
          ))
        )}
      </div>
      <a href={closeUp} target="_blank" rel="noopener" className={cn(buttonVariants({ variant: "outline", size: "sm" }), "mt-auto")}>
        <ScanSearchIcon aria-hidden />
        Open close-up
      </a>
    </aside>
  )
}
