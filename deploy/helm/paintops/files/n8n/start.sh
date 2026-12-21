#!/bin/sh
# PaintOps' n8n entrypoint (docker-compose.yml runs it under tini).
#
# 1. Starts n8n.
# 2. Once n8n is ready, writes the two credentials (PaintOps API key from
#    PAINTOPS_API_KEY, Mailpit SMTP) and imports them with every workflow in
#    workflows/. n8n 3.x refuses a credential import until its first start has
#    created its encryption key, which is why the import waits for a running n8n.
# 3. Publishes the workflows that should run. An import always deactivates a
#    workflow, so this happens at every start.
#
# The files in n8n/ are the source of truth: an edit made only in the editor is
# replaced at the next start. Export it back into n8n/workflows/ to keep it.

DIR=/paintops
# Published at every start. The line simulator is left off (turn it on in the
# editor). The error workflow must be published too: n8n 3.x does not run an
# unpublished one when another workflow fails.
PUBLISH="PaintOpsIngest01 PaintOpsNotify01 PaintOpsEscalate PaintOpsErrors01"

n8n start &
N8N_PID=$!
trap 'kill -TERM "$N8N_PID"; wait "$N8N_PID"; exit $?' TERM INT

log() { echo "[paintops-n8n] $*"; }

tries=0
until wget -q -O /dev/null http://localhost:5678/healthz/readiness 2>/dev/null; do
  tries=$((tries + 1))
  if [ "$tries" -gt 90 ]; then
    log "n8n not ready after 3 minutes; workflows were not imported"
    wait "$N8N_PID"
    exit $?
  fi
  sleep 2
done

CREDS=/tmp/paintops-credentials.json
node -e '
const key = process.env.PAINTOPS_API_KEY;
if (!key) { console.error("PAINTOPS_API_KEY is not set"); process.exit(1); }
require("fs").writeFileSync(process.argv[1], JSON.stringify([
  { id: "PaintOpsApiKey01", name: "PaintOps API key", type: "httpHeaderAuth",
    data: { name: "X-PaintOps-Key", value: key } },
  { id: "PaintOpsMailpit1", name: "Mailpit SMTP", type: "smtp",
    data: { user: "", password: "", host: "mailpit", port: 1025, secure: false, disableStartTls: true } },
]));
' "$CREDS" && n8n import:credentials --input="$CREDS" || log "credential import failed"
rm -f "$CREDS"

n8n import:workflow --separate --input="$DIR/workflows" || log "workflow import failed"
for id in $PUBLISH; do
  n8n publish:workflow --id="$id" || log "could not publish $id"
done
log "PaintOps workflows imported; published: $PUBLISH"

wait "$N8N_PID"
