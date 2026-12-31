#!/usr/bin/env bash
# Verifies the universal, ad-hoc-signed macOS build. Shared by release.yml and mac-build.yml.
set -euo pipefail
app="${1:-dist/mac-universal/MDZip Studio.app}"
bin="$app/Contents/MacOS/MDZip Studio"
archs="$(lipo -archs "$bin")"
echo "Architectures: $archs"
case "$archs" in
  *x86_64*arm64*|*arm64*x86_64*) ;;
  *) echo "::error::Expected both x86_64 and arm64, got: $archs"; exit 1 ;;
esac
codesign --verify --deep --strict --verbose=2 "$app"
codesign -dv --verbose=4 "$app" 2>&1 | tee codesign.txt
grep -q "Signature=adhoc" codesign.txt || { echo "::error::Expected an ad-hoc signature"; exit 1; }

# Electron's English strings, which also name the default fonts: without them, fixed-width text is in
# Times. The Mac calls them "en", so build.electronLanguages needs that beside "en-US".
[[ -f "$app/Contents/Frameworks/Electron Framework.framework/Versions/A/Resources/en.lproj/locale.pak" ]] \
  || { echo "::error::The app lacks Electron's English strings (build.electronLanguages)"; exit 1; }

# The Quick Look preview and thumbnails. macOS ignores an extension without a word if its signature
# lost its entitlements, so this compares them with the ones it was built with.
entitlements() { codesign -d --entitlements - --xml "$1" 2>/dev/null; }
for name in MDZipPreview MDZipThumbnails; do
  appex="$app/Contents/PlugIns/$name.appex"
  [[ -d "$appex" ]] || { echo "::error::The app lacks $name.appex"; exit 1; }
  case "$(lipo -archs "$appex/Contents/MacOS/$name")" in
    *x86_64*arm64*|*arm64*x86_64*) ;;
    *) echo "::error::$name.appex isn't universal"; exit 1 ;;
  esac
  built="$(entitlements "build/quick-look/$name.appex")"
  [[ "$built" == *com.apple.security.app-sandbox* && "$(entitlements "$appex")" == "$built" ]] \
    || { echo "::error::$name.appex lost its entitlements when the app was signed"; exit 1; }
  for key in CFBundleIdentifier CFBundleShortVersionString; do
    echo "$name $key: $(plutil -extract "$key" raw "$appex/Contents/Info.plist")"
  done
done

# The Spotlight importer.
importer="$app/Contents/Library/Spotlight/MDZip.mdimporter"
[[ -d "$importer" ]] || { echo "::error::The app lacks MDZip.mdimporter"; exit 1; }
codesign --verify --strict "$importer"
case "$(lipo -archs "$importer/Contents/MacOS/MDZip")" in
  *x86_64*arm64*|*arm64*x86_64*) ;;
  *) echo "::error::MDZip.mdimporter isn't universal"; exit 1 ;;
esac
