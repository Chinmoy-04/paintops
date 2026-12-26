// Every technical term the site uses, explained once. The real term is always shown; `plain` stands beside it the first time
// it appears on a page, `explain` opens on hover, keyboard focus or tap (components/Term.tsx).
// Each entry says what the code does; the file it was checked against is named above its group.
// tests/terms.test.ts fails when the backend knows a defect, step or tool that is not explained here.

export type TermEntry = { label: string; plain: string; explain: string }

/** The defects (app/schemas/event.py). */
export const DEFECT_TERMS = {
  orange_peel: { label: "Orange peel", plain: "a bumpy surface, like the skin of an orange", explain: "The clearcoat did not flow out smoothly before it dried. Humid air, weak airflow or a worn spray nozzle can each cause it." },
  runs_sags: { label: "Runs and sags", plain: "paint that has flowed down and dried as drips", explain: "Too much paint landed in one place, or it was too thin, so it ran down the panel before it dried." },
  dust_inclusion: { label: "Dust inclusion", plain: "specks of dirt sealed under the paint", explain: "Particles landed on wet paint and were locked in. A loaded filter or a leaking door seal is a common source." },
  uneven_coverage: { label: "Uneven coverage", plain: "a coat that is too thin or too thick in places", explain: "The paint film has different thicknesses, often because of the nozzle's spray pattern." },
  fisheye_craters: { label: "Fisheye craters", plain: "small round holes where the paint pulled back", explain: "Something on the surface, such as a trace of oil, or an unsuitable paint batch makes the wet paint draw back and leave a crater." },
  color_mismatch: { label: "Colour mismatch", plain: "a panel in a slightly different shade", explain: "The colour differs from the reference, for example after a change of paint batch or a different film thickness." },
} satisfies Record<string, TermEntry>

/** The steps of the graph (app/graph/builder.py, nodes.py). `plain` is also the one-line job shown in the graph. */
export const NODE_TERMS = {
  __start__: { label: "Start", plain: "an inspection report arrives", explain: "A report from the inspection camera starts the run." },
  __end__: { label: "End", plain: "the run is over", explain: "Nothing more happens in this run." },
  intake: { label: "Intake", plain: "checks that the report is complete", explain: "Checks the report against a fixed schema: booth, body, time and defect type must be valid. A broken report ends the run here." },
  classify_defect: { label: "Classify image", plain: "names the defect in a photo", explain: "If the report came with a photo instead of a defect name, a vision model names the defect. Below its confidence limit (0.9 by default) the photo goes to a person." },
  label_image: { label: "Label image", plain: "a person names the defect", explain: "The vision model was not sure, so the run pauses until a person chooses the label." },
  record_no_defect: { label: "Record no defect", plain: "the photo shows a good panel", explain: "The photo shows no defect, so the run ends without an investigation." },
  triage: { label: "Triage", plain: "counts how often it happened", explain: "Counts the same defect in the same booth within the last hour (the default window). That number is the recurrence." },
  record_invalid: { label: "Record invalid", plain: "the report could not be used", explain: "The report failed its check, so the run ends and says why." },
  recall_memory: { label: "Recall memory", plain: "looks for similar past cases", explain: "Searches earlier investigations for similar cases and for known issues at this booth. Specialists get them as context, not as proof." },
  plan_investigation: { label: "Plan", plain: "chooses the specialists", explain: "A fixed list says which specialists each defect needs. Rules, or the model, may add one or ask for a second round. They can never remove one." },
  environment_agent: { label: "Environment", plain: "the booth's air", explain: "Compares the booth's temperature, humidity, airflow and filter pressure in the last hour with the same booth's normal values." },
  equipment_agent: { label: "Equipment", plain: "maintenance and wear", explain: "Checks when parts such as the spray nozzle were last serviced, and which defects this booth has been making." },
  process_agent: { label: "Process", plain: "paint batch and procedures", explain: "Checks the paint batch in use and finds the written procedures and past incidents that apply." },
  history_agent: { label: "History", plain: "the same defect elsewhere and before", explain: "Looks for the same defect in other booths and shifts, and for similar past cases." },
  synthesise: { label: "Synthesise", plain: "joins the findings", explain: "Joins the specialists' findings into one suspected cause. The severity comes from fixed rules, not from the model." },
  critique: { label: "Critic", plain: "tests the conclusion", explain: "Compares every finding with what the tools really returned. It can lower a finding's confidence or send a specialist back once. It can never raise the severity." },
  route_decision: { label: "Route", plain: "a fixed rule: watch, or act", explain: "Plain Python decides, not a model. A ticket is drafted if the defect came back often enough (3 times in the window by default) or the severity is high." },
  record_observation: { label: "Record observation", plain: "keep watching, no ticket", explain: "The rule says this does not need action yet. The case is stored and the run ends." },
  draft_ticket: { label: "Draft ticket", plain: "writes a proposal", explain: "Writes a proposed ticket from the evidence. It is only a draft: no ticket exists yet." },
  human_review: { label: "Human review", plain: "a person decides", explain: "The run is paused and its state is saved. It continues only when a person approves, rejects or asks for a revision." },
  create_ticket: { label: "Create ticket", plain: "makes the one approved ticket", explain: "Runs only after an approval and creates exactly one ticket, even if it is run twice." },
  record_rejection: { label: "Record rejection", plain: "stores the no", explain: "Stores that the draft was rejected, and why. No ticket is created." },
  notify: { label: "Notify", plain: "queues the message", explain: "Puts a message about the outcome in an outbox. A separate workflow (n8n) sends it." },
  // inside a specialist
  agent: { label: "Agent", plain: "chooses the next tool", explain: "The model, or its script in demo mode, decides which tool to call next." },
  tools: { label: "Tools", plain: "looks things up", explain: "Runs the tool that was asked for against the synthetic plant data." },
  report: { label: "Report", plain: "writes the finding", explain: "Turns the tool results into one finding with a confidence and its evidence." },
} satisfies Record<string, TermEntry>

