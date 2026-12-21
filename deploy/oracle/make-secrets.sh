#!/bin/sh
# Writes deploy/oracle/secrets.yaml with new random secrets and the two public addresses.
#   sh deploy/oracle/make-secrets.sh https://paintops-demo.vercel.app paintops-demo.duckdns.org
# Run it once: Postgres keeps the password it was first started with.
set -eu

[ $# -eq 2 ] || { echo "usage: $0 https://<project>.vercel.app <name>.duckdns.org" >&2; exit 1; }
out="$(dirname "$0")/secrets.yaml"
[ ! -e "$out" ] || { echo "$out exists; not overwriting it" >&2; exit 1; }

umask 077
cat > "$out" <<EOF
public:
  uiOrigin: "${1%/}"
  apiHost: "$2"
secrets:
  postgresPassword: "$(openssl rand -hex 24)"
  apiKey: "$(openssl rand -hex 32)"
  grafanaAdminPassword: "$(openssl rand -hex 16)"
EOF
echo "Wrote $out (readable by you only, ignored by git)"
