#!/bin/zsh
# usage: cap.sh <label>   Plugin log (last 10 s) plus screenshots of display 1 (outer) and 3 (inner) into out/.
# Display 0 is invalid and display 2 (TVOut) hangs; a screenshot of the inactive display is black.
HERE=${0:A:h}; . "$HERE/lib.sh"; cd "$HERE" || exit 1
xcrun simctl spawn $U log show --last 10s --style compact --info --debug \
  --predicate 'subsystem == "com.tripcast.app.layout"' > out/log-$1.txt 2>&1
tail -3 out/log-$1.txt | cut -c1-600
for n in 1 3; do
  timeout 8 xcrun simctl io $U screenshot --display=$n out/shot-$1-d$n.png >/dev/null 2>&1 || rm -f out/shot-$1-d$n.png
done
ls out | grep "shot-$1-"
