#!/bin/sh
# Installs or updates the public demo to one version of the pipeline's images:
#   sudo sh deploy/oracle/deploy.sh 3.0.0        # a release tag (v3.0.0)
#   sudo sh deploy/oracle/deploy.sh sha-1a2b3c4  # any commit on main
# A failed update goes back to the previous version by itself.
set -eu

[ $# -eq 1 ] || { echo "usage: $0 <version>" >&2; exit 1; }
here=$(dirname "$0")
registry=${REGISTRY:-ghcr.io/chinmoy-04}
export KUBECONFIG="${KUBECONFIG:-/etc/rancher/k3s/k3s.yaml}"

first=$(helm status paintops -n paintops >/dev/null 2>&1 && echo no || echo yes)
helm upgrade --install paintops "$here/../helm/paintops" -n paintops --create-namespace \
  -f "$here/values-public.yaml" -f "$here/secrets.yaml" \
  --set "images.api=$registry/paintops-api:$1" \
  --set "images.vision=$registry/paintops-vision:$1" \
  --set "images.equipmentAgent=$registry/paintops-equipment-agent:$1" \
  --rollback-on-failure --timeout 20m

# The first install starts empty: fill it now instead of waiting for the schedule.
if [ "$first" = yes ]; then
  k3s kubectl -n paintops create job --from=cronjob/demo-reset demo-reset-first
fi
k3s kubectl -n paintops get pods
