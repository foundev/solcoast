#!/usr/bin/env bash
# Sol Coast — Automated Dev, Blender 3D, Neural TTS Voice, & GLB Optimization Tooling Setup
#
# Installs and verifies all tools needed to develop, build, test, sculpt Blender GLB models,
# optimize/Draco-compress assets, and synthesize neural TTS voice-overs & SFX for Sol Coast.
#
# Usage:
#   bash scripts/setup-tools.sh                 # Install core tools (Node, Blender, ffmpeg, edge-tts, gltf-transform, npm deps)
#   bash scripts/setup-tools.sh --with-playwright # Also install Playwright + headless Chromium for scripts/visual-inspect.mjs
#   bash scripts/setup-tools.sh --check         # Verify installed tool versions without modifying anything
#
# Notes:
#   - In disposable Linux containers (e.g., Mjolnir / Ubuntu 24.04), run this once per fresh container.
#   - Python TTS packages live in ~/.cache/solcoast/venv (0700).
#   - GLB optimizer packages live in ~/.cache/solcoast/gltf-opt (0700).
#   - Optional Playwright lives in ~/.cache/solcoast/pw (0700).

set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
CACHE_ROOT="${SOLCOAST_CACHE_DIR:-$HOME/.cache/solcoast}"
VENV_DIR="${SOLCOAST_VENV_DIR:-$CACHE_ROOT/venv}"
GLTF_OPT_DIR="${SOLCOAST_GLTF_OPT_DIR:-$CACHE_ROOT/gltf-opt}"
PW_DIR="${SOLCOAST_PW_DIR:-$CACHE_ROOT/pw}"

WITH_PLAYWRIGHT=0
CHECK_ONLY=0
SKIP_NPM=0

for arg in "$@"; do
  case "$arg" in
    --with-playwright) WITH_PLAYWRIGHT=1 ;;
    --check)           CHECK_ONLY=1 ;;
    --skip-npm)        SKIP_NPM=1 ;;
    -h|--help)
      sed -n '2,18p' "$0"
      exit 0
      ;;
    *)
      echo "[setup-tools] Unknown option: $arg" >&2
      exit 1
      ;;
  esac
done

log()  { printf '\033[1;36m[setup-tools]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[setup-tools]\033[0m %s\n' "$*" >&2; }
ok()   { printf '\033[1;32m[setup-tools]\033[0m %s\n' "$*"; }

# Resolve privilege escalation helper (root in containers, sudo elsewhere)
SUDO=""
if [ "$(id -u)" -ne 0 ]; then
  if command -v sudo >/dev/null 2>&1; then
    SUDO="sudo"
  else
    warn "Not running as root and sudo is unavailable; system package installs may be skipped."
  fi
fi

has_cmd() { command -v "$1" >/dev/null 2>&1; }

node_major() {
  if has_cmd node; then
    node -v | sed -E 's/^v([0-9]+).*/\1/'
  else
    echo "0"
  fi
}

print_status() {
  echo ""
  log "=== Sol Coast Tooling Status ==="
  printf "  %-18s %s\n" "node:"      "$(has_cmd node && node -v || echo 'MISSING')"
  printf "  %-18s %s\n" "npm:"       "$(has_cmd npm && npm -v || echo 'MISSING')"
  printf "  %-18s %s\n" "blender:"   "$(has_cmd blender && blender --version 2>/dev/null | head -n1 || echo 'MISSING')"
  printf "  %-18s %s\n" "ffmpeg:"    "$(has_cmd ffmpeg && ffmpeg -version 2>/dev/null | head -n1 | cut -d' ' -f1-3 || echo 'MISSING')"
  printf "  %-18s %s\n" "python3:"   "$(has_cmd python3 && python3 --version || echo 'MISSING')"
  if [ -x "$VENV_DIR/bin/python" ]; then
    local tts_ver
    tts_ver="$("$VENV_DIR/bin/python" -c "import edge_tts, numpy, scipy, PIL; print('edge-tts + numpy + scipy + PIL OK')" 2>/dev/null || echo 'INCOMPLETE')"
    printf "  %-18s %s (%s)\n" "tts venv:" "$tts_ver" "$VENV_DIR"
  else
    printf "  %-18s %s\n" "tts venv:" "MISSING ($VENV_DIR)"
  fi
  if [ -d "$GLTF_OPT_DIR/node_modules/@gltf-transform/core" ]; then
    printf "  %-18s %s (%s)\n" "gltf-transform:" "OK" "$GLTF_OPT_DIR"
  else
    printf "  %-18s %s\n" "gltf-transform:" "MISSING ($GLTF_OPT_DIR)"
  fi
  if [ -d "$REPO_ROOT/node_modules" ]; then
    printf "  %-18s %s\n" "node_modules:" "OK ($REPO_ROOT/node_modules)"
  else
    printf "  %-18s %s\n" "node_modules:" "MISSING"
  fi
  if [ -d "$PW_DIR/node_modules/playwright" ]; then
    printf "  %-18s %s (%s)\n" "playwright:" "OK" "$PW_DIR"
  else
    printf "  %-18s %s\n" "playwright:" "optional (pass --with-playwright)"
  fi
  echo ""
}

