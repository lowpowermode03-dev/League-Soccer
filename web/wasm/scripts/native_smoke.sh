#!/usr/bin/env bash
# Compile and run the reusable source slice without Emscripten or desktop deps.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
WASM_DIR="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
ROOT="$(cd -- "${WASM_DIR}/../.." && pwd)"
BUILD_DIR="${WASM_DIR}/build/native"
mkdir -p "${BUILD_DIR}"

python3 "${SCRIPT_DIR}/check_headless.py" --root "${ROOT}" --mode portable
python3 "${SCRIPT_DIR}/check_headless.py" --root "${ROOT}" --mode wrapper

ALL_SOURCES=()
while IFS= read -r source; do
  ALL_SOURCES+=("${source}")
done < <(python3 - "${ROOT}" <<'PY'
import re
import sys
from pathlib import Path
root = Path(sys.argv[1])
text = (root / "src/simulation/portable_sources.cmake").read_text()
match = re.search(r"set\(\s*LEAGUE_SOCCER_PORTABLE_SOURCES\s+(.*?)\n\)", text, re.S)
if not match:
    raise SystemExit("Could not parse portable source manifest")
for relative in re.findall(r"\$\{LEAGUE_SOCCER_ROOT\}/([^\"\s]+)", match.group(1)):
    print(root / relative)
PY
)

C_OBJECTS=()
CPP_SOURCES=()
for source in "${ALL_SOURCES[@]}"; do
  case "${source}" in
    *.c)
      object="${BUILD_DIR}/$(basename -- "${source}").o"
      "${CC:-cc}" -std=c99 -O2 -I"${ROOT}/src" -c "${source}" -o "${object}"
      C_OBJECTS+=("${object}")
      ;;
    *)
      CPP_SOURCES+=("${source}")
      ;;
  esac
done

"${CXX:-c++}" -std=c++17 -O2 -DLEAGUE_SOCCER_PORTABLE=1 \
  -I"${ROOT}/src" -I"${WASM_DIR}/include" \
  "${WASM_DIR}/tests/portable_smoke.cpp" \
  "${CPP_SOURCES[@]}" "${C_OBJECTS[@]}" \
  -o "${BUILD_DIR}/portable_smoke"

"${BUILD_DIR}/portable_smoke"

# Phase 2's portable wrapper is tested with an explicit fake backend. This
# validates the ABI/clock/input boundary only; it is not a match simulation.
"${CXX:-c++}" -std=c++17 -O2 -Wall -Wextra -Werror \
  -I"${ROOT}/src" -I"${WASM_DIR}/include" \
  "${WASM_DIR}/src/engine_core.cpp" \
  "${WASM_DIR}/tests/engine_core_test.cpp" \
  -o "${BUILD_DIR}/engine_core_test"

"${BUILD_DIR}/engine_core_test"
