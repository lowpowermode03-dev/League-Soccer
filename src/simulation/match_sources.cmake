# Phase 1 extraction manifest for the canonical League-Soccer match engine.
#
# These are NOT claimed to compile for Wasm yet. They are the exact existing
# translation units that contain simulation code and therefore must be split or
# made portable before league_soccer_match_simulation can be enabled. The
# dependency tripwire in web/wasm/scripts/check_headless.py rejects their current
# desktop includes with file/line diagnostics.
#
# New files created by the extraction must be added here explicitly. Do not
# replace this list with GAME_SOURCES: that variable also pulls in rendering,
# audio, menus, HID, procedural textures, and other desktop-only code.
set(LEAGUE_SOCCER_MATCH_CORE_SOURCES
  # Phase 2 platform-neutral facade. Its factory implementation is supplied by
  # canonical_match_simulation.cpp after the extraction; no fake backend here.
  "${LEAGUE_SOCCER_ROOT}/src/simulation/api/match_simulation.hpp"

  # Shared types/helpers. GetVertexColors, camera projection, filesystem/ASE
  # helpers, and other presentation portions must move to desktop adapters.
  "${LEAGUE_SOCCER_ROOT}/src/gamedefines.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/utils.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/properties.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/base/utils.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/utils/xmlloader.cpp"

  # Simulation-driven animation data. Animation::Apply and scene-node/model
  # preparation must move out; root motion, touches, metadata and selection stay.
  "${LEAGUE_SOCCER_ROOT}/src/utils/animation.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/utils/animationextensions/footballanimationextension.cpp"

  # Ball, match rules, teams, AI, officials and referee.
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/ball.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/match.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/referee.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/officials.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/team.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/teamAIcontroller.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/AIsupport/AIfunctions.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/AIsupport/mentalimage.cpp"

  # Player state and animation-driven movement.
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/playerbase.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/player.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/playerofficial.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/humanoid/animcollection.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/humanoid/humanoidbase.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/humanoid/humanoid.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/humanoid/humanoid_utils.cpp"

  # Controllers and off-the-ball strategies.
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/icontroller.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/playercontroller.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/humancontroller.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/elizacontroller.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/refereecontroller.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/strategies/strategy.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/strategies/special/celebration.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/strategies/offtheball/default_def.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/strategies/offtheball/default_mid.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/strategies/offtheball/default_off.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/player/controller/strategies/offtheball/goalie_default.cpp"
)

# Explicitly excluded from the Wasm simulation target. Their required in-memory
# data must be supplied through initMatch(config), not loaded through these
# desktop services. If simulation code currently calls them, that call site is
# part of the extraction work rather than a reason to link the whole subsystem.
set(LEAGUE_SOCCER_MATCH_EXCLUDED_SOURCES
  "${LEAGUE_SOCCER_ROOT}/src/main.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/gametask.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/data/playerdata.cpp"       # SQLite/XML loading -> DTO adapter
  "${LEAGUE_SOCCER_ROOT}/src/data/teamdata.cpp"         # SQLite/XML loading -> DTO adapter
  "${LEAGUE_SOCCER_ROOT}/src/data/matchdata.cpp"        # Owns TeamData loaders
  "${LEAGUE_SOCCER_ROOT}/src/data/setpiececonfig.cpp"   # SQLite persistence -> config provider
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/humangamer.cpp" # SDL HID/rumble/scene objects
  "${LEAGUE_SOCCER_ROOT}/src/onthepitch/proceduralpitch.cpp"
  "${LEAGUE_SOCCER_ROOT}/src/misc/perlin.cpp"
)
