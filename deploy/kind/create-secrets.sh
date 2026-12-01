#!/usr/bin/env bash
# Creates the Secrets of the local cluster with random values. The values are
# never written to a file or shown, and nothing here belongs in git.
#
# Usage: bash deploy/kind/create-secrets.sh
set -euo pipefail

namespace=watch-shop

# The database password is stored in the data volume when PostgreSQL first starts.
# Replacing the Secret later would only lock the API out.
for secret in postgres-credentials watch-shop-secrets; do
  if [ -n "$(kubectl -n "$namespace" get secret "$secret" --ignore-not-found -o name)" ]; then
    echo "Secret $secret already exists; nothing was changed." >&2
    exit 1
  fi
done

# Hexadecimal, so the password needs no escaping inside the connection string.
password="$(openssl rand -hex 24)"
jwt_secret="$(openssl rand -hex 48)"

# Sent on standard input: command line arguments can be read by other processes.
# "create", not "apply", which would copy the values into an annotation.
kubectl -n "$namespace" create -f - <<EOF
apiVersion: v1
kind: Secret
metadata:
  name: postgres-credentials
stringData:
  POSTGRES_PASSWORD: $password
---
apiVersion: v1
kind: Secret
metadata:
  name: watch-shop-secrets
stringData:
  DATABASE_URL: postgresql://watchshop:$password@postgres:5432/watchshop
  JWT_SECRET: $jwt_secret
EOF
