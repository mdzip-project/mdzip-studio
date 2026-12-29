#!/usr/bin/env bash
# Builds a release's Mac files on your own Mac, for when GitHub has no Mac free
# and release.yml's macos job is cancelled ("The job was not acquired by Runner").
# Same steps as that job: a clean checkout of the tag, npm ci, the tests, the
# build and verify-mac-build.sh.
#
#   On the Mac:       bash scripts/build-mac-release.sh v1.11.0
#   From elsewhere:   bash scripts/build-mac-release.sh v1.11.0 --host you@mac [--key file]
#   Then add --upload to put the files on the draft release (needs gh, signed in,
#   on the machine you run this from) and redo its checksums and download table.
#
# The Mac needs Xcode, git and Node 22 (Homebrew's node@22 is found by itself).
# Files land in dist/mac-release/<tag>. Only a draft is ever uploaded to.
set -euo pipefail

repo=mdzip-project/mdzip-studio
usage() { sed -n '2,15p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 2; }

# Runs on the Mac. Everything goes in one folder, which the caller removes.
build_on_mac() {
  set -euo pipefail
  local tag="$1" work="$HOME/Library/Caches/mdzip-mac-release/$1"
  [ "$(uname -s)" = Darwin ] || { echo "This step needs a Mac." >&2; exit 1; }
  for dir in /opt/homebrew/opt/node@22/bin /usr/local/opt/node@22/bin; do
    if [ -d "$dir" ]; then PATH="$dir:$PATH"; break; fi
  done
  export PATH
  case "$(node -v)" in v22.*) ;; *) echo "Node 22 is needed, as on GitHub; this is $(node -v)." >&2; exit 1 ;; esac
  rm -rf "$work"; mkdir -p "$work"; cd "$work"
  git clone --quiet --depth 1 --branch "$tag" https://github.com/mdzip-project/mdzip-studio.git studio
  cd studio
  # The preview commit this tag records (preview-versions.json), as on GitHub.
  local preview
  preview="$(node scripts/preview-versions.mjs ref mdzip-mac-prev)"
  git init --quiet ../mdzip-mac-prev
  git -C ../mdzip-mac-prev fetch --quiet --depth 1 https://github.com/mdzip-project/mdzip-mac-prev.git "$preview"
  git -C ../mdzip-mac-prev checkout --quiet FETCH_HEAD
  [ "v$(node -p "require('./package.json').version")" = "$tag" ] || { echo "$tag doesn't match package.json." >&2; exit 1; }
  echo "Building $tag ($(git rev-parse --short HEAD)), preview $(git -C ../mdzip-mac-prev rev-parse --short HEAD), Node $(node -v)"
  # Ad-hoc signed: never look for a certificate in the keychain.
  export CSC_IDENTITY_AUTO_DISCOVERY=false MDZIP_MAC_PREV_DIR="$work/mdzip-mac-prev" CI=true
  npm ci
  npm test
  npm run prebuild
  npm run build:angular
  npm run build:electron -- --mac --universal --publish never
  bash scripts/verify-mac-build.sh
  mkdir "$work/out"
  cp dist/*-universal.dmg dist/*-universal.zip dist/*-universal.*.blockmap dist/latest-mac.yml "$work/out/"
  (cd "$work/out" && shasum -a 256 -- * > "$work/SHA256")
  echo "Built $tag on this Mac."
}

tag="${1:-}"; [[ "$tag" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]] || usage
shift
host="" key="" upload=false
while [ $# -gt 0 ]; do
  case "$1" in
    --host) host="$2"; shift 2 ;;
    --key) key="$2"; shift 2 ;;
    --upload) upload=true; shift ;;
    *) usage ;;
  esac
done

require_draft() {
  [ "$(gh release view "$tag" --repo "$repo" --json isDraft -q .isDraft)" = true ] \
    || { echo "$tag isn't a draft release; not uploading." >&2; exit 1; }
}
if $upload; then require_draft; fi

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out="$root/dist/mac-release/$tag"
rm -rf "$out"; mkdir -p "$out"
cache="Library/Caches/mdzip-mac-release/$tag"

if [ -n "$host" ]; then
  ssh=(ssh -o ServerAliveInterval=30); if [ -n "$key" ]; then ssh+=(-i "$key"); fi
  # caffeinate keeps the Mac awake for the build.
  { declare -f build_on_mac; echo "build_on_mac '$tag' < /dev/null"; } | "${ssh[@]}" "$host" 'caffeinate -i bash -ls'
  # Without these, macOS's tar adds a hidden "._" file for each one.
  "${ssh[@]}" "$host" "COPYFILE_DISABLE=1 tar --no-xattrs --no-mac-metadata -C '$cache' -cf - out SHA256" | tar -C "$out" -xf -
  mv "$out"/out/* "$out/"; rmdir "$out/out"
else
  (build_on_mac "$tag")
  cp "$HOME/$cache"/out/* "$HOME/$cache/SHA256" "$out/"
fi

# The files arrived whole.
sums="$(mktemp)"; mv "$out/SHA256" "$sums"
if command -v sha256sum >/dev/null; then (cd "$out" && sha256sum -c "$sums"); else (cd "$out" && shasum -a 256 -c "$sums"); fi
rm -f "$sums"
[ "$(ls "$out" | wc -l)" -eq 5 ] || { echo "Expected 5 files in $out." >&2; ls "$out" >&2; exit 1; }

if [ -n "$host" ]; then "${ssh[@]}" "$host" "rm -rf '$cache'"; else rm -rf "${HOME:?}/$cache"; fi
echo "Mac files: $out"
$upload || exit 0

# Runs a workflow for the tag and waits for it.
run_workflow() {
  local url
  url="$(gh workflow run "$1" --repo "$repo" -f tag="$tag" | grep -oE 'https://[^ ]+/runs/[0-9]+' || true)"
  [ -n "$url" ] || { echo "Started $1, but couldn't tell which run it is; check it on GitHub." >&2; exit 1; }
  echo "$1: $url"
  gh run watch "${url##*/}" --repo "$repo" --exit-status --interval 15 > /dev/null
}
require_draft
# latest-mac.yml last, so it never names files that aren't there yet.
gh release upload "$tag" --repo "$repo" --clobber "$out"/*-universal.*
gh release upload "$tag" --repo "$repo" --clobber "$out/latest-mac.yml"
run_workflow checksums.yml
run_workflow release-downloads.yml
echo "The draft has the new Mac files, checksums and download table."
