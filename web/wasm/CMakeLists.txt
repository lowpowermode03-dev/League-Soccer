cmake_minimum_required(VERSION 3.14)
project(LeagueSoccerWasm LANGUAGES C CXX)

set(LEAGUE_SOCCER_ROOT "${CMAKE_CURRENT_LIST_DIR}/../.." CACHE PATH
  "League-Soccer repository root"
)
get_filename_component(LEAGUE_SOCCER_ROOT "${LEAGUE_SOCCER_ROOT}" ABSOLUTE)

option(LS_WASM_BUILD_PROBE "Build the portable physics/embind toolchain probe" ON)
option(LS_WASM_BUILD_MATCH "Build the full extracted match engine and embind API" OFF)

if(NOT LS_WASM_BUILD_PROBE AND NOT LS_WASM_BUILD_MATCH)
  message(STATUS "No Wasm executable requested; only the portable static library will be configured.")
endif()
if((LS_WASM_BUILD_PROBE OR LS_WASM_BUILD_MATCH) AND NOT EMSCRIPTEN)
  message(FATAL_ERROR
    "Wasm targets require Emscripten. Activate emsdk and configure through web/wasm/build.sh "
    "(which uses emcmake), or set both LS_WASM_BUILD_PROBE and LS_WASM_BUILD_MATCH to OFF "
    "for a native portable-library configure."
  )
endif()

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

find_package(Python3 REQUIRED COMPONENTS Interpreter)

function(ls_wasm_check_headless mode)
  execute_process(
    COMMAND "${Python3_EXECUTABLE}" "${CMAKE_CURRENT_LIST_DIR}/scripts/check_headless.py"
            --root "${LEAGUE_SOCCER_ROOT}" --mode "${mode}"
    RESULT_VARIABLE check_result
    OUTPUT_VARIABLE check_output
    ERROR_VARIABLE check_error
  )
  if(NOT check_result EQUAL 0)
    message(FATAL_ERROR
      "The ${mode} headless dependency gate failed. No Wasm target will be generated.\n"
      "${check_output}\n${check_error}"
    )
  endif()
  message(STATUS "${check_output}")
endfunction()

# Check the Phase 2 boundary even for native-only configuration. This mode does
# not include the coupled legacy match manifest and is not a full-match pass.
ls_wasm_check_headless(wrapper)

if(LS_WASM_BUILD_PROBE)
  ls_wasm_check_headless(portable)
endif()
if(LS_WASM_BUILD_MATCH)
  # Intentional Phase 1 gate: the current canonical Match/Humanoid sources still
  # include desktop services. Do not bypass this check with SDL/OpenGL ports.
  ls_wasm_check_headless(match)
  if(NOT EXISTS "${LEAGUE_SOCCER_ROOT}/src/simulation/api/canonical_match_simulation.cpp")
    message(FATAL_ERROR
      "The Phase 2 wrapper is present, but the canonical simulation adapter is not. "
      "Extract the legacy match behind src/simulation/api/match_simulation.hpp and "
      "provide canonical_match_simulation.cpp; do not substitute the portable probe."
    )
  endif()
  set(LEAGUE_SOCCER_BUILD_MATCH_SIMULATION ON CACHE BOOL "" FORCE)
endif()

if(EMSCRIPTEN)
  # Legacy code uses C++ exceptions. This directory property is set before
  # add_subdirectory so the portable and extracted simulation targets inherit it.
  add_compile_options(-fexceptions)
endif()

add_subdirectory(
  "${LEAGUE_SOCCER_ROOT}/src/simulation"
  "${CMAKE_BINARY_DIR}/league-soccer-simulation"
)

# The wrapper core is deliberately independent of emscripten so its clock,
# input, and snapshot behavior can be tested natively. The embind adapter is
# added only to the gated full-match executable below.
add_library(league_soccer_engine_core STATIC src/engine_core.cpp)
add_library(LeagueSoccer::engine_core ALIAS league_soccer_engine_core)
target_include_directories(league_soccer_engine_core
  PUBLIC "${CMAKE_CURRENT_LIST_DIR}/include"
  PUBLIC "${LEAGUE_SOCCER_ROOT}/src"
)
target_compile_features(league_soccer_engine_core PUBLIC cxx_std_17)
set_target_properties(league_soccer_engine_core PROPERTIES
  CXX_EXTENSIONS OFF
  POSITION_INDEPENDENT_CODE ON
)

function(ls_wasm_configure_executable target output_name)
  set_target_properties(${target} PROPERTIES
    OUTPUT_NAME "${output_name}"
    SUFFIX ".js"
    RUNTIME_OUTPUT_DIRECTORY "${CMAKE_BINARY_DIR}/dist"
  )
  if(EMSCRIPTEN)
    target_compile_options(${target} PRIVATE -fexceptions)
    target_link_options(${target} PRIVATE -fexceptions)
  endif()
  target_link_options(${target} PRIVATE
    "SHELL:--bind"
    "SHELL:--no-entry"
    "SHELL:-s WASM=1"
    "SHELL:-s MODULARIZE=1"
    "SHELL:-s EXPORT_ES6=1"
    "SHELL:-s EXPORT_NAME=createLeagueSoccerModule"
    "SHELL:-s ENVIRONMENT=web,worker"
    "SHELL:-s ALLOW_MEMORY_GROWTH=1"
    "SHELL:-s INITIAL_MEMORY=134217728"
    "SHELL:-s MAXIMUM_MEMORY=2147483648"
    "SHELL:-s STACK_SIZE=8388608"
    "SHELL:-s FILESYSTEM=0"
    "SHELL:-s ERROR_ON_UNDEFINED_SYMBOLS=1"
    "SHELL:-s DISABLE_EXCEPTION_CATCHING=0"
  )
  if(CMAKE_BUILD_TYPE STREQUAL "Debug")
    target_link_options(${target} PRIVATE "SHELL:-s ASSERTIONS=2" -g)
  else()
    target_link_options(${target} PRIVATE "SHELL:-s ASSERTIONS=0")
  endif()
endfunction()

if(LS_WASM_BUILD_PROBE)
  add_executable(league_soccer_portable_probe src/portable_probe.cpp)
  target_include_directories(league_soccer_portable_probe PRIVATE
    "${CMAKE_CURRENT_LIST_DIR}/include"
  )
  target_link_libraries(league_soccer_portable_probe PRIVATE LeagueSoccer::portable)
  ls_wasm_configure_executable(league_soccer_portable_probe league_soccer_portable_probe)
endif()

if(LS_WASM_BUILD_MATCH)
  # Keep the wrapper source check explicit so a portable probe or partial
  # extraction cannot be mistaken for a complete web port.
  foreach(binding_source IN ITEMS src/match_engine.cpp src/embind.cpp)
    if(NOT EXISTS "${CMAKE_CURRENT_LIST_DIR}/${binding_source}")
      message(FATAL_ERROR
        "Missing ${binding_source}. The match extraction passed, but the Phase 2 "
        "embind wrapper is incomplete. See web/wasm/include/league_soccer/."
      )
    endif()
  endforeach()

  add_executable(league_soccer_web
    src/match_engine.cpp
    src/embind.cpp
  )
  target_include_directories(league_soccer_web PRIVATE
    "${CMAKE_CURRENT_LIST_DIR}/include"
  )
  target_link_libraries(league_soccer_web PRIVATE
    LeagueSoccer::engine_core
    LeagueSoccer::match_simulation
  )
  ls_wasm_configure_executable(league_soccer_web league_soccer)
endif()
