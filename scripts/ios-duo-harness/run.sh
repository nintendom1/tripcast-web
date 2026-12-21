#!/bin/zsh
# usage: run.sh <testName> [key=val ...]   e.g. run.sh testSet angle=2.5 orient=left
# Tests: testRead, testSet (angle=<rad> orient=portrait|left|right), testSplit (side=left|right mode=basic|slow|switcher), testKill.
# Drives the iPhone Duo SIMULATOR only (needs xcodegen; Duo simulator booted with the TripCast app installed).
HERE=${0:A:h}; . "$HERE/lib.sh"; cd "$HERE" || exit 1
[ -d DuoUITest.xcodeproj ] || xcodegen generate >/dev/null || exit 1
t=$1; shift; printf '%s\n' "$@" > out/params.txt
DUO_OUT="$HERE/out" TEST_RUNNER_DUO_OUT="$HERE/out" xcodebuild test -project DuoUITest.xcodeproj -scheme DuoUITests \
  -destination "id=$U" -derivedDataPath dd -only-testing:DuoUITests/DuoTests/$t > out/xcb-$t.log 2>&1
tail -3 out/xcb-$t.log | head -2; tail -4 out/notes.log
