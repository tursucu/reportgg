// Skor v2 — timeline-faz tabanlı, ŞEFFAF performans puanı (roadmap #4,
// rakip farkının merkezi). mvpScore maç-sonu istatistik karışımıydı; v2
// maçı üç faza böler (laning 0-14dk / mid 14-25 / late 25+), her fazı rol
// matrisiyle ayrı puanlar ve UI faz kırılımını aynen gösterir
// ("Laning 7.2 · Mid 5.8 · Late 8.1") — rakiplerin kapalı kutusuna karşı fark.
//
// Girdi: timeline katlanırken maça gömülen TlFeatures bloğu (derivedTl,
// internal/aggregate/timeline.go üretir). Formül YALNIZCA burada yaşar;
// okuma yolu (resolver) bu paketi çağırır, yeniden hesaplamaz.
package enrich

import "math"

// TlFeatures is the per-participant phase feature block extracted from the
// raw timeline before it is deleted (embedded into the match's derivedTl).
// Alan adları kısa tutulur — 10 oyuncu × her maça gömülür. omitempty
// güvenli: yazım anında sıfır olan alan okunduğunda da sıfırdır.
type TlFeatures struct {
	// Sv: özellik şema sürümü. 2 = skor v2 blokları dolu. Eski derivedTl
	// kayıtlarında (yalnız st/sk/core) alan hiç yok → 0 → skor üretilmez.
	Sv int `bson:"sv,omitempty"`
	// Koridor rakibine (karşı takımda aynı teamPosition) karşı altın/xp farkı.
	// LaneOk false ise rakip çözülemedi demektir — gd/xd anlamsız, ağırlığı
	// diğer bileşenlere dağıtılır.
	LaneOk bool `bson:"lok,omitempty"`
	Gd10   int  `bson:"gd10,omitempty"`
	Xd10   int  `bson:"xd10,omitempty"`
	Gd15   int  `bson:"gd15,omitempty"`
	Xd15   int  `bson:"xd15,omitempty"`
	// Faz başına kill/ölüm/asist (1=laning, 2=mid, 3=late).
	K1 int `bson:"k1,omitempty"`
	D1 int `bson:"d1,omitempty"`
	A1 int `bson:"a1,omitempty"`
	K2 int `bson:"k2,omitempty"`
	D2 int `bson:"d2,omitempty"`
	A2 int `bson:"a2,omitempty"`
	K3 int `bson:"k3,omitempty"`
	D3 int `bson:"d3,omitempty"`
	A3 int `bson:"a3,omitempty"`
	// Faz başına objektif katkısı: epik canavar / bina / plaka olayında
	// killer veya asist olarak bulunma sayısı.
	Ob1 int `bson:"ob1,omitempty"`
	Ob2 int `bson:"ob2,omitempty"`
	Ob3 int `bson:"ob3,omitempty"`
	// Rk: laning fazında kendi koridoru DIŞINDAKİ kill/asist (roam) — laner'lar
	// için; jungle'da hep 0 (tüm harita normali).
	Rk int `bson:"rk,omitempty"`
	// Td: oyuncunun takımının maç içindeki en büyük toplam altın açığı.
	// Kazanılan maçta geri dönüş bonusunun ölçüsü.
	Td int `bson:"td,omitempty"`
}

// PhaseScore is the transparent v2 score: per-phase 1-10 marks plus a
// duration-weighted total. Oynanmamış faz nil kalır (20dk biten maçta late yok).
type PhaseScore struct {
	Laning   *float64
	Mid      *float64
	Late     *float64
	Comeback float64 // son oynanan faza eklenen geri dönüş bonusu (0 = yok)
	Total    float64
}

const (
	laningEndSec = 840  // 14 dk
	midEndSec    = 1500 // 25 dk
)

// phaseWeights: bileşen ağırlıkları (toplam 1). diff yalnız laning'de kullanılır.
type phaseWeights struct{ diff, aggr, surv, obj float64 }

var laningW = map[string]phaseWeights{
	"LANER":   {diff: .40, aggr: .25, surv: .25, obj: .10},
	"JUNGLE":  {diff: .25, aggr: .25, surv: .20, obj: .30},
	"UTILITY": {diff: .15, aggr: .40, surv: .30, obj: .15},
}

var midLateW = map[string]phaseWeights{
	"LANER":   {aggr: .45, surv: .30, obj: .25},
	"JUNGLE":  {aggr: .30, surv: .25, obj: .45},
	"UTILITY": {aggr: .45, surv: .30, obj: .25},
}

