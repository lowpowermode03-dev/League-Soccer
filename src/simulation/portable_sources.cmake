# Sources that are already independent of SDL, OpenGL, OpenAL, SQLite, the
# scene graph, menus, and the desktop HID layer when LEAGUE_SOCCER_PORTABLE=1.
# Keep this list minimal: adding a file here is a portability commitment.
set(LEAGUE_SOCCER_PORTABLE_SOURCES
  "${LEAGUE_SOCCER_ROOT}/src/base/math/bluntmath.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/math/matrix3.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/math/matrix4.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/math/quaternion.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/math/vector3.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/geometry/aabb.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/geometry/line.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/geometry/plane.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/geometry/triangle.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/misc/hungarian.c"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/ballphysics.cpp"
)

# Header-only rules/helpers that can be consumed by the portable target without
# compiling gamedefines.cpp (which also contains desktop model-loading code).
set(LEAGUE_SOCCER_PORTABLE_HEADERS
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/aitactics.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/gameplaytuning.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/humanspeed.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/matchclock.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/matchduration.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/pendingcautions.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/playercontrolsettings.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/setpiecerules.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/shotaim.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/sprinttap.hpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/velocitystate.hpp"
)
