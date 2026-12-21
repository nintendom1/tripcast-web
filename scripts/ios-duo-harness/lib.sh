# Sourced by run.sh and cap.sh: sets U to the simulator id. SIMULATOR ONLY.
# Uses DUO_UDID, or the single available simulator named "iPhone Duo". Refuses anything else.
if [ -n "$DUO_UDID" ]; then
  U=$DUO_UDID
else
  ids=$(xcrun simctl list devices available -j | python3 -I -c '
import json, sys
d = json.load(sys.stdin)["devices"]
print("\n".join(x["udid"] for v in d.values() for x in v if x["name"] == "iPhone Duo"))')
  if [ "$(printf '%s\n' "$ids" | grep -c .)" -ne 1 ]; then
    echo "Need exactly one simulator named \"iPhone Duo\" (or set DUO_UDID); found: $(printf '%s\n' "$ids" | grep -c .)" >&2
    exit 1
  fi
  U=$ids
fi
# Must be a simulator known to simctl, and never a real-device name.
name=$(xcrun simctl list devices -j | python3 -I -c '
import json, sys
u = sys.argv[1]
print(next((x["name"] for v in json.load(sys.stdin)["devices"].values() for x in v if x["udid"] == u), ""))' "$U")
if [ -z "$name" ]; then echo "Not a simulator id known to simctl." >&2; exit 1; fi
case "$name" in *FMP*) echo "Refusing simulator \"$name\"." >&2; exit 1;; esac
mkdir -p "$HERE/out"