/** The specialists' tools (app/graph/specialists/*.py). */
export const TOOL_TERMS = {
  get_telemetry_window: { label: "get_telemetry_window", plain: "reads the booth's recent sensor values", explain: "Summarises the booth's sensor values in the hours before the report." },
  get_telemetry_baseline: { label: "get_telemetry_baseline", plain: "reads the booth's normal values", explain: "Summarises the same booth's values over the two days before, without the last six hours." },
  compare_telemetry: { label: "compare_telemetry", plain: "compares now with normal", explain: "Compares the last hour with the booth's own normal values and marks what has drifted too far." },
  get_maintenance_history: { label: "get_maintenance_history", plain: "reads the maintenance log", explain: "Lists recent maintenance in this booth and the parts that are overdue against a demo interval." },
  get_booth_defect_mix: { label: "get_booth_defect_mix", plain: "counts this booth's defects", explain: "Counts each kind of defect in this booth over the last day." },
  search_sops: { label: "search_sops", plain: "searches the written procedures", explain: "Searches the synthetic procedures, troubleshooting guides and incident reports." },
  get_active_material_batch: { label: "get_active_material_batch", plain: "looks up the paint batch in use", explain: "Finds the paint batch in use at the time of the report and checks its viscosity against a demo band." },
  graph_lookup: { label: "graph_lookup", plain: "follows links to past incidents", explain: "Follows the links between booths, batches and documents to find past incidents connected with this booth." },
  get_recurrence_pattern: { label: "get_recurrence_pattern", plain: "counts the defect across the plant", explain: "Counts this defect in every booth and in every shift of this booth over the last two days." },
  recall_similar_cases: { label: "recall_similar_cases", plain: "searches past investigations", explain: "Searches earlier investigations for cases like this one." },
} satisfies Record<string, TermEntry>

