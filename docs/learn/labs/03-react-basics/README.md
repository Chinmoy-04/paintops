# Lab L3: React basics

**Time:** about 45 minutes. **Needs:** Node.js 20 or newer (`node --version`). Nothing
here uses PaintOps code.

## Why this lab exists

Phase 3 replaces the Streamlit page with a React app that draws the investigation graph
and lights it up as steps stream in. Before reading that code, see the four ideas it is
built from, one at a time:

1. a **component** (a function that returns what to draw),
2. **state** (a value React remembers; changing it redraws),
3. **fetching an API** (load data after the first draw, keep it in state),
4. a **React Flow node** (a component placed on a canvas you can pan and zoom).

## Run it

```bash
cd docs/learn/labs/03-react-basics
npm install
npm run dev
```

Open the address Vite prints (usually `http://localhost:5173`). You should see a button,
a list of five planets, and one box on a dark canvas. Leave `npm run dev` running: when
you save `src/App.tsx`, the page updates by itself (that is Vite's *hot reload*).

`npm run build` checks the types with TypeScript and builds the production files into
`dist/`. Run it after the exercises to catch mistakes.

## The files

| File | What it does |
|---|---|
| `index.html` | One empty `<div id="root">` and a script tag. That is the whole page. |
| `src/main.tsx` | Finds that div and tells React to draw `<App />` into it. |
| `src/App.tsx` | Everything in this lab. Read it top to bottom. |
| `public/planets.json` | A file Vite serves at `/planets.json`. It stands in for an API. |
| `vite.config.ts` | Turns on the React plugin (JSX to JavaScript, hot reload). |

`.tsx` means TypeScript with JSX: the `<div>…</div>` you see inside functions. JSX is
not HTML; it becomes ordinary function calls that build a description of the page.

## The four ideas

### 1. A component

```tsx
function Badge({ label, tone }: { label: string; tone: 'good' | 'bad' }) {
  return <span style={{ background: tone === 'good' ? 'green' : 'red' }}>{label}</span>
}
```

A component is just a function whose name starts with a capital letter. Its inputs are
**props**, and it returns JSX. You use it like a tag: `<Badge label="ok" tone="good" />`.
The type after the colon says which props are allowed, so `tone="blue"` is a type error.

### 2. State

```tsx
const [count, setCount] = useState(0)
```

`useState` gives you the current value and a function to change it. Calling
`setCount(count + 1)` does not change `count` in place. It asks React to **run the
component again** with the new value and update the page to match. You never touch the
page directly; you change state and React redraws.

Functions starting with `use` are **hooks**. Call them at the top of a component, never
inside an `if` or a loop, because React matches them up by their order.

### 3. Fetching an API

```tsx
useEffect(() => {
  fetch('/planets.json').then((res) => res.json()).then(setPlanets)
}, [])
```

A component must return quickly, so it cannot wait for the network. Instead:

- the first draw shows "Loading…" because `planets` starts as `null`;
- `useEffect` runs **after** that draw and starts the request;
- when the reply arrives, `setPlanets` stores it, and React draws the list.

The `[]` at the end is the dependency list: "run this once". With `[city]` it would run
again whenever `city` changed. Leaving the list out runs it after **every** draw, which
here would fetch forever.

The PaintOps UI uses **TanStack Query** for this instead. It does the same thing, plus
caching, retries, and refetching. Doing it by hand once shows what the library saves you.

### 4. One React Flow node

```tsx
const nodeTypes = { step: StepBox }
<ReactFlow nodes={nodes} edges={[]} nodeTypes={nodeTypes} fitView />
```

React Flow (`@xyflow/react`) draws a canvas. You give it a list of **nodes** (each with
an `id`, a `position`, a `type`, and any `data` you like) and a list of **edges**. For a
custom look, map a type name to your own component, here `StepBox`. React Flow passes
your `data` to it as props.

`<Handle>` marks where edges can attach: `target` for incoming, `source` for outgoing.
The canvas needs a parent with a height, or it draws at zero height.

Click **toggle done**: the button changes the `done` state, the component runs again,
the node list is rebuilt with `done: true`, and the box turns green. This is the trick the
PaintOps graph uses: a step arrives, state changes, the matching node changes colour.

## Things to break

- Remove `[]` from the `useEffect`. Open the browser's Network tab: requests repeat.
  (Put it back.)
- Change `fetch('/planets.json')` to `fetch('/missing.json')` and reload the page. The
  error reads `Unexpected token '<', "<!doctype "... is not valid JSON`, not a 404: the
  Vite dev server answers unknown paths with `index.html` and status 200. A real API
  would send 404, and the `res.ok` check would catch it.
- Delete `style={{ height: 220, … }}` from the canvas's parent. The node disappears.
- Write `tone="blue"` on a `Badge` and run `npm run build`. TypeScript refuses it.

## Exercises

1. **Plural.** Make the list say "1 moon" for Earth but "2 moons" for Mars.
2. **Filter.** Add a checkbox "only planets with moons", stored with `useState`, and
   filter the list with it. (Hint: `planets.filter(...)` before `.map`.)
3. **An edge.** Add a second node, `{ id: 'b', …, data: { label: 'Make tea', … } }`, and
   an edge `{ id: 'a-b', source: 'a', target: 'b', animated: true }`. Then make the
   toggle mark node `b` done only when node `a` is already done.
