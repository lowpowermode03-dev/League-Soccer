#!/usr/bin/env python3
"""Tripwire for the portable/Wasm simulation boundary.

This is intentionally stricter than "does it link on desktop". It follows project
includes, evaluates the portable preprocessor branches, and rejects presentation,
persistence, global-service, filesystem, and threading dependencies. It is a
build guard, not a proof that the extracted simulation is deterministic.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path

TRUE_MACROS = {"LEAGUE_SOCCER_PORTABLE", "__EMSCRIPTEN__"}
FALSE_MACROS = {
    "WIN32",
    "_WIN32",
    "_MSC_VER",
    "OpenAL_FOUND",
    "GF_USE_OPENAL",
}
DESKTOP_STANDARD_INCLUDES = {
    "condition_variable",
    "filesystem",
    "fstream",
    "mutex",
    "thread",
}
FORBIDDEN_PROJECT_PREFIXES = (
    "main.hpp",
    "dbquery",
    "scene/",
    "systems/graphics/",
    "systems/audio/",
    "menu/",
    "managers/",
    "hid/",
    "loaders/",
    "framework/",
    "utils/gui2/",
    "utils/objectloader",
    "utils/database",
    "utils/localization",
    "base/sdl_surface",
)
FORBIDDEN_SYMBOLS = (
    "GetScene3D(",
    "GetGraphicsSystem(",
    "GetMenuTask(",
    "GetConfiguration(",
    "EnvironmentManager::",
    "ResourceManagerPool::",
    "ObjectFactory::",
    "UserEventManager::",
    "GetDB(",
    "SetPieceConfig::Load",
    "SetPieceConfig::Save",
    "boost::",
    "std::filesystem",
    "std::ifstream",
    "std::ofstream",
    "std::fstream",
    "std::mutex",
    "std::thread",
    "std::atomic",
    "SDL_",
)
INCLUDE_RE = re.compile(r"^\s*#\s*include\s*([<\"])([^>\"]+)[>\"]")
DIRECTIVE_RE = re.compile(r"^\s*#\s*(if|ifdef|ifndef|elif|else|endif)\b(.*)$")
SET_RE_TEMPLATE = r"set\(\s*{name}\s+(.*?)\n\)"


@dataclass(frozen=True)
class Violation:
    path: Path
    line: int
    message: str
    chain: tuple[Path, ...]


class ConditionalLines:
    """Small preprocessor filter for include/symbol scanning, not compilation."""

    def __init__(self) -> None:
        self.active = True
        self.stack: list[dict[str, bool]] = []

    @staticmethod
    def macro(name: str) -> bool | None:
        if name in TRUE_MACROS:
            return True
        if name in FALSE_MACROS:
            return False
        return None

    @classmethod
    def evaluate(cls, expression: str) -> bool:
        expression = expression.strip()
        if not expression:
            return True

        def defined_replacement(match: re.Match[str]) -> str:
            value = cls.macro(match.group(1))
            return "1" if value is True else "0"

        expression = re.sub(
            r"defined\s*\(\s*([A-Za-z_]\w*)\s*\)", defined_replacement, expression
        )
        expression = re.sub(r"defined\s+([A-Za-z_]\w*)", defined_replacement, expression)
        if re.fullmatch(r"[A-Za-z_]\w*", expression):
            value = cls.macro(expression)
            # Unknown #if identifiers are kept conservatively. ifdef/ifndef handle
            # unknown header guards separately below.
            return True if value is None else value
        if expression in {"0", "1"}:
            return expression == "1"
        if expression.startswith("!"):
            return not cls.evaluate(expression[1:])
        if expression.startswith("(") and expression.endswith(")"):
            return cls.evaluate(expression[1:-1])
        return True

    def process(self, line: str) -> None:
        match = DIRECTIVE_RE.match(line)
        if not match:
            return
        directive, argument = match.group(1), match.group(2).strip()
        if directive in {"if", "ifdef", "ifndef"}:
            parent = self.active
            if directive == "if":
                condition = self.evaluate(argument)
            else:
                name = argument.split()[0] if argument else ""
                value = self.macro(name)
                if value is None:
                    value = False  # an as-yet unseen include guard is not defined
                condition = value if directive == "ifdef" else not value
            self.stack.append(
                {"parent": parent, "condition": condition, "active": parent and condition}
            )
            self.active = parent and condition
        elif directive == "elif" and self.stack:
            frame = self.stack[-1]
            condition = self.evaluate(argument) if not frame["condition"] else False
            self.active = frame["parent"] and condition
            frame["condition"] = frame["condition"] or condition
            frame["active"] = self.active
        elif directive == "else" and self.stack:
            frame = self.stack[-1]
            self.active = frame["parent"] and not frame["condition"]
            frame["condition"] = True
            frame["active"] = self.active
        elif directive == "endif" and self.stack:
            frame = self.stack.pop()
            self.active = frame["parent"]

    def active_lines(self, text: str) -> list[tuple[int, str]]:
        text = re.sub(r"/\*.*?\*/", "", text, flags=re.DOTALL)
        result: list[tuple[int, str]] = []
        for number, raw_line in enumerate(text.splitlines(), start=1):
            self.process(raw_line)
            if self.active:
                result.append((number, raw_line.split("//", 1)[0]))
        return result


class HeadlessChecker:
    def __init__(self, root: Path, mode: str) -> None:
        self.root = root.resolve()
        self.mode = mode
        self.visited: set[Path] = set()
        self.violations: list[Violation] = []

    def manifest(self, filename: str, variable: str) -> list[Path]:
        path = self.root / "src/simulation" / filename
        text = path.read_text(encoding="utf-8")
        match = re.search(SET_RE_TEMPLATE.format(name=re.escape(variable)), text, re.DOTALL)
        if not match:
            raise RuntimeError(f"Could not read {variable} from {path}")
        relatives = re.findall(r"\$\{LEAGUE_SOCCER_ROOT\}/([^\"\s]+)", match.group(1))
        return [self.root / relative for relative in relatives]

    def starts(self) -> list[Path]:
        files = self.manifest("portable_sources.cmake", "LEAGUE_SOCCER_PORTABLE_SOURCES")
        files += self.manifest("portable_sources.cmake", "LEAGUE_SOCCER_PORTABLE_HEADERS")
        if self.mode in {"wrapper", "match"}:
            # Wrapper mode checks the Phase 2 boundary without pretending the
            # coupled legacy match manifest is portable. Match mode adds that
            # manifest and therefore remains the intentional extraction gate.
            for directory in (self.root / "web/wasm/src", self.root / "web/wasm/include"):
                if directory.exists():
                    files += [
                        path
                        for path in directory.rglob("*")
                        if path.suffix in {".c", ".cc", ".cpp", ".h", ".hpp"}
                        and path.name != "portable_probe.cpp"
                    ]
        if self.mode == "match":
            files += self.manifest("match_sources.cmake", "LEAGUE_SOCCER_MATCH_CORE_SOURCES")
            adapter = self.root / "src/simulation/api/canonical_match_simulation.cpp"
            if adapter.exists():
                files.append(adapter)
        return files

    def resolve_include(self, includer: Path, include: str) -> Path | None:
        candidates = (
            includer.parent / include,
            self.root / "src" / include,
            self.root / include,
            self.root / "web/wasm/include" / include,
        )
        for candidate in candidates:
            try:
                resolved = candidate.resolve()
                resolved.relative_to(self.root)
            except (OSError, ValueError):
                continue
            if resolved.is_file() and resolved.suffix in {".c", ".cc", ".cpp", ".h", ".hpp"}:
                return resolved
        return None

    def check_include(self, path: Path, line: int, include: str, chain: tuple[Path, ...]) -> None:
        lower = include.lower().replace("\\", "/")
        message: str | None = None
        if any(token in lower for token in ("sdl", "opengl", "openal", "sqlite", "boost/")):
            message = f"forbidden desktop/third-party include: {include}"
        elif lower in {"gl.h", "glu.h", "glew.h", "windows.h"} or lower.startswith(
            ("gl/", "gles", "al/")
        ):
            message = f"forbidden platform include: {include}"
        elif lower.startswith(FORBIDDEN_PROJECT_PREFIXES):
            message = f"forbidden presentation/service include: {include}"
        elif lower in DESKTOP_STANDARD_INCLUDES:
            message = f"desktop-only standard include in portable code: {include}"
        if message:
            self.violations.append(Violation(path, line, message, chain))

    def scan(self, path: Path, chain: tuple[Path, ...] = ()) -> None:
        path = path.resolve()
        if path in self.visited:
            return
        self.visited.add(path)
        if not path.is_file():
            self.violations.append(Violation(path, 0, "manifest file does not exist", chain))
            return
        chain = chain + (path,)
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            return
        for line_number, line in ConditionalLines().active_lines(text):
            include_match = INCLUDE_RE.match(line)
            if include_match:
                include = include_match.group(2)
                self.check_include(path, line_number, include, chain)
                if include_match.group(1) == '"':
                    resolved = self.resolve_include(path, include)
                    if resolved:
                        if include.startswith("."):
                            # Normalize relative includes such as ../../../main.hpp
                            # before applying the project-prefix rules.
                            try:
                                normalized = resolved.relative_to(self.root / "src").as_posix()
                            except ValueError:
                                normalized = resolved.relative_to(self.root).as_posix()
                            self.check_include(path, line_number, normalized, chain)
                        self.scan(resolved, chain)
                continue
            for symbol in FORBIDDEN_SYMBOLS:
                if symbol in line:
                    self.violations.append(
                        Violation(path, line_number, f"forbidden portable-code symbol: {symbol}", chain)
                    )
                    break

    def run(self) -> int:
        for path in self.starts():
            self.scan(path)
        if self.violations:
            print(
                f"Headless dependency check FAILED ({self.mode}): "
                f"{len(self.violations)} issue(s) across {len(self.visited)} files.",
                file=sys.stderr,
            )
            for violation in self.violations[:80]:
                print(f"{violation.path}:{violation.line}: {violation.message}", file=sys.stderr)
                if len(violation.chain) > 1:
                    printable = " -> ".join(
                        str(path.relative_to(self.root)) for path in violation.chain
                    )
                    print(f"  include chain: {printable}", file=sys.stderr)
            if len(self.violations) > 80:
                print(f"  ... {len(self.violations) - 80} more issue(s)", file=sys.stderr)
            if self.mode == "match":
                print(
                    "See docs/web-port/phase-1.md and src/simulation/match_sources.cmake. "
                    "The full-match Wasm target is intentionally not buildable yet.",
                    file=sys.stderr,
                )
            else:
                print("See docs/web-port/phase-2.md for the wrapper boundary.", file=sys.stderr)
            return 1
        print(f"Headless dependency check passed ({self.mode}: {len(self.visited)} files).")
        return 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--mode", choices=("portable", "wrapper", "match"), default="portable")
    args = parser.parse_args()
    try:
        return HeadlessChecker(args.root, args.mode).run()
    except (OSError, RuntimeError) as error:
        print(f"Headless dependency check error: {error}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
