"use client";

import { CardSub, CardTitle, MemberCard, MemberShell } from "./shell";
import { Note } from "./ui";
import type { AuthStrings } from "@/lib/authStrings";

// Auth servisi (backend /auth uçları) henüz yayında değilken gösterilen dürüst
// durum. Sahte bir form ya da "giriş yapılıyor" taklidi YOK.
export default function ServiceComingSoon({ S }: { S: AuthStrings }) {
  return (
    <MemberShell backLabel={S.brandBack}>
      <MemberCard>
        <CardTitle>{S.accountTitle}</CardTitle>
        <CardSub>{S.signInSub}</CardSub>
        <Note tone="info">{S.errUnavailable}</Note>
      </MemberCard>
    </MemberShell>
  );
}
