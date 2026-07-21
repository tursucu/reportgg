import { NextResponse, type NextRequest } from "next/server";

// RSO callback stub'ı — Riot'a kayıtlı redirect URI:
// https://member.report.gg/oauth/rso/callback
// Gerçek akış (code→token değişimi, PUUID çözümü, oturum çerezi) RSO onayı
// gelince backend'le birlikte yazılacak (CLAUDE.md backlog #15). Şimdilik
// gelen herkes girişe yönlendirilir — kayıtlı URI ölü link olmasın.
export function GET(request: NextRequest) {
  return NextResponse.redirect(new URL("/accounts/login", request.url), 302);
}
