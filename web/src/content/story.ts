// The story's words. Everything here comes from docs/PORTFOLIO.md; no number or claim is new. Change it there first.

export const OPENING = {
  title: "Agents that investigate, a person who decides",
  lead: "A paint shop's cameras flag defects all day. PaintOps does the first hour of looking things up, then stops and asks.",
}

export const PROBLEM = {
  title: "One defect is noise. The same one coming back is not.",
  body: [
    "When a defect returns in the same booth, someone has to work out why: the booth's air, its maintenance, the paint batch, the procedures, what happened last time.",
    "That first hour of looking things up is what PaintOps does. It does not decide.",
  ],
}

export const INVESTIGATORS = {
  title: "Four specialists look at once",
  lead: "Each one uses its own tools: SQL, retrieval and plant data.",
  steps: [
    { title: "Environment", body: "Compares the booth's temperature, humidity and airflow with its own baseline." },
    { title: "Equipment", body: "Checks the maintenance history and which defects this booth usually makes." },
    { title: "Process", body: "Finds the procedures that apply and checks the paint batch in use." },
    { title: "History", body: "Looks for the same defect across booths and shifts, and for similar past cases." },
  ],
}

export const PERSON = {
  title: "Then the line waits for a person",
  steps: [
    { title: "A critic checks the claims", body: "Every claim is compared with what the tools returned. An agent can be sent back once." },
    { title: "Python decides if it matters", body: "A fixed policy says whether the case needs action. The model has no say in that." },
    { title: "A person decides what happens", body: "The run drafts a ticket and stops until someone approves it, rejects it or sends it back. The comment becomes memory for the next case." },
  ],
}

export const DECISIONS = {
  title: "Four decisions I would defend",
  steps: [
    {
      title: "The model never routes",
      body: "Severity, routing and ticket creation are ordinary Python. All 40 evaluation cases are routed correctly with every model I tried, including one whose findings were often wrong.",
    },
    {
      title: "A tool log is evidence, prose is not",
      body: "The equipment specialist runs on another framework. PaintOps takes its tool log, validates it and writes the finding itself. The remote agent's own words are never used.",
    },
    {
      title: "Measure, then believe",
      body: "The evaluation runs the real graph, not a copy of its rules. It showed that the real 3B model raised a false alarm in every quiet case. That number led to the critic, then to fine-tuning.",
    },
    { title: "Unsure is an answer", body: "Below 0.9 confidence the vision model does not guess: the image waits for a person." },
  ],
}

/** share: the bar's length, 0 to 1. lower: a smaller number is the better one. */
export const NUMBERS = {
  title: "What changed, measured",
  rows: [
    { label: "Finding the right procedure", unit: "MRR", before: { text: "0.61", share: 0.61, note: "vectors only" }, after: { text: "0.95", share: 0.95, note: "full retrieval pipeline" } },
    { label: "False alarms before the critic", unit: "lower is better", before: { text: "100%", share: 1, note: "base 3B model" }, after: { text: "7%", share: 0.07, note: "fine-tuned on the project's own traces" } },
    { label: "Claims supported by tool results", unit: "LLM judge", before: { text: "0.64", share: 0.64, note: "base" }, after: { text: "0.84", share: 0.84, note: "fine-tuned" } },
    { label: "Planted problems found", unit: "", before: { text: "93%", share: 0.93, note: "base" }, after: { text: "96%", share: 0.96, note: "fine-tuned" } },
  ],
  caveat:
    "This is a synthetic plant. I planted the problems the agents find and I wrote the labels, so the numbers compare versions of this system. They do not predict a real paint shop.",
}

export const LESSONS = {
  title: "What went wrong, and what it taught me",
  steps: [
    {
      title: "My first fine-tuned model learned to copy",
      body: "Its briefs always contained recalled memories, so it repeated them and found 0% of the planted problems. Leaving the memories out of half the training briefs fixed it.",
    },
    {
      title: "Good retrieval was mostly the query",
      body: "Hybrid search alone changed almost nothing. Rewriting the agents' vague queries from the event took their MRR from 0.08 to 1.00.",
    },
    {
      title: "The last run still found bugs",
      body: "One reply rambled for 90 seconds and the equipment check timed out. The graph reported the check as missing instead of inventing one. The fix was a cap on reply length.",
    },
    {
      title: "And it has limits",
      body: "Synthetic data, one plant, no login or roles. Some findings from the 3B model still state things no tool returned. Nobody records whether a fix worked.",
    },
  ],
}

