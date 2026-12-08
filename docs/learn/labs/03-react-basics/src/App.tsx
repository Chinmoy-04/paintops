import { useEffect, useState } from 'react'
import { Handle, Position, ReactFlow, type Node, type NodeProps } from '@xyflow/react'

// ---------------------------------------------------------------------------
// 1. A component: a function that takes props and returns what to draw.
// ---------------------------------------------------------------------------
function Badge({ label, tone }: { label: string; tone: 'good' | 'bad' }) {
  const color = tone === 'good' ? '#16a34a' : '#dc2626'
  return <span style={{ background: color, color: 'white', padding: '2px 8px', borderRadius: 6 }}>{label}</span>
}

// ---------------------------------------------------------------------------
// 2. State: a value React remembers between draws. Changing it redraws.
// ---------------------------------------------------------------------------
function Counter() {
  const [count, setCount] = useState(0)
  return (
    <div>
      <button onClick={() => setCount(count + 1)}>clicked {count} times</button>{' '}
      <Badge label={count >= 3 ? 'three or more' : 'fewer than three'} tone={count >= 3 ? 'good' : 'bad'} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// 3. Fetching an API: useEffect runs after the first draw; the result goes into state.
// ---------------------------------------------------------------------------
type Planet = { name: string; moons: number; day_hours: number }

function PlanetList() {
  const [planets, setPlanets] = useState<Planet[] | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    fetch('/planets.json') // a file in public/, served by Vite like any API
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<Planet[]>
      })
      .then(setPlanets)
      .catch((err: Error) => setError(err.message))
  }, []) // [] = run once, not after every draw

  if (error) return <p>Could not load planets: {error}</p>
  if (planets === null) return <p>Loading…</p>
  return (
    <ul>
      {planets.map((p) => (
        // `key` lets React tell list items apart when the list changes.
        <li key={p.name}>
          {p.name}: {p.moons} moons, a day lasts {p.day_hours} h
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------------------
// 4. One React Flow node: a component React Flow places on a pannable canvas.
// ---------------------------------------------------------------------------
type StepData = { label: string; done: boolean }
type StepNode = Node<StepData, 'step'>

function StepBox({ data }: NodeProps<StepNode>) {
  return (
    <div style={{ padding: 12, border: '2px solid #334155', borderRadius: 8, background: data.done ? '#dcfce7' : 'white' }}>
      {/* Handles are where edges attach. */}
      <Handle type="target" position={Position.Left} />
      <strong>{data.label}</strong>
      <div>{data.done ? 'done' : 'waiting'}</div>
      <Handle type="source" position={Position.Right} />
    </div>
  )
}

const nodeTypes = { step: StepBox }

function OneNodeFlow() {
  const [done, setDone] = useState(false)
  const nodes: StepNode[] = [{ id: 'a', type: 'step', position: { x: 40, y: 40 }, data: { label: 'Boil water', done } }]
  return (
    <div>
      <button onClick={() => setDone(!done)}>toggle done</button>
      <div style={{ height: 220, border: '1px solid #cbd5e1', marginTop: 8 }}>
        <ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} fitView />
      </div>
    </div>
  )
}

export function App() {
  return (
    <main style={{ fontFamily: 'system-ui', maxWidth: 720, margin: '24px auto', lineHeight: 1.5 }}>
      <h1>Lab L3: React basics</h1>
      <h2>1–2. A component with state</h2>
      <Counter />
      <h2>3. Fetching an API</h2>
      <PlanetList />
      <h2>4. One React Flow node</h2>
      <OneNodeFlow />
    </main>
  )
}
