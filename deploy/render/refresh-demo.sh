#!/bin/sh
# Fills the public demo's database: starts the whole stack here (API, equipment agent,
# vision), points it at DATABASE_URL, and runs the reset job. The API on Render is too small
# to do this itself; it only shows the result. Run by .github/workflows/demo-data.yml.
# It deletes every investigation in that database.
#   DATABASE_URL=postgresql://... sh deploy/render/refresh-demo.sh
set -eu

: "${DATABASE_URL:?set DATABASE_URL to the Neon connection string}"
python="${PYTHON:-python}"
logs="$(mktemp -d)"

# This run's own key: only the processes below know it.
PAINTOPS_API_KEY="$("$python" -c 'import secrets; print(secrets.token_hex(32))')"
export PAINTOPS_API_KEY PUBLIC_READ_ONLY=true DEMO_MODE=true RUN_EXECUTOR=inline
export PAINTOPS_API_BASE=http://127.0.0.1:8000 VISION_URL=http://127.0.0.1:8002
export EQUIPMENT_MODE=a2a EQUIPMENT_A2A_URL=http://127.0.0.1:8010 EQUIPMENT_AGENT_PUBLIC_URL=http://127.0.0.1:8010/

pids=""
finish() {
    code=$?
    [ "$code" -eq 0 ] || tail -n 40 "$logs"/*.log
    # shellcheck disable=SC2086  # one argument per process id
    kill $pids 2>/dev/null || true
    exit "$code"
}
trap finish EXIT

"$python" scripts/build_sop_index.py
"$python" -m uvicorn app.main:app --host 127.0.0.1 --port 8000 > "$logs/api.log" 2>&1 & pids="$pids $!"
"$python" -m uvicorn vision.service:app --host 127.0.0.1 --port 8002 > "$logs/vision.log" 2>&1 & pids="$pids $!"
"$python" -m agents.equipment_maf.server > "$logs/equipment.log" 2>&1 & pids="$pids $!"

for port in 8000 8002 8010; do
    tries=0
    until curl -sf "http://127.0.0.1:$port/health" > /dev/null; do
        tries=$((tries + 1))
        [ "$tries" -lt 90 ] || { echo "nothing answers on port $port" >&2; exit 1; }
        for pid in $pids; do
            kill -0 "$pid" 2>/dev/null || { echo "a server stopped while starting" >&2; exit 1; }
        done
        sleep 1
    done
done
"$python" scripts/reset_public_demo.py
