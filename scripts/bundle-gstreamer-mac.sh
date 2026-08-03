#!/bin/bash
set -euo pipefail

# Build a self-contained macOS runtime for the GStreamer AEC addon.
# Homebrew deliberately omits webrtcdsp because it does not ship
# webrtc-audio-processing. We take that one plugin and its WebRTC runtime from
# GStreamer's official, pinned universal package, then collect and relocate the
# complete dylib closure used by the addon and the five required plugins.

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BUNDLE_DIR="$PROJECT_DIR/.build/gstreamer-bundle"
PLUGIN_OUTPUT_DIR="$BUNDLE_DIR/plugins"
LIB_OUTPUT_DIR="$BUNDLE_DIR/lib"
CACHE_DIR="$PROJECT_DIR/.build/gstreamer-cache"
EXTRACT_DIR="$PROJECT_DIR/.build/gstreamer-runtime-extracted"
ADDON_SOURCE="$PROJECT_DIR/src/native/aec/build/Release/raven-aec.node"
ADDON_OUTPUT="$BUNDLE_DIR/raven-aec.node"

GSTREAMER_VERSION="1.28.5"
GSTREAMER_RUNTIME_NAME="gstreamer-1.0-${GSTREAMER_VERSION}-universal.pkg"
GSTREAMER_RUNTIME_URL="https://gstreamer.freedesktop.org/data/pkg/osx/${GSTREAMER_VERSION}/${GSTREAMER_RUNTIME_NAME}"
GSTREAMER_RUNTIME_SHA256="0a8fc7a1cf8d7bac833ca0ebe2fd196a199c2465e810cd5b1e4b4f720c258f43"
GSTREAMER_RUNTIME_PKG="$CACHE_DIR/$GSTREAMER_RUNTIME_NAME"

if [ "$(uname -s)" != "Darwin" ]; then
  echo "ERROR: the macOS GStreamer bundler only runs on Darwin"
  exit 1
fi

if [ ! -f "$ADDON_SOURCE" ]; then
  echo "ERROR: $ADDON_SOURCE is missing; run npm run build:aec first"
  exit 1
fi

GST_PLUGIN_DIR="$(pkg-config --variable=pluginsdir gstreamer-1.0 2>/dev/null || true)"
GST_LIB_DIR="$(pkg-config --variable=libdir gstreamer-1.0 2>/dev/null || true)"
GLIB_LIB_DIR="$(pkg-config --variable=libdir glib-2.0 2>/dev/null || true)"

if [ -z "$GST_PLUGIN_DIR" ] || [ -z "$GST_LIB_DIR" ] || [ -z "$GLIB_LIB_DIR" ]; then
  echo "ERROR: GStreamer and GLib development files are required (brew install gstreamer)"
  exit 1
fi

mkdir -p "$CACHE_DIR"

verify_runtime_package() {
  local package_path="$1"
  local actual_hash
  actual_hash="$(shasum -a 256 "$package_path" | awk '{print $1}')"
  [ "$actual_hash" = "$GSTREAMER_RUNTIME_SHA256" ]
}

if [ ! -f "$GSTREAMER_RUNTIME_PKG" ] || ! verify_runtime_package "$GSTREAMER_RUNTIME_PKG"; then
  rm -f "$GSTREAMER_RUNTIME_PKG"

  HOMEBREW_CASK_CACHE="$(brew --cache --cask gstreamer-runtime 2>/dev/null || true)"
  if [ -n "$HOMEBREW_CASK_CACHE" ] && [ -f "$HOMEBREW_CASK_CACHE" ] && verify_runtime_package "$HOMEBREW_CASK_CACHE"; then
    cp "$HOMEBREW_CASK_CACHE" "$GSTREAMER_RUNTIME_PKG"
  else
    echo "Downloading pinned GStreamer runtime $GSTREAMER_VERSION..."
    curl --fail --location --retry 3 --output "$GSTREAMER_RUNTIME_PKG.partial" "$GSTREAMER_RUNTIME_URL"
    mv "$GSTREAMER_RUNTIME_PKG.partial" "$GSTREAMER_RUNTIME_PKG"
  fi
fi

if ! verify_runtime_package "$GSTREAMER_RUNTIME_PKG"; then
  echo "ERROR: GStreamer runtime SHA-256 mismatch"
  exit 1
