{{/* Labels on every object: which app, which part, which release. */}}
{{- define "paintops.labels" -}}
app.kubernetes.io/name: paintops
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end -}}

{{/* Selector of one component: include "paintops.selector" (list . "api") */}}
{{- define "paintops.selector" -}}
app.kubernetes.io/instance: {{ (index . 0).Release.Name }}
app.kubernetes.io/component: {{ index . 1 }}
{{- end -}}

{{/* A web UI's address from the browser: include "paintops.url" (list . "grafana") */}}
{{- define "paintops.url" -}}
http://{{ index (index . 0).Values.ingress.hosts (index . 1) }}:{{ (index . 0).Values.ingress.port }}
{{- end -}}

{{/* Where people open the control room. */}}
{{- define "paintops.uiOrigin" -}}
{{- if .Values.public.enabled }}{{ required "public.uiOrigin is required (https://<project>.vercel.app)" .Values.public.uiOrigin }}
{{- else }}{{ include "paintops.url" (list . "app") }}{{ end -}}
{{- end -}}

{{/* Postgres URL for SQLAlchemy, built from the env vars POSTGRES_* in the container. */}}
{{- define "paintops.databaseUrl" -}}
- name: DATABASE_URL
  value: postgresql+psycopg://$(POSTGRES_USER):$(POSTGRES_PASSWORD)@postgres:5432/$(POSTGRES_DB)
{{- end -}}

{{/* The PaintOps settings, and the checksums that roll the Pods when they change. */}}
{{- define "paintops.envFrom" -}}
- configMapRef: {name: paintops-config}
- secretRef: {name: paintops-secrets}
{{- end -}}
{{- define "paintops.configChecksum" -}}
checksum/config: {{ include (print .Template.BasePath "/config.yaml") . | sha256sum }}
{{- end -}}

{{/* Pod settings shared by the PaintOps containers. */}}
{{- define "paintops.podDefaults" -}}
# No <SERVICE>_PORT=tcp://... variables: they clash with settings (EQUIPMENT_AGENT_PORT).
enableServiceLinks: false
{{- end -}}

{{/* Wait until the init Job has written the index (API and workers). */}}
{{- define "paintops.waitForInit" -}}
- name: wait-for-init
  image: busybox:1.37
  command: ["sh", "-c", "until [ -f /var/lib/paintops/.init-done ]; do echo waiting for the init Job; sleep 3; done"]
  volumeMounts:
    - {name: index, mountPath: /var/lib/paintops}
{{- end -}}
