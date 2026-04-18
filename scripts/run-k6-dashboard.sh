#!/usr/bin/env sh
set -eu

script_path="${1:-${K6_SCRIPT:-}}"

if [ -z "$script_path" ]; then
  echo "Usage: npm run k6:dashboard -- <script.js>"
  echo "Or:    K6_SCRIPT=<script.js> npm run k6:dashboard"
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
json_output="${K6_JSON_OUTPUT:-$results_dir/k6-results-$timestamp.json}"
html_report="${K6_HTML_REPORT:-$results_dir/k6-dashboard-report-$timestamp.html}"
events_output="${K6_DASHBOARD_EVENTS:-$results_dir/k6-dashboard-events-$timestamp.ndjson}"
dashboard_host="${K6_DASHBOARD_HOST:-127.0.0.1}"
dashboard_port="${K6_DASHBOARD_PORT:-5665}"
dashboard_open="${K6_DASHBOARD_OPEN:-true}"

mkdir -p "$results_dir"

echo "Starting xk6-dashboard at http://$dashboard_host:$dashboard_port/"
echo "Writing JSONL output to $json_output"
echo "Writing dashboard events to $events_output"
echo "Writing HTML dashboard report to $html_report"

"$k6_bin" run \
  --out "json=$json_output" \
  --out "dashboard=host=$dashboard_host&port=$dashboard_port&open=$dashboard_open&export=$html_report&record=$events_output" \
  "$script_path"
