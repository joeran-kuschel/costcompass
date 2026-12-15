---
paths:
  - "k8s/**"
  - "deploy.sh"
  - "Dockerfile"
  - ".dockerignore"
---

# Kubernetes and Docker

- Deploy with `./deploy.sh`, never `kubectl apply` for `k8s/app.yaml` or `k8s/migrate-job.yaml`: their image tag is the placeholder `IMAGE_TAG` (#174). The script works only with the `docker-desktop` context.
- Do not run `kubectl apply -f k8s/`: it would start the app before the migrations are done. Apply order: namespace, ConfigMap, Secret, roles ConfigMap and NetworkPolicy, Postgres, `./deploy.sh`, TLS Secret, Ingress.
- Migrations run as a Job (`k8s/migrate-job.yaml`, the `migrate` target of the Dockerfile), not on every request.
- The real `k8s/secret.yaml` is git-ignored; only the example is committed. The TLS Secret `costcompass-tls` is created by command, not a file.
- The app connects as the restricted user `costcompass_app`; the owner is used only by the migrations Job. A NetworkPolicy lets only the app and the Job reach Postgres.
- Configuration is `runtimeConfig` overridden by environment variables (`NUXT_DATABASE_URL`), so the same image runs locally and in the cluster.
- Plain YAML, no Kustomize or Helm until a second environment appears.
- Old images: `./k8s/clean-images.sh --dry-run` first. Backup and restore: `./k8s/backup-db.sh`, `./k8s/restore-db.sh <file>`, `./k8s/install-backup-job.sh`.
- Details: `documentation/backend/kubernetes.md`, `docker.md`, `health.md`, `ci.md`. Update them with the change.
