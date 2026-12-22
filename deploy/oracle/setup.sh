#!/bin/sh
# Run once on a fresh Oracle VM (Ubuntu, Arm), from the repository root:
#   sudo sh deploy/oracle/setup.sh
# Installs k3s (Kubernetes with Traefik) and Helm, and opens ports 80 and 443.
set -eu

K3S_VERSION=v1.37.4+k3s1
HELM_VERSION=v4.3.3

# Oracle's Ubuntu images reject everything except SSH in iptables, on top of the cloud's
# own firewall (open 80 and 443 there too, see README.md). k3s needs its Pod networks.
if [ -f /etc/iptables/rules.v4 ]; then
  for rule in "-p tcp --dport 80" "-p tcp --dport 443" "-s 10.42.0.0/16" "-s 10.43.0.0/16"; do
    # shellcheck disable=SC2086  # the rule is several words on purpose
    iptables -C INPUT $rule -j ACCEPT 2>/dev/null || iptables -I INPUT 1 $rule -j ACCEPT
  done
  for direction in -s -d; do
    iptables -C FORWARD $direction 10.42.0.0/16 -j ACCEPT 2>/dev/null || iptables -I FORWARD 1 $direction 10.42.0.0/16 -j ACCEPT
  done
  # Saved before k3s adds its own rules, so only the rules above are kept.
  command -v k3s >/dev/null || iptables-save > /etc/iptables/rules.v4
fi

mkdir -p /var/lib/rancher/k3s/server/manifests
cp deploy/oracle/traefik-config.yaml /var/lib/rancher/k3s/server/manifests/

if ! command -v k3s >/dev/null; then
  curl -fsSL https://get.k3s.io | INSTALL_K3S_VERSION="$K3S_VERSION" sh -
fi

if ! command -v helm >/dev/null; then
  arch=$(dpkg --print-architecture)
  dir=$(mktemp -d)
  file="helm-$HELM_VERSION-linux-$arch.tar.gz"
  curl -fsSL -o "$dir/$file" "https://get.helm.sh/$file"
  curl -fsSL "https://get.helm.sh/$file.sha256sum" | (cd "$dir" && sha256sum -c -)
  tar -xzf "$dir/$file" -C "$dir"
  install "$dir/linux-$arch/helm" /usr/local/bin/helm
  rm -r "$dir"
fi

until k3s kubectl get nodes 2>/dev/null | grep -q " Ready"; do sleep 2; done
k3s kubectl get nodes
echo "Ready. Next: sh deploy/oracle/make-secrets.sh"
