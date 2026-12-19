# Portable simulation build boundary. This file is included by the desktop
# super-build only when requested and by web/wasm/CMakeLists.txt for Wasm.
# It never finds or links SDL, OpenGL, OpenAL, SQLite, Boost, or scene libraries.

include("${CMAKE_CURRENT_LIST_DIR}/portable_sources.cmake")
include("${CMAKE_CURRENT_LIST_DIR}/match_sources.cmake")

add_library(league_soccer_portable STATIC
  ${LEAGUE_SOCCER_PORTABLE_SOURCES}
  ${LEAGUE_SOCCER_PORTABLE_HEADERS}
)
add_library(LeagueSoccer::portable ALIAS league_soccer_portable)

target_include_directories(league_soccer_portable
  PUBLIC "${LEAGUE_SOCCER_ROOT}/src"
)
target_compile_features(league_soccer_portable PUBLIC cxx_std_17)
target_compile_definitions(league_soccer_portable
  PUBLIC LEAGUE_SOCCER_PORTABLE=1
)
set_target_properties(league_soccer_portable PROPERTIES
  CXX_EXTENSIONS OFF
  POSITION_INDEPENDENT_CODE ON
)

option(LEAGUE_SOCCER_BUILD_MATCH_SIMULATION
  "Build the extracted headless match engine (Phase 1 extraction must be complete)" OFF
)

if(LEAGUE_SOCCER_BUILD_MATCH_SIMULATION)
  # The extraction supplies this factory implementation and adds its canonical
  # dependencies to match_sources.cmake. Until then the web target is gated.
  set(LEAGUE_SOCCER_CANONICAL_ADAPTER
    "${LEAGUE_SOCCER_ROOT}/src/simulation/api/canonical_match_simulation.cpp"
  )
  if(EXISTS "${LEAGUE_SOCCER_CANONICAL_ADAPTER}")
    list(APPEND LEAGUE_SOCCER_MATCH_CORE_SOURCES "${LEAGUE_SOCCER_CANONICAL_ADAPTER}")
  endif()

  add_library(league_soccer_match_simulation STATIC
    ${LEAGUE_SOCCER_MATCH_CORE_SOURCES}
  )
  add_library(LeagueSoccer::match_simulation ALIAS league_soccer_match_simulation)
  target_link_libraries(league_soccer_match_simulation
    PUBLIC LeagueSoccer::portable
  )
  target_include_directories(league_soccer_match_simulation
    PUBLIC "${LEAGUE_SOCCER_ROOT}/src"
  )
  target_compile_features(league_soccer_match_simulation PUBLIC cxx_std_17)
  target_compile_definitions(league_soccer_match_simulation
    PUBLIC LEAGUE_SOCCER_PORTABLE=1
  )
  set_target_properties(league_soccer_match_simulation PROPERTIES
    CXX_EXTENSIONS OFF
    POSITION_INDEPENDENT_CODE ON
  )
endif()
