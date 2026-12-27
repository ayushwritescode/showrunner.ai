#!/usr/bin/env bash
# The address of the running app, or of another port of its gateway: address.sh [port]
. "$(dirname "$0")/lib.sh"
echo "http://$(compose port gateway "${1:-8080}")"
