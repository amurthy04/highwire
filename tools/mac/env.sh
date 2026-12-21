# Shared build environment for local checks and packaging. Source from tools/mac.
REPO=$(cd ../.. && pwd -P)
MAC_WORK="$REPO/work/mac"
mkdir -p "$MAC_WORK/cache" "$MAC_WORK/config" "$MAC_WORK/gopath" "$MAC_WORK/tmp"
export GOPROXY=off GOSUMDB=off GOTOOLCHAIN=local GOENV=off GOWORK=off CGO_ENABLED=0
export GOMAXPROCS="${GOMAXPROCS:-2}" GOCACHE="$MAC_WORK/cache" GOPATH="$MAC_WORK/gopath" GOTMPDIR="$MAC_WORK/tmp" TMPDIR="$MAC_WORK/tmp"
export XDG_CONFIG_HOME="$MAC_WORK/config" GOTELEMETRY=off
if [ -z "${GO_BIN:-}" ]; then
    if [ -x "$MAC_WORK/toolchain/go/bin/go" ]; then
        GO_BIN="$MAC_WORK/toolchain/go/bin/go"
    else
        GO_BIN=go
    fi
fi
if ! "$GO_BIN" version 2>/dev/null | grep -q '^go version go'; then
    echo 'Highwire packaging needs Go 1.24 or newer. Set GO_BIN to the compiler path.' >&2
    exit 1
fi
