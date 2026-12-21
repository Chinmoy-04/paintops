{{- define "paintops.prometheusConfig" -}}
{{- $ns := .Release.Namespace -}}
global:
  scrape_interval: 15s
  evaluation_interval: 15s
scrape_configs:
  # Every Pod in this namespace annotated prometheus.io/scrape: "true" (the API and
  # worker Pods), one target per Pod: each has its own counters. The job is the
  # Pod's component (api, worker), and the pod label says which one.
  - job_name: paintops-pods
    kubernetes_sd_configs:
      - role: pod
        namespaces: {names: [{{ $ns }}]}
    relabel_configs:
      - source_labels: [__meta_kubernetes_pod_annotation_prometheus_io_scrape]
        regex: "true"
        action: keep
      - source_labels: [__address__, __meta_kubernetes_pod_annotation_prometheus_io_port]
        regex: ([^:]+)(?::\d+)?;(\d+)
        replacement: $1:$2
        target_label: __address__
      - source_labels: [__meta_kubernetes_pod_label_app_kubernetes_io_component]
        target_label: job
      - source_labels: [__meta_kubernetes_pod_name]
        target_label: pod
    metric_relabel_configs:
      # The plant gauges (counted from the database) are the same on every API Pod:
      # they come once, from the Service, in the next job. The API Pods' run gauge
      # is 0 (the workers run the graphs and report their own).
      - source_labels: [job, __name__]
        regex: api;paintops_(investigations|tickets|inspection_events|booth_reading|runs_in_progress)
        action: drop
  # One target through the API Service: one Pod answers each scrape. Only the plant
  # gauges are kept, so the Compose dashboards' sum() still counts each row once.
  - job_name: paintops-plant
    static_configs:
      - targets: ["api:8000"]
    metric_relabel_configs:
      - source_labels: [__name__]
        regex: paintops_(investigations|tickets|inspection_events|booth_reading)
        action: keep
  # Container CPU and memory of every Pod in this namespace, from each node's kubelet
  # (cAdvisor). The kubelet's certificate is self-signed on kind.
  - job_name: kubernetes-cadvisor
    scheme: https
    metrics_path: /metrics/cadvisor
    tls_config: {insecure_skip_verify: true}
    authorization:
      credentials_file: /var/run/secrets/kubernetes.io/serviceaccount/token
    kubernetes_sd_configs:
      - role: node
    metric_relabel_configs:
      - source_labels: [namespace]
        regex: {{ $ns }}
        action: keep
      - source_labels: [__name__]
        regex: container_(cpu_usage_seconds_total|memory_working_set_bytes|cpu_cfs_throttled_periods_total|cpu_cfs_periods_total)
        action: keep
  - job_name: prometheus
    static_configs:
      - targets: ["localhost:9090"]
{{- end -}}
