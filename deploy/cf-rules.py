#!/usr/bin/env python3
"""report.gg Cloudflare kuralları — 2026-09-06 yük olayı sonrası.

Kurar (tekrar çalıştırmak güvenli; aynı açıklamalı kural varsa atlar):
  1. Cache Rule   : HTML'i edge'de 10 dk tut; /api, /member, /auth ve
                    oturum çerezi (rgg_session) taşıyan istekler HARİÇ.
  2. WAF kuralı   : SG kaynaklı, doğrulanmış-bot olmayan trafiğe Managed
                    Challenge (blok değil — SG gerçek bir LoL bölgesi).
  3. Rate limit   : footer sayfalarına (/terms /privacy /cookies /about)
                    IP başına 10 sn'de 20+ istek → block (Free: 10 sn).
  3b-3d. WAF: .env/.git tarayıcıları block · ShapBot/AionBot block · /member,/auth'ta bot block
  4. Bot Fight Mode açık (token'da Bot Management:Edit yoksa atlanır).

Kullanım:
  CF_API_TOKEN=... python3 deploy/cf-rules.py            # uygula
  CF_API_TOKEN=... python3 deploy/cf-rules.py --dry-run  # yalnız göster

Token: dash.cloudflare.com → My Profile → API Tokens → Create Token → Custom:
  Zone.Zone:Read · Zone.Cache Rules:Edit · Zone.Zone WAF:Edit ·
  Zone.Bot Management:Edit (isteğe bağlı) — Zone Resources: report.gg
"""
import json, os, sys, urllib.request, urllib.error

ZONE = "4cf7daab5c691501bdc5886427e35416"
API = "https://api.cloudflare.com/client/v4"
DRY = "--dry-run" in sys.argv
TOKEN = os.environ.get("CF_API_TOKEN")
if not TOKEN:
    sys.exit("CF_API_TOKEN ortam değişkeni boş.")


def call(method, path, body=None):
    req = urllib.request.Request(
        API + path, method=method,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
        data=json.dumps(body).encode() if body is not None else None,
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.load(r)
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.load(e)
        except Exception:
            return e.code, {"errors": [{"message": e.read().decode(errors="replace")}]}


def ensure_rule(phase, rule):
    """Faz giriş kural setine kuralı ekle; aynı description varsa dokunma."""
    st, res = call("GET", f"/zones/{ZONE}/rulesets/phases/{phase}/entrypoint")
    existing = res.get("result") if st == 200 else None
    if existing:
        for r in existing.get("rules", []):
            if r.get("description") == rule["description"]:
                print(f"  = zaten var: {rule['description']} (id {r['id']})")
                return
    if DRY:
        print(f"  ~ [dry-run] {phase} ← {json.dumps(rule, ensure_ascii=False)[:160]}…")
        return
    if existing:
        st, res = call("POST", f"/zones/{ZONE}/rulesets/{existing['id']}/rules", rule)
    else:
        st, res = call("PUT", f"/zones/{ZONE}/rulesets/phases/{phase}/entrypoint",
                       {"rules": [rule]})
    if st in (200, 201) and res.get("success"):
        print(f"  + eklendi: {rule['description']}")
    else:
        print(f"  ! HATA {st}: {json.dumps(res.get('errors'), ensure_ascii=False)}")


print("1) Cache Rule — HTML edge cache (oturumlu istekler hariç)")
ensure_rule("http_request_cache_settings", {
    "description": "rgg: HTML edge cache 10dk (api/member/auth/oturum hariç)",
    "expression": (
        '(http.host eq "report.gg"'
        ' and not starts_with(http.request.uri.path, "/api/")'
        ' and not starts_with(http.request.uri.path, "/member")'
        ' and not starts_with(http.request.uri.path, "/auth/")'
        ' and not http.cookie contains "rgg_session")'
    ),
    "action": "set_cache_settings",
    "action_parameters": {
        "cache": True,
        "edge_ttl": {"mode": "override_origin", "default": 600},
        "browser_ttl": {"mode": "respect_origin"},
    },
    "enabled": True,
})

print("2) WAF — SG scraper çiftliğine Managed Challenge (doğrulanmış botlar hariç)")
ensure_rule("http_request_firewall_custom", {
    "description": "rgg: SG datacenter trafigi managed challenge",
    "expression": '(ip.src.country eq "SG" and not cf.client.bot)',
    "action": "managed_challenge",
    "enabled": True,
})

print("3) Rate limit — footer sayfalarını yürüyen botlar")
ensure_rule("http_ratelimit", {
    "description": "rgg: footer sayfalari 20/10sn per IP",
    "expression": '(http.request.uri.path in {"/terms" "/privacy" "/cookies" "/about"})',
    "action": "block",
    "ratelimit": {
        "characteristics": ["cf.colo.id", "ip.src"],
        "period": 10,
        "requests_per_period": 20,
        "mitigation_timeout": 10,
    },
    "enabled": True,
})

print("3b) WAF — .env/.git/config tarayıcıları (günde ~300 404, saf saldırı taraması)")
ensure_rule("http_request_firewall_custom", {
    "description": "rgg: env/git tarayici block",
    "expression": (
        '(http.request.uri.path contains "/.env"'
        ' or http.request.uri.path contains "/.git"'
        ' or http.request.uri.path contains "/.idea"'
        ' or http.request.uri.path contains "/wp-"'
        ' or http.request.uri.path contains "/phpmyadmin"'
        ' or http.request.uri.path eq "/key.json"'
        ' or http.request.uri.path contains "/proc/self")'
    ),
    "action": "block",
    "enabled": True,
})

print("3c) WAF — agresif tanınmayan crawler'lar (ShapBot: günde 1.700 404)")
ensure_rule("http_request_firewall_custom", {
    "description": "rgg: bilinmeyen agresif crawler block",
    "expression": '(http.user_agent contains "ShapBot" or http.user_agent contains "AionBot")',
    "action": "block",
    "enabled": True,
})

print("3d) WAF — /member ve /auth yollarına doğrulanmamış bot girmesin (meta-webindexer günde 7.8k login isteği)")
ensure_rule("http_request_firewall_custom", {
    "description": "rgg: member/auth yollarinda bot block",
    "expression": (
        '((starts_with(http.request.uri.path, "/member") or starts_with(http.request.uri.path, "/auth/"))'
        ' and (http.user_agent contains "bot" or http.user_agent contains "Bot"'
        ' or http.user_agent contains "crawler" or http.user_agent contains "indexer"))'
    ),
    "action": "block",
    "enabled": True,
})

print("4) Bot Fight Mode")
if DRY:
    print("  ~ [dry-run] PUT /bot_management {fight_mode: true}")
else:
    st, res = call("PUT", f"/zones/{ZONE}/bot_management", {"fight_mode": True})
    if st == 200 and res.get("success"):
        print("  + açık")
    else:
        print(f"  ! atlandı ({st}) — panelden aç: Security → Settings → Bot fight mode. "
              f"{json.dumps(res.get('errors'), ensure_ascii=False)[:200]}")

print("\nBitti. Doğrulama: 10 dk sonra `traffic-report` ile cache isabeti (%2 → %60+ beklenir).")