if [ "$CHECK_ONLY" -eq 1 ]; then
  print_status
  exit 0
fi

# 1. System packages (Ubuntu / Debian apt-get)
if has_cmd apt-get; then
  export DEBIAN_FRONTEND=noninteractive
  NEED_APT=()

  has_cmd curl    || NEED_APT+=(curl ca-certificates gnupg)
  has_cmd blender || NEED_APT+=(blender)
  has_cmd ffmpeg  || NEED_APT+=(ffmpeg)
  has_cmd python3 || NEED_APT+=(python3)
  dpkg -s python3-venv  >/dev/null 2>&1 || NEED_APT+=(python3-venv)
  dpkg -s python3-pip   >/dev/null 2>&1 || NEED_APT+=(python3-pip)
  dpkg -s python3-numpy >/dev/null 2>&1 || NEED_APT+=(python3-numpy)
  dpkg -s python3-scipy >/dev/null 2>&1 || NEED_APT+=(python3-scipy)
  dpkg -s python3-pil   >/dev/null 2>&1 || NEED_APT+=(python3-pil)

  if [ "${#NEED_APT[@]}" -gt 0 ]; then
    log "Installing apt packages: ${NEED_APT[*]}"
    $SUDO apt-get update -qq
    $SUDO apt-get install -y --no-install-recommends "${NEED_APT[@]}"
  else
    ok "Base apt packages (blender, ffmpeg, python3, venv, numpy, scipy, pil) already installed."
  fi

  # Install Node.js 22 LTS if missing or < 22 (Vitest 5 + Vite 6 + gltf-transform require Node >= 22.12)
  if [ "$(node_major)" -lt 22 ]; then
    NODE_VER="${SOLCOAST_NODE_VERSION:-22.16.0}"
    ARCH="$(uname -m)"
    case "$ARCH" in
      x86_64)  NODE_ARCH="x64" ;;
      aarch64|arm64) NODE_ARCH="arm64" ;;
      *) warn "Unsupported arch $ARCH for official Node tarball"; NODE_ARCH="" ;;
    esac
    if [ -n "$NODE_ARCH" ]; then
      NODE_PREFIX="/usr/local"
      [ -w "$NODE_PREFIX" ] || NODE_PREFIX="$HOME/.local"
      mkdir -p "$NODE_PREFIX"
      NODE_TARBALL="node-v${NODE_VER}-linux-${NODE_ARCH}.tar.xz"
      NODE_URL="https://nodejs.org/dist/v${NODE_VER}/${NODE_TARBALL}"
      log "Installing Node.js v${NODE_VER} (${NODE_ARCH}) into ${NODE_PREFIX}..."
      TMP_NODE_DIR="$(mktemp -d)"
      if curl -fsSL "$NODE_URL" -o "$TMP_NODE_DIR/$NODE_TARBALL"; then
        tar -xJf "$TMP_NODE_DIR/$NODE_TARBALL" -C "$NODE_PREFIX" --strip-components=1
        export PATH="$NODE_PREFIX/bin:$PATH"
        hash -r
        ok "Installed Node.js $(node -v) & npm $(npm -v)."
      else
        warn "Failed to download Node.js v${NODE_VER} from $NODE_URL; falling back to distro nodejs."
        $SUDO apt-get install -y --no-install-recommends nodejs npm
      fi
      rm -rf "$TMP_NODE_DIR"
    fi
  else
    ok "Node.js $(node -v) already installed."
  fi
else
  warn "apt-get not found; assuming non-Debian host. Please ensure node>=20, blender>=4.0, ffmpeg, and python3 are on PATH."
