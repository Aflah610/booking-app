#!/bin/bash
# Runs every few minutes on the server (systemd timer). Deploys main once GitHub's tests have passed for it.
# If the new version doesn't become healthy (for example its database migration failed), the previous image is put
# back and that commit is not tried again until a newer commit arrives or `deploy.sh --force` is run.
set -euo pipefail
cd /opt/mindlap/src
git fetch -q origin main
NEW=$(git rev-parse origin/main)
CUR=$(cat /opt/mindlap/deployed 2>/dev/null || echo none)
FAILED=$(cat /opt/mindlap/failed 2>/dev/null || echo none)
[ "$NEW" = "$CUR" ] && [ "${1:-}" != "--force" ] && exit 0
[ "$NEW" = "$FAILED" ] && [ "${1:-}" != "--force" ] && exit 0
if [ "${1:-}" != "--force" ]; then
  RESULT=$(curl -fsS "https://api.github.com/repos/Aflah610/booking-app/commits/$NEW/check-runs?check_name=check" \
    | python3 -c 'import json,sys; r=json.load(sys.stdin)["check_runs"]; print(r[0]["conclusion"] if r else "missing")')
  if [ "$RESULT" != "success" ]; then echo "$(date -Is) $NEW tests: $RESULT, not deploying"; exit 0; fi
fi

healthy() {
  for i in $(seq 1 30); do
    if docker compose -p mindlap exec -T app wget -qO- http://127.0.0.1:3000/api/v1/health 2>/dev/null | grep -q '"ok"'; then return 0; fi
    sleep 5
  done
  return 1
}

# Keep the running version so it can be put back.
docker image inspect mindlap-booking:latest >/dev/null 2>&1 && docker tag mindlap-booking:latest mindlap-booking:previous
git checkout -q --force "$NEW"
cd deploy/aws
docker compose -p mindlap build app
docker compose -p mindlap up -d
if healthy; then
  echo "$NEW" > /opt/mindlap/deployed; rm -f /opt/mindlap/failed
  echo "$(date -Is) deployed $NEW"; docker image prune -f >/dev/null; exit 0
fi

echo "$NEW" > /opt/mindlap/failed
docker compose -p mindlap logs --tail 40 app 2>&1 | sed 's/^/  /' || true
if docker image inspect mindlap-booking:previous >/dev/null 2>&1; then
  docker tag mindlap-booking:previous mindlap-booking:latest
  docker compose -p mindlap up -d --no-build
  if healthy; then echo "$(date -Is) $NEW unhealthy; rolled back to the previous version ($CUR)"; exit 1; fi
fi
echo "$(date -Is) $NEW unhealthy and the previous version could not be restored"; exit 1
