#!/bin/sh
set -eu
cd "$(dirname "$0")"
/usr/bin/xcrun clang -target arm64-apple-macos11.0 -std=c11 -D_DARWIN_C_SOURCE -O2 -Wall -Wextra -Werror -pthread highwire.c -o highwire-arm64
/usr/bin/codesign --verify --strict highwire-arm64