fi

# 2. Private cache directory for Python TTS venv & gltf-transform (mode 700, required by scripts/lib/safe-net.mjs)
mkdir -p -m 700 "$CACHE_ROOT"
chmod 700 "$CACHE_ROOT"

# 3. Python virtualenv for neural TTS (edge-tts) + DSP (numpy, scipy, pillow)
if [ ! -x "$VENV_DIR/bin/python" ]; then
  log "Creating Python TTS virtualenv at $VENV_DIR..."
  python3 -m venv --system-site-packages "$VENV_DIR"
fi
chmod 700 "$VENV_DIR"

if ! "$VENV_DIR/bin/python" -c "import edge_tts, numpy, scipy, PIL" >/dev/null 2>&1; then
  log "Installing edge-tts, numpy, scipy, pillow into $VENV_DIR..."
  "$VENV_DIR/bin/pip" install --quiet --upgrade pip
  "$VENV_DIR/bin/pip" install --quiet edge-tts numpy scipy pillow
else
  ok "Python TTS venv already has edge-tts, numpy, scipy, pillow."
fi

# Expose convenience wrappers in /usr/local/bin (or ~/.local/bin) so Python resolves pyvenv.cfg properly
BIN_TARGET="/usr/local/bin"
if [ ! -w "$BIN_TARGET" ]; then
  BIN_TARGET="$HOME/.local/bin"
  mkdir -p "$BIN_TARGET"
fi
rm -f "$BIN_TARGET/solcoast-python" "$BIN_TARGET/edge-tts"
cat > "$BIN_TARGET/solcoast-python" <<EOF
#!/usr/bin/env bash
exec "$VENV_DIR/bin/python" "\$@"
EOF
chmod +x "$BIN_TARGET/solcoast-python"
cat > "$BIN_TARGET/edge-tts" <<EOF
#!/usr/bin/env bash
exec "$VENV_DIR/bin/edge-tts" "\$@"
EOF
chmod +x "$BIN_TARGET/edge-tts"

# 4. Private gltf-transform toolchain for scripts/optimize-glbs.mjs & Draco compression
mkdir -p -m 700 "$GLTF_OPT_DIR"
chmod 700 "$GLTF_OPT_DIR"
if [ ! -d "$GLTF_OPT_DIR/node_modules/@gltf-transform/core" ]; then
  log "Installing @gltf-transform + draco3dgltf + meshoptimizer into $GLTF_OPT_DIR..."
  npm install --prefix "$GLTF_OPT_DIR" --no-audit --no-fund \
    @gltf-transform/core \
    @gltf-transform/extensions \
    @gltf-transform/functions \
    draco3dgltf \
    meshoptimizer
else
  ok "gltf-transform cache already present at $GLTF_OPT_DIR."
fi

# 5. Optional Playwright + Chromium for visual-inspect.mjs
if [ "$WITH_PLAYWRIGHT" -eq 1 ]; then
  mkdir -p -m 700 "$PW_DIR"
  chmod 700 "$PW_DIR"
  if [ ! -d "$PW_DIR/node_modules/playwright" ]; then
    log "Installing Playwright + Chromium into $PW_DIR..."
    npm install --prefix "$PW_DIR" --no-audit --no-fund playwright
    "$PW_DIR/node_modules/.bin/playwright" install chromium
    if has_cmd apt-get; then
      "$PW_DIR/node_modules/.bin/playwright" install-deps chromium || true
    fi
  else
    ok "Playwright already installed at $PW_DIR."
  fi
fi

# 6. Project npm dependencies
if [ "$SKIP_NPM" -eq 0 ] && [ ! -d "$REPO_ROOT/node_modules" ]; then
  log "Installing Sol Coast npm dependencies in $REPO_ROOT..."
  (cd "$REPO_ROOT" && npm ci --no-audit --no-fund || npm install --no-audit --no-fund)
fi

print_status
ok "All Sol Coast tools are ready!"
echo "  Run Blender script:  blender --background --python scripts/generate-blender-<name>.py"
echo "  Run TTS generator:   solcoast-python scripts/generate-npc-voices.py"
echo "  Run police audio:    solcoast-python scripts/generate-police-audio.py"
echo "  Optimize GLBs:       node scripts/optimize-glbs.mjs"
echo "  Run tests & build:   npm test && npm run build"
