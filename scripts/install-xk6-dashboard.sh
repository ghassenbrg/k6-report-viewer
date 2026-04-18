#!/usr/bin/env sh
set -eu

version="${XK6_DASHBOARD_VERSION:-v0.8.1}"
os_name="$(uname -s | tr '[:upper:]' '[:lower:]')"
arch_name="$(uname -m)"

case "$os_name" in
  darwin|linux) ;;
  *)
    echo "Unsupported OS: $os_name"
    exit 1
    ;;
esac

case "$arch_name" in
  arm64|aarch64) arch_name="arm64" ;;
  x86_64|amd64) arch_name="amd64" ;;
  *)
    echo "Unsupported architecture: $arch_name"
    exit 1
    ;;
esac

asset="xk6-dashboard_${version}_${os_name}_${arch_name}.tar.gz"
url="https://github.com/grafana/xk6-dashboard/releases/download/${version}/${asset}"
tmp_dir="${TMPDIR:-/tmp}/xk6-dashboard-install-$$"
install_dir="${XK6_DASHBOARD_INSTALL_DIR:-$HOME/.local/bin}"
profile_snippet_dir="$HOME/.zshrc.d"
profile_snippet="$profile_snippet_dir/k6-dashboard.zsh"

mkdir -p "$tmp_dir" "$install_dir"

echo "Downloading $url"
curl -L --fail -o "$tmp_dir/$asset" "$url"
tar -xzf "$tmp_dir/$asset" -C "$tmp_dir"
install -m 0755 "$tmp_dir/xk6-dashboard_${version}_${os_name}_${arch_name}/k6" "$install_dir/k6-dashboard"
rm -rf "$tmp_dir"

if [ "$install_dir" = "$HOME/.local/bin" ]; then
  mkdir -p "$profile_snippet_dir"
  cat > "$profile_snippet" <<'EOF'
case ":$PATH:" in
  *:"$HOME/.local/bin":*) ;;
  *) export PATH="$HOME/.local/bin:$PATH" ;;
esac
EOF
fi

if [ -d /opt/homebrew/bin ] && [ -w /opt/homebrew/bin ]; then
  ln -sf "$install_dir/k6-dashboard" /opt/homebrew/bin/k6-dashboard
fi

echo "Installed k6-dashboard to $install_dir/k6-dashboard"
if ! command -v k6-dashboard >/dev/null 2>&1; then
  echo "Add this to your shell PATH for direct access:"
  echo "  export PATH=\"$install_dir:\$PATH\""
fi

"$install_dir/k6-dashboard" version