/** Readings, results and ideas (app/graph/specialists/environment.py, app/graph/routing.py, critic.py, app/services). */
const OTHER_TERMS = {
  humidity_pct: { label: "Humidity", plain: "moisture in the booth's air", explain: "How much moisture the booth's air holds. Damp air changes how paint dries." },
  temperature_c: { label: "Temperature", plain: "of the booth's air", explain: "The temperature of the booth's air. It changes how fast paint flows out and dries." },
  airflow_m_s: { label: "Airflow", plain: "how fast air moves through the booth", explain: "Air moves through the booth and carries paint mist and dust away. Too little leaves them near the car." },
  filter_dp_pa: { label: "Filter differential pressure", plain: "how clogged the filter is", explain: "The pressure difference between the two sides of the filter, in pascals. It climbs as the filter fills with paint and dust." },
  primer: { label: "Primer", plain: "the first coat", explain: "The first coat on the bare body. It protects the metal and gives the next coats something to hold on to." },
  basecoat: { label: "Basecoat", plain: "the colour coat", explain: "The coat that carries the colour. It goes on after the primer and before the clearcoat." },
  clearcoat: { label: "Clearcoat", plain: "the shiny top coat", explain: "The last, transparent coat. It gives the shine and protects the colour." },
  spray_nozzle: { label: "Spray nozzle", plain: "turns paint into fine mist", explain: "The part of the spray gun that breaks the paint into fine drops. A dirty one sprays unevenly." },
  viscosity: { label: "Viscosity", plain: "how thick the paint is", explain: "Measured as the seconds a fixed amount of paint needs to run out of a cup. Lower means thinner paint. The normal band here is a demo value." },
  batch: { label: "Paint batch", plain: "one delivery of paint", explain: "Paint made and delivered together. A new batch can behave a little differently." },
  sop: { label: "SOP", plain: "a written work procedure", explain: "Standard operating procedure: the written steps for a task or a problem. The ones here are synthetic." },
  baseline: { label: "Baseline", plain: "what is normal for this booth", explain: "The booth's own average over the two days before, without the last six hours. Each booth is compared only with itself." },
  recurrence: { label: "Recurrence", plain: "how often it came back", explain: "How many times the same defect was reported in the same booth within the last hour (the default window), this report included." },
  severity: { label: "Severity", plain: "how serious the case is", explain: "Low, medium, high or critical. Fixed rules work it out from the recurrence, the camera's confidence and the strongest finding. The model cannot raise it." },
  confidence: { label: "Confidence", plain: "how strong the evidence is, 0 to 1", explain: "From 0 to 1. Below 0.5 counts as no signal, 0.75 and more as a strong one. It is not the probability that the cause is right." },
  model_confidence: { label: "Camera confidence", plain: "how sure the inspection was", explain: "How sure the inspection was that it saw this defect, from 0 to 1. It comes with the report." },
  line_speed: { label: "Line speed", plain: "how fast the cars move", explain: "How fast the conveyor carries the cars through the booth. The guns spray the same amount of paint, so a faster line leaves a thinner coat." },
  film_build: { label: "Film build", plain: "how thick the dry coat is", explain: "The thickness of the dry paint in micrometres, thousandths of a millimetre. Each coat has its own target band; the ones here are demo values." },
  pass_overlap: { label: "Pass overlap", plain: "how much each stroke covers the last", explain: "The share of the last stroke that the next one covers again. Half is the aim here; with much less, stripes can show." },
  hypothesis: { label: "Hypothesis", plain: "a likely cause, not a proven one", explain: "What the evidence points to. PaintOps never claims a confirmed cause: that needs a check at the booth." },
  human_in_the_loop: { label: "Human in the loop", plain: "nothing happens without a person", explain: "The run stops at this point by design. The agents can propose a ticket, but only a person can create one." },
  checkpoint: { label: "Checkpoint", plain: "a saved state of the run", explain: "After each step the whole state of the run is saved. That is how it can wait for days, and how you can start a what-if copy from an earlier point." },
  specialist: { label: "Specialist", plain: "an agent with one subject", explain: "An agent with one subject and its own tools. They work at the same time and do not see each other's work." },
  finding: { label: "Finding", plain: "what one specialist reports", explain: "One specialist's hypothesis with its confidence, its evidence and the tools it used." },
  tool_call: { label: "Tool call", plain: "one look-up by an agent", explain: "An agent cannot see the plant directly. It asks for one fixed look-up at a time, and every call and result is recorded." },
  fork: { label: "Fork", plain: "a what-if copy of the run", explain: "A copy that starts from a checkpoint with changed facts. It cannot be approved, and the original does not change." },
  heatmap: { label: "Heatmap", plain: "where the model looked", explain: "Grad-CAM: the brighter an area, the more it counted for the model's answer. It shows where the model looked, not whether it is right." },
  vision_model: { label: "Vision model", plain: "names the defect in a photo", explain: "A small image classifier trained on synthetic panel photos. It gives each kind of defect a probability." },
  synthetic: { label: "Synthetic", plain: "invented for this demo", explain: "The plant, the defects, the procedures and the tickets are all invented. PaintOps is not connected to any real equipment." },
  demo_scripted: { label: "Demo mode", plain: "scripted agents, real tools", explain: "In demo mode a fixed script chooses the tools instead of a language model, so it needs no graphics card. The tools, rules and the pause are the real ones." },
} satisfies Record<string, TermEntry>

