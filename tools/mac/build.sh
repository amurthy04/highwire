#!/bin/sh
# Run from the project directory after npm run build.
set -eu
cd "$(dirname "$0")"
. ./env.sh

mode="${1:-check}"
case "$mode" in
    test) set -- ;;
    check) set -- ;;
    package) set -- -output "$MAC_WORK/Highwire-Mac.zip" ;;
    serve) set -- -serve ;;
    *) echo 'Usage: sh tools/mac/build.sh [test|check|package|serve]' >&2; exit 2 ;;
esac

export HIGHWIRE_BINARY="$MAC_WORK/Highwire"
export HIGHWIRE_TEST_NATIVE="$MAC_WORK/highwire-verify"
GOOS=darwin GOARCH=arm64 "$GO_BIN" build -trimpath -buildvcs=false -ldflags='-s -w -buildid=' -o "$HIGHWIRE_BINARY" ./cmd/launcher
"$GO_BIN" build -trimpath -buildvcs=false -o "$HIGHWIRE_TEST_NATIVE" ./cmd/launcher
"$GO_BIN" test -trimpath -buildvcs=false -count=1 ./...
"$GO_BIN" vet -trimpath -buildvcs=false ./...
"$GO_BIN" build -trimpath -buildvcs=false -o "$MAC_WORK/pack" ./cmd/pack
[ "$mode" != test ] || exit 0
exec "$MAC_WORK/pack" -repo "$REPO" -launcher "$HIGHWIRE_BINARY" -license "$("$GO_BIN" env GOROOT)/LICENSE" "$@"
