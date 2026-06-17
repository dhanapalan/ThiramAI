#!/bin/sh
# Infrastructure health check script for all microservices
set -e

SERVICES="api-gateway:4000 company-service:4001 job-service:4002 candidate-service:4003 resume-service:4004 parsing-service:4005 pipeline-service:4006"

echo "=== Checking service health ==="

for svc in $SERVICES; do
  name=$(echo "$svc" | cut -d: -f1)
  port=$(echo "$svc" | cut -d: -f2)
  
  if curl -sf "http://$name:$port/health" > /dev/null 2>&1; then
    echo "[OK] $name ($port)"
  else
    echo "[FAIL] $name ($port)"
  fi
done