fi

rm -rf "$BUNDLE_DIR" "$EXTRACT_DIR"
mkdir -p "$PLUGIN_OUTPUT_DIR" "$LIB_OUTPUT_DIR"
pkgutil --expand-full "$GSTREAMER_RUNTIME_PKG" "$EXTRACT_DIR"

OFFICIAL_PLUGIN="$(find "$EXTRACT_DIR" -path '*/Payload/lib/gstreamer-1.0/libgstwebrtcdsp.dylib' -print -quit)"
OFFICIAL_WEBRTC="$(find "$EXTRACT_DIR" -path '*/Payload/lib/libwebrtc-audio-processing-2.1.dylib' -print -quit)"

if [ -z "$OFFICIAL_PLUGIN" ] || [ -z "$OFFICIAL_WEBRTC" ]; then
  echo "ERROR: the verified official runtime does not contain webrtcdsp and its WebRTC library"
  exit 1
fi

echo "=== Bundling GStreamer $GSTREAMER_VERSION for macOS ==="
echo "Homebrew plugin directory: $GST_PLUGIN_DIR"

CORE_PLUGINS=(
  "libgstapp.dylib"
  "libgstaudioconvert.dylib"
  "libgstaudioresample.dylib"
  "libgstcoreelements.dylib"
)

for plugin in "${CORE_PLUGINS[@]}"; do
  if [ ! -f "$GST_PLUGIN_DIR/$plugin" ]; then
    echo "ERROR: required plugin $plugin is missing from $GST_PLUGIN_DIR"
    exit 1
  fi
  cp "$GST_PLUGIN_DIR/$plugin" "$PLUGIN_OUTPUT_DIR/$plugin"
done

cp "$OFFICIAL_PLUGIN" "$PLUGIN_OUTPUT_DIR/libgstwebrtcdsp.dylib"
cp "$OFFICIAL_WEBRTC" "$LIB_OUTPUT_DIR/libwebrtc-audio-processing-2.1.dylib"
cp "$ADDON_SOURCE" "$ADDON_OUTPUT"