export const STACK = {
  title: "How it is built, layer by layer",
  layers: [
    { name: "Interface", items: ["React", "React Three Fiber"] },
    { name: "Agents", items: ["Python", "FastAPI", "LangGraph", "Microsoft Agent Framework", "A2A"] },
    { name: "Memory and search", items: ["Postgres with pgvector", "Chroma"] },
    { name: "Models", items: ["vLLM", "PyTorch", "ONNX", "QLoRA"] },
    { name: "Automation and watching", items: ["n8n", "Langfuse", "Prometheus", "Grafana"] },
    { name: "Delivery", items: ["Docker", "Kubernetes", "Helm", "GitHub Actions"] },
  ],
}

export const DEMO = {
  title: "Your turn: start an investigation",
  lead: "Choose a booth, in the picture or in the list. The agents look for the cause, and then you decide.",
}

/** Mirrors app/services/scenarios.py (the API has no list endpoint). `{term|words}` marks a term with an explanation. */
export const SCENARIOS = [
  {
    name: "booth03_orange_peel",
    title: "Orange peel",
    defect: "orange_peel",
    booth: "BOOTH-03",
    story: "In this {clearcoat|clearcoat} booth {humidity_pct|humidity} is rising, {airflow_m_s|airflow} is falling and the {spray_nozzle|spray nozzle} is overdue for cleaning. The defect keeps coming back.",
    expect: "The agents propose a ticket, and you decide.",
  },
  {
    name: "line02_fisheye",
    title: "Fisheye craters",
    defect: "fisheye_craters",
    booth: "BOOTH-05",
    story: "This {basecoat|basecoat} booth has just changed to a new {batch|paint batch} with a low {viscosity|viscosity}. Craters appear on one car after another.",
    expect: "The first time it is only watched. Run it again and it needs your decision.",
  },
  {
    name: "booth07_dust",
    title: "Dust inclusion",
    defect: "dust_inclusion",
    booth: "BOOTH-07",
    story: "In this {primer|primer} booth the filter is overdue, and the {filter_dp_pa|filter differential pressure} is climbing.",
    expect: "The first time it is only watched. Run it again and it needs your decision.",
  },
  {
    name: "booth08_minor",
    title: "One small run",
    defect: "runs_sags",
    booth: "BOOTH-08",
    story: "A single defect in a healthy booth, and the camera was not very sure ({model_confidence|camera confidence} 0.65).",
    expect: "The first time it is only watched, and no ticket is proposed.",
  },
  {
    name: "booth06_photo",
    title: "A photo to check",
    line: "only a picture, the defect has no name yet",
    defect: "color_mismatch",
    booth: "BOOTH-06",
    story: "This report is only a photo, and nobody has named the defect. The {vision_model|vision model} looks at it first and marks where it looked.",
    expect: "The booth looks normal, but the model is very sure of the defect. So you decide. If the model is not available, you name the defect first.",
  },
] as const satisfies readonly { name: string; title: string; defect: string; booth: string; line?: string; story: string; expect: string }[]
export type Scenario = (typeof SCENARIOS)[number]
/** The scenario after the one a report came from ("scenario:<name>"), or null when it came from elsewhere. */
export function nextScenario(source: string | null | undefined): Scenario | null {
  const i = SCENARIOS.findIndex((s) => source === `scenario:${s.name}`)
  return i < 0 ? null : SCENARIOS[(i + 1) % SCENARIOS.length]
}

export const MODEL_CREDITS = [
  { title: "Generic Sport Coupé Car", author: "Márcio Meireles (MMC Works)", url: "https://sketchfab.com/3d-models/generic-sport-coupe-car-820a13c4831c41959ce75e6c2014e882" },
]
