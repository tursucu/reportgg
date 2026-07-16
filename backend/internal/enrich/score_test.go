package enrich

import "testing"

func f2(over func(*TlFeatures)) TlFeatures {
	f := TlFeatures{Sv: 2, LaneOk: true}
	if over != nil {
		over(&f)
	}
	return f
}

func TestPhaseScoresNilWithoutFeatures(t *testing.T) {
	if PhaseScoresFor(TlFeatures{}, "MIDDLE", true, 1800) != nil {
		t.Fatal("Sv=0 (eski derivedTl) skor üretmemeli")
	}
	if PhaseScoresFor(f2(nil), "MIDDLE", true, 200) != nil {
		t.Fatal("remake süresinde skor üretilmemeli")
	}
}

func TestPhasePresenceByDuration(t *testing.T) {
	ps := PhaseScoresFor(f2(nil), "MIDDLE", false, 1200) // 20 dk
	if ps == nil || ps.Laning == nil || ps.Mid == nil {
		t.Fatal("20dk maçta laning+mid olmalı")
	}
	if ps.Late != nil {
		t.Fatal("20dk maçta late fazı olmamalı")
	}
	ps = PhaseScoresFor(f2(nil), "MIDDLE", false, 700) // 11.6 dk (erken FF)
	if ps.Mid != nil || ps.Late != nil {
		t.Fatal("14dk altı maçta yalnız laning olmalı")
	}
}

func TestStompedLaningScoresHigh(t *testing.T) {
	won := PhaseScoresFor(f2(func(f *TlFeatures) {
		f.Gd10, f.Xd10, f.Gd15, f.Xd15 = 1800, 1200, 3000, 2500
		f.K1, f.A1, f.Ob1 = 3, 2, 1
	}), "MIDDLE", true, 1800)
	lost := PhaseScoresFor(f2(func(f *TlFeatures) {
		f.Gd10, f.Xd10, f.Gd15, f.Xd15 = -1800, -1200, -3000, -2500
		f.D1 = 3
	}), "MIDDLE", false, 1800)
	if *won.Laning <= *lost.Laning {
		t.Fatalf("ezen koridor (%v) ezilenden (%v) yüksek olmalı", *won.Laning, *lost.Laning)
	}
	if *won.Laning < 7 {
		t.Fatalf("dominant laning 7+ beklenir, %v", *won.Laning)
	}
	if *lost.Laning > 4 {
		t.Fatalf("ezilen laning 4- beklenir, %v", *lost.Laning)
	}
}

func TestSupportAssistWeighting(t *testing.T) {
	// Aynı satırlar: 0 kill, bol asist. Destek laner'dan yüksek puanlamalı.
	over := func(f *TlFeatures) { f.A1, f.A2 = 4, 6 }
	sup := PhaseScoresFor(f2(over), "UTILITY", false, 1500)
	lan := PhaseScoresFor(f2(over), "BOTTOM", false, 1500)
	if *sup.Mid <= *lan.Mid {
		t.Fatalf("asist-ağır oyunda destek (%v) laner'dan (%v) yüksek olmalı", *sup.Mid, *lan.Mid)
	}
}

func TestJungleObjectiveWeighting(t *testing.T) {
	over := func(f *TlFeatures) { f.Ob2 = 3 }
	jg := PhaseScoresFor(f2(over), "JUNGLE", false, 1500)
	mid := PhaseScoresFor(f2(over), "MIDDLE", false, 1500)
	if *jg.Mid <= *mid.Mid {
		t.Fatalf("objektif-ağır oyunda jungle (%v) laner'dan (%v) yüksek puan almalı", *jg.Mid, *mid.Mid)
	}
}

func TestComebackBonus(t *testing.T) {
	base := f2(func(f *TlFeatures) { f.K3, f.A3 = 2, 3 })
	flat := PhaseScoresFor(base, "MIDDLE", true, 2000)
	cb := base
	cb.Td = 8000
	boosted := PhaseScoresFor(cb, "MIDDLE", true, 2000)
	if boosted.Comeback != 1.5 {
		t.Fatalf("8k açıkta tam bonus beklenir, %v", boosted.Comeback)
	}
	if *boosted.Late <= *flat.Late {
		t.Fatal("geri dönüş bonusu late'e eklenmeli")
	}
	// Kaybedilen maçta bonus yok.
	if lostCb := PhaseScoresFor(cb, "MIDDLE", false, 2000); lostCb.Comeback != 0 {
		t.Fatal("kaybedilen maçta geri dönüş bonusu olmamalı")
	}
}

func TestNoLaneOpponentRenormalizes(t *testing.T) {
	ps := PhaseScoresFor(f2(func(f *TlFeatures) {
		f.LaneOk = false
		f.K1, f.A1 = 2, 2
	}), "TOP", false, 1200)
	if ps == nil || ps.Laning == nil {
		t.Fatal("rakipsiz koridorda da laning puanı üretilmeli")
	}
	// diff ağırlığı dağıtıldı: nötr oyuncudan (hiç istatistiksiz) yüksek olmalı.
	neutral := PhaseScoresFor(f2(func(f *TlFeatures) { f.LaneOk = false }), "TOP", false, 1200)
	if *ps.Laning <= *neutral.Laning {
		t.Fatal("agresyon bileşeni renorm sonrası da puana yansımalı")
	}
}

func TestTotalIsDurationWeighted(t *testing.T) {
	// 16 dk maç: mid yalnız 2 dk oynandı — total laning'e yakın olmalı.
	ps := PhaseScoresFor(f2(func(f *TlFeatures) {
		f.Gd10, f.Xd10 = 2500, 2500 // güçlü laning
		f.D2 = 4                    // kötü (ama kısa) mid
	}), "MIDDLE", true, 960)
	dLan := ps.Total - *ps.Laning
	dMid := ps.Total - *ps.Mid
	if abs(dLan) >= abs(dMid) {
		t.Fatalf("total (%v) laning'e (%v) mid'den (%v) yakın olmalı", ps.Total, *ps.Laning, *ps.Mid)
	}
}

func abs(v float64) float64 {
	if v < 0 {
		return -v
	}
	return v
}
