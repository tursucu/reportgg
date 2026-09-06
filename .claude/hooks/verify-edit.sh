#!/usr/bin/env bash
# PostToolUse kapısı: reportgg Go dosyası düzenlendiyse derlemeyi koştur.
# Ucuz olması şart (her düzenlemede çalışıyor) — bu yüzden yalnız `go build`.
# Ağır kontroller (go test, tsc) verify-task.sh'de, görev tamamlanırken.
set -uo pipefail
payload=$(cat)
path=$(printf '%s' "$payload" | python3 -c 'import json,sys
try: print(json.load(sys.stdin).get("tool_input",{}).get("file_path",""))
except Exception: print("")' 2>/dev/null)
[ -z "$path" ] && exit 0
root=/Users/mehmettursucu/github.com/tursucu/reportgg
case "$path" in
  "$root"/backend/*.go)
    if ! out=$(cd "$root/backend" && go build ./... 2>&1); then
      printf 'go build BAŞARISIZ — düzeltmeden devam etme:\n%s\n' "$out" >&2
      exit 2
    fi
    ;;
esac
exit 0
