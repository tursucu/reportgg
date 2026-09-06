/**
 * Sayfa-içi yükleme iskeleti.
 *
 * ⚠️ Neden `loading.tsx` DEĞİL: bir segmentte (ya da herhangi bir ÜST
 * segmentte) `loading.tsx` varsa Next yanıtı Suspense fallback'i çizilir
 * çizilmez stream'lemeye başlar — başlıklar gider, HTTP durumu 200'e
 * çakılır ve o noktadan sonraki `notFound()` / `redirect()` yalnızca
 * gövdede kalır (yumuşak-404 / istemci-taraflı yönlendirme).
 * Ölçüldü (2026-08-19, next 16.2.10, prod build):
 *   loading.tsx YOK  → notFound() 404, redirect() 307
 *   loading.tsx VAR  → ikisi de 200
 * Next dokümanı da bunu söylüyor (file-conventions/loading.md §Status Codes:
 * "Place notFound() before those boundaries").
 *
 * Bu yüzden 404 üretebilen ağaçlarda (şampiyon detayı+facet'ler, vs,
 * koridor, profil, şampiyon leaderboard'ı) loading.tsx YOK. Yalnızca hep var
 * olan index sayfaları bu bileşeni <Suspense fallback={...}> ile kullanır.
 */
export default function RouteSpinner() {
  return (
    <main
      style={{
        maxWidth: 1120,
        margin: "0 auto",
        padding: "120px 24px",
        width: "100%",
        display: "flex",
        justifyContent: "center",
      }}
    >
      <div
        style={{
          width: 26,
          height: 26,
          borderRadius: "50%",
          border: "3px solid var(--t08)",
          borderTopColor: "#BC5A3C",
          animation: "rlspin .7s linear infinite",
        }}
      />
    </main>
  );
}
