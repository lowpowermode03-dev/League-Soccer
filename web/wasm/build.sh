#!/usr/bin/env bash
# Build the portable Wasm probe or the gated canonical match module.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd -- "${SCRIPT_DIR}/../.." && pwd)"
MODE="match"
BUILD_TYPE="Release"
CLEAN=0

usage() {
  cat <<'EOF'
Usage: web/wasm/build.sh [option]

  --match         Build league_soccer.js/.wasm (default; requires the canonical
                  match extraction and its simulation factory adapter)
  --probe         Build only league_soccer_portable_probe.js/.wasm to validate
                  Emscripten, embind, math and ball physics; NOT a playable match
  --native-check  Run portable smoke and Phase 2 wrapper contract tests (no emsdk)
  --debug         Use a Debug build with Emscripten assertions
  --release       Use a Release build (default)
  --clean         Remove this mode's generated build directory before building
  -h, --help      Show this help

Activate Emscripten (source emsdk/emsdk_env.sh) before --match or --probe.
Set LS_WASM_JOBS to control cmake --build parallelism.
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --match) MODE="match" ;;
    --probe) MODE="probe" ;;
    --native-check) MODE="native" ;;
    --debug) BUILD_TYPE="Debug" ;;
    --release) BUILD_TYPE="Release" ;;
    --clean) CLEAN=1 ;;
    -h|--help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

if [[ "${MODE}" == "native" ]]; then
  if [[ "${CLEAN}" -eq 1 ]]; then
    rm -rf -- "${SCRIPT_DIR}/build/native"
  fi
  exec "${SCRIPT_DIR}/scripts/native_smoke.sh"
fi

# Run the source gate first so the current extraction status is clear even on a
# machine where emsdk has not been installed yet.
GUARD_MODE="${MODE}"
if [[ "${MODE}" == "probe" ]]; then
  GUARD_MODE="portable"
fi
python3 "${SCRIPT_DIR}/scripts/check_headless.py" --root "${ROOT}" --mode "${GUARD_MODE}"

for tool in emcmake cmake python3; do
  if ! command -v "${tool}" >/dev/null 2>&1; then
    printf 'Required tool not found: %s\n' "${tool}" >&2
    printf 'Activate Emscripten with: source /path/to/emsdk/emsdk_env.sh\n' >&2
    exit 2
  fi
done

BUILD_DIR="${SCRIPT_DIR}/build/${MODE}/${BUILD_TYPE}"
if [[ "${CLEAN}" -eq 1 ]]; then
  case "${BUILD_DIR}" in
    "${SCRIPT_DIR}"/build/*) rm -rf -- "${BUILD_DIR}" ;;
    *) printf 'Refusing to clean unexpected path: %s\n' "${BUILD_DIR}" >&2; exit 2 ;;
  esac
fi

PROBE=OFF
MATCH=OFF
TARGET="league_soccer_web"
ARTIFACT_NAME="league_soccer"
if [[ "${MODE}" == "probe" ]]; then
  PROBE=ON
  TARGET="league_soccer_portable_probe"
  ARTIFACT_NAME="league_soccer_portable_probe"
else
  MATCH=ON
fi

emcmake cmake -S "${SCRIPT_DIR}" -B "${BUILD_DIR}" \
  -DCMAKE_BUILD_TYPE="${BUILD_TYPE}" \
  -DLS_WASM_BUILD_PROBE="${PROBE}" \
  -DLS_WASM_BUILD_MATCH="${MATCH}" \
  -DPython3_EXECUTABLE="$(command -v python3)"

BUILD_ARGS=(--target "${TARGET}" --parallel)
if [[ -n "${LS_WASM_JOBS:-}" ]]; then
  BUILD_ARGS=(--target "${TARGET}" --parallel "${LS_WASM_JOBS}")
fi
cmake --build "${BUILD_DIR}" "${BUILD_ARGS[@]}"

for extension in js wasm; do
  if [[ ! -f "${BUILD_DIR}/dist/${ARTIFACT_NAME}.${extension}" ]]; then
    printf 'Expected build artifact is missing: %s\n' \
      "${BUILD_DIR}/dist/${ARTIFACT_NAME}.${extension}" >&2
    exit 1
  fi
done

printf '\nWasm artifacts: %s\n' "${BUILD_DIR}/dist"
find "${BUILD_DIR}/dist" -maxdepth 1 -type f \( -name '*.js' -o -name '*.wasm' \) -print

if [[ "${MODE}" == "probe" ]]; then
  printf '\nProbe only: this output does not contain initMatch or a playable 22-player simulation.\n'
fi