resolve_dependency() {
  local dependency="$1"
  local source_binary="$2"
  local basename_dependency
  basename_dependency="$(basename "$dependency")"

  if [[ "$dependency" = /* ]] && [ -f "$dependency" ]; then
    printf '%s\n' "$dependency"
    return 0
  fi

  if [[ "$dependency" == @loader_path/* ]]; then
    local loader_candidate
    loader_candidate="$(cd "$(dirname "$source_binary")" && pwd)/${dependency#@loader_path/}"
    if [ -f "$loader_candidate" ]; then
      printf '%s\n' "$loader_candidate"
      return 0
    fi
  fi

  local candidate
  for candidate in \
    "$(dirname "$OFFICIAL_WEBRTC")/$basename_dependency" \
    "$GST_LIB_DIR/$basename_dependency" \
    "$GLIB_LIB_DIR/$basename_dependency" \
    "/opt/homebrew/lib/$basename_dependency"; do
    if [ -f "$candidate" ]; then
      printf '%s\n' "$candidate"
      return 0
    fi
  done

  return 1
}

dependencies_for() {
  otool -L "$1" | awk '
    /^[[:space:]]/ {
      sub(/^[[:space:]]+/, "")
      sub(/[[:space:]]+\(compatibility version.*$/, "")
      print
    }
  ' | sort -u
}

collect_dependencies() {
  local source_binary="$1"
  local dependency
  while IFS= read -r dependency; do
    [ -n "$dependency" ] || continue
    case "$dependency" in
      /System/*|/usr/lib/*) continue ;;
    esac

    local dependency_basename
    dependency_basename="$(basename "$dependency")"
    if [ "$dependency_basename" = "$(basename "$source_binary")" ]; then
      continue
    fi
    if [ -f "$LIB_OUTPUT_DIR/$dependency_basename" ]; then
      continue
    fi

    local resolved_dependency
    if ! resolved_dependency="$(resolve_dependency "$dependency" "$source_binary")"; then
      echo "ERROR: cannot resolve $dependency required by $source_binary"
      exit 1
    fi

    cp "$resolved_dependency" "$LIB_OUTPUT_DIR/$dependency_basename"
  done < <(dependencies_for "$source_binary")
}

collect_dependencies "$ADDON_OUTPUT"
for plugin in "$PLUGIN_OUTPUT_DIR"/*.dylib; do
  collect_dependencies "$plugin"
done

previous_count=-1
current_count="$(find "$LIB_OUTPUT_DIR" -type f | wc -l | tr -d ' ')"
while [ "$current_count" -ne "$previous_count" ]; do
  previous_count="$current_count"
  for library in "$LIB_OUTPUT_DIR"/*.dylib; do
    collect_dependencies "$library"
  done
  current_count="$(find "$LIB_OUTPUT_DIR" -type f | wc -l | tr -d ' ')"
done

absolute_rpaths_for() {
  otool -l "$1" | awk '
    $1 == "cmd" && $2 == "LC_RPATH" { getline; getline; if ($1 == "path" && $2 ~ /^\//) print $2 }
  ' | sort -u
}

relocate_binary() {
  local binary="$1"
  local runtime_rpath="$2"
  chmod u+w "$binary"
  codesign --remove-signature "$binary" >/dev/null 2>&1 || true

  if [[ "$binary" == *.dylib ]]; then
    install_name_tool -id "@rpath/$(basename "$binary")" "$binary"
  fi

  local dependency
  while IFS= read -r dependency; do
    [ -n "$dependency" ] || continue
    case "$dependency" in
      /System/*|/usr/lib/*|@rpath/*) continue ;;
    esac
    install_name_tool -change "$dependency" "@rpath/$(basename "$dependency")" "$binary"
  done < <(dependencies_for "$binary")

  local absolute_rpath
  while IFS= read -r absolute_rpath; do
    [ -n "$absolute_rpath" ] || continue
    install_name_tool -delete_rpath "$absolute_rpath" "$binary"
  done < <(absolute_rpaths_for "$binary")

  if ! otool -l "$binary" | awk '
    $1 == "cmd" && $2 == "LC_RPATH" { getline; getline; if ($1 == "path") print $2 }
  ' | grep -Fx "$runtime_rpath" >/dev/null; then
    install_name_tool -add_rpath "$runtime_rpath" "$binary"
  fi

  # electron-builder signs again during packaging; this ad-hoc signature also
  # makes the isolated pre-package loader smoke representative on macOS.
  codesign --force --sign - "$binary" >/dev/null
}

relocate_binary "$ADDON_OUTPUT" "@loader_path/lib"
for plugin in "$PLUGIN_OUTPUT_DIR"/*.dylib; do
  relocate_binary "$plugin" "@loader_path/../lib"
done
for library in "$LIB_OUTPUT_DIR"/*.dylib; do
  relocate_binary "$library" "@loader_path"
done

FORBIDDEN_LINKS='/(opt/homebrew|usr/local|Library/Frameworks/GStreamer\.framework)'
for binary in "$ADDON_OUTPUT" "$PLUGIN_OUTPUT_DIR"/*.dylib "$LIB_OUTPUT_DIR"/*.dylib; do
  if { otool -L "$binary"; otool -l "$binary"; } | grep -E "$FORBIDDEN_LINKS" >/dev/null; then
    echo "ERROR: non-portable dependency remains in $binary"
    exit 1
  fi
done

GST_PLUGIN_SYSTEM_PATH_1_0="$PLUGIN_OUTPUT_DIR" \
GST_PLUGIN_PATH_1_0="$PLUGIN_OUTPUT_DIR" \
GST_REGISTRY_1_0="$BUNDLE_DIR/registry-smoke.bin" \
DYLD_LIBRARY_PATH="$LIB_OUTPUT_DIR" \
  gst-inspect-1.0 "$PLUGIN_OUTPUT_DIR/libgstwebrtcdsp.dylib" >/dev/null
rm -f "$BUNDLE_DIR/registry-smoke.bin"

echo "Bundle created at $BUNDLE_DIR"
echo "  Addon: raven-aec.node"
echo "  Plugins: $(find "$PLUGIN_OUTPUT_DIR" -type f | wc -l | tr -d ' ')"
echo "  Libraries: $(find "$LIB_OUTPUT_DIR" -type f | wc -l | tr -d ' ')"
echo "  Portable Mach-O links: verified"
