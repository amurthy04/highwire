#!/bin/sh
# Run inside the repository root. Use one distinct game name per operator.
set -eu
PFX=${1:-first} GL=mesa W=${W:-880} H=${H:-495} LP_NUM_THREADS=${LP_NUM_THREADS:-2} Q=${Q:-low} node tools/play.mjs tools/quality/player.mjs