/** Searching the documents (app/rag/pipeline.py, bm25.py, query.py, rerank.py, citations.py). */
const SEARCH_TERMS = {
  passage: { label: "Passage", plain: "a short piece of a document", explain: "Documents are cut into short pieces, also called chunks, so that a search can point at the exact lines that matter." },
  query_rewrite: { label: "Query rewrite", plain: "adds the words the documents use", explain: "Fixed rules add words to the question: other names for the defect, and readings that stand out, such as high humidity." },
  metadata_filter: { label: "Filters", plain: "leaves out what cannot apply", explain: "Only documents about this defect and this kind of booth stay in the search." },
  bm25: { label: "BM25", plain: "search by exact words", explain: "Scores a passage by the search words it contains. Rare words count more. It is good at names and codes." },
  vectors: { label: "Vectors", plain: "search by meaning", explain: "Turns text into numbers that stand for its meaning and finds the passages closest to the question, also when the words differ." },
  fusion: { label: "Fusion", plain: "joins the two lists", explain: "Reciprocal rank fusion: a passage gets points for its place in each list, so one that both searches found moves up. The scores themselves are not compared." },
  reranker: { label: "Reranker", plain: "reads the best ones again", explain: "A cross-encoder model reads the question together with each of the first 12 passages and sorts them again. It is slower, so it reads only those." },
  parent_section: { label: "Parent section", plain: "the whole section round a passage", explain: "The search matches a short passage; the agent then gets the whole section it stands in, so nothing is out of context." },
  citation_check: { label: "Citation check", plain: "is the quote really there?", explain: "Python checks that the document exists, that it contains the quoted text and that it is about this defect. Anything else is removed." },
} satisfies Record<string, TermEntry>

/** The knowledge graph (app/rag/graph.py) and the measurements (app/api/observability.py). */
const INSIDE_TERMS = {
  knowledge_graph: { label: "Knowledge graph", plain: "a map of what belongs to what", explain: "Things in the plant and the links between them, built from the plant tables and the documents. The agents follow it to find past incidents." },
  hop: { label: "Step", plain: "one link away", explain: "Also called a hop: one link from one thing to the next. The agents follow at most three to reach a document." },
  p50: { label: "p50", plain: "the middle run", explain: "The median: half of the runs were faster, half were slower." },
  p95: { label: "p95", plain: "nearly the slowest", explain: "19 of 20 runs were faster than this. It shows the slow cases that an average hides." },
  model_call: { label: "Model call", plain: "one question to the model", explain: "Each time an agent asks the language model what to do next. In demo mode the script answers and it is counted the same way." },
  token: { label: "Token", plain: "a piece of a word", explain: "Language models read and write text in pieces of words. Their number decides time and cost. Demo mode uses none." },
  trace: { label: "Trace", plain: "the full record of a run", explain: "Every step of a run with its start and its duration, under one number. With tracing on, it opens in Langfuse." },
} satisfies Record<string, TermEntry>

export const TERMS = { ...DEFECT_TERMS, ...NODE_TERMS, ...TOOL_TERMS, ...OTHER_TERMS, ...SEARCH_TERMS, ...INSIDE_TERMS }
export type TermId = keyof typeof TERMS
export const isTerm = (id: string): id is TermId => id in TERMS