// PhaseScoresFor computes the v2 score for one participant. nil dönerse
// özellik bloğu yok/eski (Sv<2) — okuyucu mvpScore'a düşer.
func PhaseScoresFor(f TlFeatures, role string, win bool, durSec int) *PhaseScore {
	if f.Sv < 2 || durSec < 300 {
		return nil
	}
	class := roleClass(role)

	// --- Laning (0-14 dk) ---
	lw := laningW[class]
	var diff float64
	if f.LaneOk {
		raw := (norm(f.Gd10, 2500) + norm(f.Xd10, 2500)) / 2
		if durSec >= 900 {
			raw = (raw + (norm(f.Gd15, 3500)+norm(f.Xd15, 3500))/2) / 2
		}
		diff = clamp01(0.5 + raw/2)
	} else {
		// Koridor rakibi çözülemedi: diff ağırlığını kalanlara oransal dağıt.
		rest := lw.aggr + lw.surv + lw.obj
		lw.aggr, lw.surv, lw.obj = lw.aggr/rest, lw.surv/rest, lw.obj/rest
		lw.diff = 0
	}
	laning := 1 + 9*(lw.diff*diff+
		lw.aggr*laningAggr(class, f.K1, f.A1, f.Rk)+
		lw.surv*math.Max(0, 1-0.35*float64(f.D1))+
		lw.obj*math.Min(1, float64(f.Ob1)/2))

	// --- Mid (14-25) / Late (25+) ---
	var mid, late *float64
	if durSec > laningEndSec {
		v := midLateScore(class, f.K2, f.D2, f.A2, f.Ob2)
		mid = &v
	}
	if durSec > midEndSec {
		v := midLateScore(class, f.K3, f.D3, f.A3, f.Ob3)
		late = &v
	}

	// Geri dönüş bonusu: takım 3k+ geriden kazandıysa son oynanan faza eklenir
	// (şeffaflık: UI ayrıca "Geri dönüş +N" gösterebilir).
	var comeback float64
	if win && f.Td >= 3000 {
		comeback = round1(1.5 * math.Min(1, float64(f.Td)/8000))
		switch {
		case late != nil:
			*late = math.Min(10, *late+comeback)
		case mid != nil:
			*mid = math.Min(10, *mid+comeback)
		default:
			laning = math.Min(10, laning+comeback)
		}
	}

	// Toplam: fazların GERÇEK süreleriyle ağırlıklı ortalama.
	lenL := math.Min(float64(durSec), laningEndSec)
	lenM := math.Max(0, math.Min(float64(durSec)-laningEndSec, midEndSec-laningEndSec))
	lenT := math.Max(0, float64(durSec)-midEndSec)
	sum, wsum := lenL*laning, lenL
	if mid != nil {
		sum, wsum = sum+lenM**mid, wsum+lenM
	}
	if late != nil {
		sum, wsum = sum+lenT**late, wsum+lenT
	}

	out := &PhaseScore{Comeback: comeback, Total: round1(sum / wsum)}
	laning = round1(laning)
	out.Laning = &laning
	if mid != nil {
		*mid = round1(*mid)
		out.Mid = mid
	}
	if late != nil {
		*late = round1(*late)
		out.Late = late
	}
	return out
}

func roleClass(role string) string {
	switch role {
	case "JUNGLE", "UTILITY":
		return role
	}
	return "LANER"
}

// laningAggr: erken agresyon 0-1 (kill + yarım asist + yarım roam). Destekte
// asist ağırlığı yüksek, taban da geniş — asist toplamak destek işinin kendisi.
func laningAggr(class string, k, a, rk int) float64 {
	if class == "UTILITY" {
		return math.Min(1, (float64(k)+0.8*float64(a)+0.5*float64(rk))/5)
	}
	return math.Min(1, (float64(k)+0.5*float64(a)+0.5*float64(rk))/4)
}

func midLateScore(class string, k, d, a, ob int) float64 {
	w := midLateW[class]
	num, den := float64(k)+0.7*float64(a), 6.0
	if class == "UTILITY" {
		num, den = 0.5*float64(k)+0.8*float64(a), 5.0
	}
	return 1 + 9*(w.aggr*math.Min(1, num/den)+
		w.surv*math.Max(0, 1-0.25*float64(d))+
		w.obj*math.Min(1, float64(ob)/3))
}

// norm: v'yi ±scale aralığında -1..1'e indirger.
func norm(v, scale int) float64 {
	return math.Max(-1, math.Min(1, float64(v)/float64(scale)))
}

func clamp01(v float64) float64 { return math.Max(0, math.Min(1, v)) }

func round1(v float64) float64 { return math.Round(v*10) / 10 }
