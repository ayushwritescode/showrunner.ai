#!/usr/bin/env bash
# Can this machine run the real app? Starts Docker when it is installed and does not run, as in the cloud, and changes nothing else.
. "$(dirname "$0")/lib.sh"
bad=0; no() { echo "NO  $*" >&2; bad=1; }
[ "$(uname -s)" = Linux ] || no "Linux is needed, this is $(uname -s)"
[ "$(uname -m)" = x86_64 ] || no "x86_64 is needed, this is $(uname -m)"
for t in git node docker ${TOOLS:-}; do command -v "$t" > /dev/null || no "$t is missing"; done
if ! docker info > /dev/null 2>&1 && command -v dockerd > /dev/null; then (dockerd > /tmp/dockerd.log 2>&1 &); for _ in $(seq 30); do docker info > /dev/null 2>&1 && break; sleep 1; done; fi
docker info > /dev/null 2>&1 || no "Docker does not run"
docker compose version --short 2> /dev/null | grep -Eq '^v?[2-9]' || no "Docker Compose 2 is missing"
disk=$(df -Pk . | awk 'NR==2 {print int($4/1048576)}'); [ "$disk" -ge "${MIN_DISK_GB:-8}" ] || no "$disk GB disk is free, ${MIN_DISK_GB:-8} are needed"
memory=$(awk '/MemTotal/ {print int($2/1048576)}' /proc/meminfo 2> /dev/null || echo 0)
limit=$(cat /sys/fs/cgroup/memory.max 2> /dev/null || echo max); if [ "$limit" != max ] && [ $((limit / 1073741824)) -lt "$memory" ]; then memory=$((limit / 1073741824)); fi
[ "$memory" -ge "${MIN_MEMORY_GB:-4}" ] || no "$memory GB memory, ${MIN_MEMORY_GB:-4} are needed"
if [ -n "${MAX_MAP_COUNT:-}" ]; then have=$(cat /proc/sys/vm/max_map_count 2> /dev/null || echo 0); [ "$have" -ge "$MAX_MAP_COUNT" ] || no "vm.max_map_count is $have, $MAX_MAP_COUNT is needed"; fi
if compose config --quiet > /dev/null 2>&1; then compose config --format json 2> /dev/null | tool stack-check || no "The stack is not safe to start"; else no "compose.yaml is not valid"; fi
[ "$bad" = 0 ] || fail "This machine cannot run the real app. Stop here: do not replace a needed service by a stand-in."
echo "Ready: $disk GB disk, $memory GB memory, stack $COMPOSE_PROJECT_NAME"
