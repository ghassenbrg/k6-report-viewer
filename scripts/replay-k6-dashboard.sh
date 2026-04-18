#!/usr/bin/env sh
set -eu

json_input="${1:-}"

if [ -z "$json_input" ]; then
  echo "Usage: npm run k6:dashboard:replay -- <k6-json-output.json>"
  exit 1
fi

k6_bin="${K6_DASHBOARD_BIN:-$(command -v k6-dashboard 2>/dev/null || printf '%s/.local/bin/k6-dashboard' "$HOME")}"

if [ ! -x "$k6_bin" ]; then
  echo "Missing $k6_bin"
  echo "Run: npm run xk6-dashboard:install"
  echo "Or set K6_DASHBOARD_BIN=/path/to/k6-dashboard"
  exit 1
fi

results_dir="${K6_RESULTS_DIR:-k6-results}"
timestamp="$(date +%Y%m%d-%H%M%S)"
events_output="${K6_DASHBOARD_EVENTS:-$results_dir/k6-dashboard-events-$timestamp.ndjson}"
html_report="${K6_HTML_REPORT:-$results_dir/k6-dashboard-report-$timestamp.html}"
dashboard_host="${K6_DASHBOARD_HOST:-127.0.0.1}"
dashboard_port="${K6_DASHBOARD_PORT:-5665}"
dashboard_period="${K6_DASHBOARD_PERIOD:-1s}"

mkdir -p "$results_dir"

echo "Aggregating $json_input into $events_output with period $dashboard_period"
"$k6_bin" x dashboard aggregate --period "$dashboard_period" "$json_input" "$events_output"

echo "Replaying xk6-dashboard at http://$dashboard_host:$dashboard_port/"
"$k6_bin" x dashboard replay \
  --host "$dashboard_host" \
  --port "$dashboard_port" \
  --open \
  --export "$html_report" \
  "$events_output"
