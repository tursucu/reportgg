#!/usr/bin/env bash
# TaskCompleted kapısı: görev "tamam" işaretlenmeden önce tam kontrol.
# Başarısızsa exit 2 → görev tamamlanamaz, geri bildirim ajana döner.
set -uo pipefail
cat >/dev/null   # payload'ı tüket
root=/Users/mehmettursucu/github.com/tursucu/reportgg
fail=0; msg=""
if [ -d "$root/backend" ]; then
  if ! out=$(cd "$root/backend" && go build ./... 2>&1); then
    fail=1; msg="${msg}go build BAŞARISIZ:
${out}
"
  elif ! out=$(cd "$root/backend" && go test ./... 2>&1); then
    fail=1; msg="${msg}go test BAŞARISIZ:
${out}
"
  fi
fi
if [ -d "$root/frontend" ]; then
  if ! out=$(cd "$root/frontend" && npx tsc --noEmit 2>&1); then
    fail=1; msg="${msg}tsc --noEmit BAŞARISIZ:
${out}
"
  fi
fi
if [ "$fail" = "1" ]; then printf '%s' "$msg" >&2; exit 2; fi
exit 0
