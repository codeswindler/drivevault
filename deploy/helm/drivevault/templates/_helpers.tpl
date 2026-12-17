{{- define "drivevault.labels" -}}
app.kubernetes.io/part-of: drivevault
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ .Chart.Name }}-{{ .Chart.Version }}
{{- end }}

{{- define "drivevault.selector" -}}
app.kubernetes.io/name: {{ .name }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
{{- end }}

{{- define "drivevault.image" -}}
{{ .root.Values.image.registry }}{{ .image }}:{{ .root.Values.image.tag }}
{{- end }}

{{- define "drivevault.secretName" -}}
{{ .Values.existingSecret | default "drivevault-secrets" }}
{{- end }}

{{/* Hardened defaults shared by every DriveVault container. */}}
{{- define "drivevault.podSecurity" -}}
runAsNonRoot: true
seccompProfile:
  type: RuntimeDefault
{{- end }}

{{- define "drivevault.containerSecurity" -}}
allowPrivilegeEscalation: false
readOnlyRootFilesystem: true
capabilities:
  drop: ["ALL"]
{{- end }}

{{- define "drivevault.secretEnv" -}}
- name: {{ .env }}
  valueFrom:
    secretKeyRef:
      name: {{ include "drivevault.secretName" .root }}
      key: {{ .key }}
{{- end }}
