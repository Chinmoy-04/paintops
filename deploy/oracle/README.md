# The public demo: UI on Vercel, the rest on one free Oracle VM (Phase 14)

```
 visitor's browser
   |-- https://<project>.vercel.app      Vercel: the React UI (static files)
   '-- https://<name>.duckdns.org        Oracle VM, k3s
          Traefik: HTTPS (Let's Encrypt), rate limits per IP
             '-- /api, /health --> api --> Postgres <-- worker --> equipment-agent, vision
          no public address: Grafana, Prometheus, n8n, Mailpit
          CronJob demo-reset, every 6 h: empties the data, runs the scenarios again
```

- **Read-only.** `PUBLIC_READ_ONLY=true`: the API answers 403 to every request that is not
  a read, unless it has the API key. Only n8n, the equipment agent and the reset job have
  it. The UI reads `/health` and turns its write controls off.
- **Scripted model, no GPU.** `DEMO_MODE=true`. Langfuse is off (it needs about 3 GB).
- **Free.** Checked 2026-12-21: Oracle Always Free gives 2 Arm cores and 12 GB; Vercel
  Hobby, DuckDNS and public GHCR packages cost nothing.

## 1. Accounts (you)

1. **Oracle Cloud** (Free Tier). The home region cannot be changed later, and Always Free
   VMs run only there. If creating the VM says *Out of capacity*, try another availability
   domain or try again later.
2. **DuckDNS**: sign in and add a subdomain, for example `paintops-demo`.
3. **Vercel** (Hobby): sign in with GitHub.

## 2. The VM

1. Create an instance: image **Ubuntu 24.04**, shape **VM.Standard.A1.Flex** with
   **2 OCPUs and 12 GB**, boot volume 100 GB (200 GB in total are free), your SSH public key,
   a public IPv4 address. The console must say *Always Free-eligible*.
2. In the subnet's security list, add ingress rules for TCP **80** and **443** from
   `0.0.0.0/0`. Do not open 6443 (the Kubernetes API). Limit 22 to your own address if it
   does not change.
3. On DuckDNS, set the subdomain to the VM's public IP. **Do this before step 4**: Traefik
   asks Let's Encrypt for the certificate at once, and five failures for a name block it
   for an hour.

## 3. Images

Merging to `main` publishes `ghcr.io/chinmoy-04/paintops-{api,web,vision,equipment-agent}`
(tags `main` and `sha-<commit>`; a git tag `v3.0.0` adds `3.0.0`). A new package can start
private: on GitHub, open each one under your profile's **Packages**, then *Package settings*
-> *Change visibility* -> **Public**. Otherwise the VM gets `ImagePullBackOff`.

## 4. Install

```bash
ssh ubuntu@<the VM's IP>
git clone https://github.com/Chinmoy-04/paintops.git && cd paintops
sudo sh deploy/oracle/setup.sh
sudo sh deploy/oracle/make-secrets.sh https://<project>.vercel.app <name>.duckdns.org
sudo sh deploy/oracle/deploy.sh sha-<commit>        # the first start downloads about 500 MB of models
curl https://<name>.duckdns.org/health              # "read_only": true
```

## 5. The UI on Vercel

*Add New Project*, import the repository, then:

| Setting | Value |
|---|---|
| Project name | the `<project>` used in step 4 |
| Root Directory | `web` |
| Framework | Vite (detected) |
| Environment variable (Production) | `VITE_API_BASE` = `https://<name>.duckdns.org` |

`VITE_API_BASE` is compiled into the page: after changing it, redeploy. Vercel deploys each
push to `main` by itself. Preview deployments of pull requests load, but the API refuses
their address (CORS), so they show no data. If the name was taken and Vercel gave another
address, put it in `public.uiOrigin` in `deploy/oracle/secrets.yaml` and run `deploy.sh` again.

## 6. Everyday work (on the VM)

```bash
git pull && sudo sh deploy/oracle/deploy.sh 3.0.0       # update; a failed one rolls back by itself
sudo KUBECONFIG=/etc/rancher/k3s/k3s.yaml helm history paintops -n paintops
sudo KUBECONFIG=/etc/rancher/k3s/k3s.yaml helm rollback paintops <revision> -n paintops
sudo k3s kubectl -n paintops get pods
sudo k3s kubectl -n paintops create job --from=cronjob/demo-reset demo-reset-now   # reset now
sudo k3s kubectl -n paintops logs job/demo-reset-now
```

Grafana, from your computer (then http://localhost:3001, user `admin`, password in
`secrets.yaml` on the VM):

```bash
ssh -L 3001:localhost:3001 ubuntu@<ip> sudo k3s kubectl -n paintops port-forward svc/grafana 3001:3000
```

**Idle VMs.** Oracle may reclaim an Always Free VM when, over 7 days, CPU (95th percentile),
network and memory are all below 20%. Memory above 2.4 GB is enough to stay out of that rule;
check `free -h`.

## Secrets checklist

- [ ] `secrets.yaml` was made on the VM by `make-secrets.sh`, is `-rw-------`, and is not in
      `git status`. The chart refuses to render the public demo with a development value.
- [ ] A copy is in your password manager. Postgres keeps its first password: a new
      `postgresPassword` later locks the API out.
- [ ] `curl -X POST https://<name>.duckdns.org/api/scenarios/booth08_minor` answers 403.
- [ ] Only 22, 80 and 443 are open: `https://<ip>:6443` from outside times out.
- [ ] Vercel has one variable, `VITE_API_BASE`, and it is an address, not a secret:
      everything named `VITE_` is public.
- [ ] GitHub needs no extra secret: the pipeline pushes with its own `GITHUB_TOKEN`.
- [ ] The API key leaked? Change `apiKey` in `secrets.yaml` (`openssl rand -hex 32`) and run
      `deploy.sh`: the API, workers and equipment agent restart with it. Then
      `sudo k3s kubectl -n paintops rollout restart deploy/n8n`, which reads it only at start.
- [ ] SSH uses a key, not a password.
