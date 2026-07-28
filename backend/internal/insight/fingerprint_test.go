package insight

import (
	"testing"

	"github.com/tursucu/reportgg/backend/internal/enrich"
)

func mk(over func(*perMatch)) perMatch {
	r := perMatch{
		win: true, durMin: 30, role: "MIDDLE", champ: "Ahri",
		endTs: 1_780_000_000_000, kp: 0.5, cspm: 7.5, visPmin: 0.8,
		deathPm: 0.13, laning: 5.5,
		tl: &enrich.TlFeatures{Sv: 2, K1: 1, A1: 1, D1: 1, Ob2: 1, Gd10: 0},
		coreSec: 900,
	}
	if over != nil {
		over(&r)
	}
	return r
}

func rowsN(n int, over func(i int, r *perMatch)) []perMatch {
	out := make([]perMatch, n)
	for i := range out {
		out[i] = mk(nil)
		// maçları ayrı günlere yay (seans içgörüsü ayrı test edilir)
		out[i].endTs += int64(i) * 86_400_000
		if over != nil {
			over(i, &out[i])
		}
	}
	return out
}

func axVal(f *Fingerprint, key string) int {
	for _, a := range f.Axes {
		if a.Key == key {
			return a.Value
		}
	}
	return -1
}

func TestAggressiveVsPassive(t *testing.T) {
	aggro := compute(rowsN(20, func(_ int, r *perMatch) {
		r.tl.K1, r.tl.A1, r.tl.Rk, r.kp = 4, 3, 2, 0.75
	}))
	passive := compute(rowsN(20, func(_ int, r *perMatch) {
		r.tl.K1, r.tl.A1, r.tl.Rk, r.kp = 0, 0, 0, 0.25
	}))
	if axVal(aggro, AxAggression) <= axVal(passive, AxAggression) {
		t.Fatalf("agresif oyuncu ekseni yüksek olmalı: %d vs %d",
			axVal(aggro, AxAggression), axVal(passive, AxAggression))
	}
	if axVal(aggro, AxAggression) < 70 || axVal(passive, AxAggression) > 35 {
		t.Fatalf("uçlar ayrışmalı: aggro=%d passive=%d",
			axVal(aggro, AxAggression), axVal(passive, AxAggression))
	}
}

func TestRoleNormalization(t *testing.T) {
	// Aynı ham vizyon: destekte sıradan, mid'de olağanüstü sayılmalı.
	sup := compute(rowsN(15, func(_ int, r *perMatch) { r.role = "UTILITY"; r.visPmin = 2.0 }))
	mid := compute(rowsN(15, func(_ int, r *perMatch) { r.role = "MIDDLE"; r.visPmin = 2.0 }))
	if axVal(mid, AxVision) <= axVal(sup, AxVision) {
		t.Fatalf("rol normalizasyonu: mid %d > sup %d olmalı", axVal(mid, AxVision), axVal(sup, AxVision))
	}
}

func TestArchetypeFromTopAxes(t *testing.T) {
	f := compute(rowsN(15, func(_ int, r *perMatch) {
		r.tl.K1, r.tl.A1, r.tl.Rk, r.kp = 5, 4, 2, 0.8 // agresyon tavan
		r.visPmin = 3.0                                 // vizyon tavan
		r.cspm, r.tl.Gd10, r.coreSec = 3.0, -1500, 1500 // eco+tempo dip
		r.deathPm, r.tl.D1 = 0.3, 4                     // disiplin dip
		r.tl.Ob1, r.tl.Ob2, r.tl.Ob3 = 0, 0, 0
	}))
	if f.Archetype != "arch_aggression_vision" {
		t.Fatalf("arketip baskın iki eksenden gelmeli, geldi: %s", f.Archetype)
	}
}

func TestRecipeGameLength(t *testing.T) {
	// 10 kısa maç %80, 10 uzun maç %30 → gameLength reçetesi çıkmalı.
	rows := rowsN(20, func(i int, r *perMatch) {
		if i < 10 {
			r.durMin = 24
			r.win = i < 8
		} else {
			r.durMin = 36
			r.win = i < 13
		}
	})
	f := compute(rows)
	var found *Recipe
	for i := range f.Recipes {
		if f.Recipes[i].Kind == "gameLength" {
			found = &f.Recipes[i]
		}
	}
	if found == nil {
		t.Fatal("gameLength reçetesi bekleniyordu")
	}
	if found.Extra != "short" || found.WrA != 80 || found.WrB != 30 {
		t.Fatalf("beklenmeyen reçete: %+v", *found)
	}
}

func TestRecipeSessionTilt(t *testing.T) {
	// Aynı gün 6 maç × 4 gün: ilk 2'si galibiyet, 4.+ hepsi mağlubiyet.
	var rows []perMatch
	for day := 0; day < 4; day++ {
		for g := 0; g < 6; g++ {
			r := mk(nil)
			// gün başı (UTC 00:00) + g saat — maçlar aynı UTC gününde kalsın
			r.endTs = int64(1_780_012_800_000) + int64(day)*86_400_000 + int64(g)*3_600_000
			r.win = g < 2
			rows = append(rows, r)
		}
	}
	f := compute(rows)
	var found *Recipe
	for i := range f.Recipes {
		if f.Recipes[i].Kind == "sessionTilt" {
			found = &f.Recipes[i]
		}
	}
	if found == nil {
		t.Fatal("sessionTilt reçetesi bekleniyordu")
	}
	if found.WrA != 100 || found.WrB != 0 {
		t.Fatalf("beklenmeyen tilt reçetesi: %+v", *found)
	}
}

func TestSmallSampleProducesNoRecipes(t *testing.T) {
	f := compute(rowsN(5, nil))
	if len(f.Recipes) != 0 {
		t.Fatalf("küçük örneklemde reçete uydurulmamalı: %+v", f.Recipes)
	}
}

func TestNoTimelineStillGivesRecipes(t *testing.T) {
	// derivedTl'siz eski maçlar: eksen yok (Games=0) ama süre/havuz reçeteleri çalışır.
	rows := rowsN(20, func(i int, r *perMatch) {
		r.tl = nil
		r.laning = -1
		if i < 10 {
			r.durMin, r.win = 24, i < 8
		} else {
			r.durMin, r.win = 36, i < 13
		}
	})
	f := compute(rows)
	if f == nil || f.Games != 0 {
		t.Fatalf("timeline'sız örneklemde Games=0 beklenir")
	}
	if len(f.Recipes) == 0 {
		t.Fatal("timeline'sız maçlardan da süre reçetesi çıkmalı")
	}
}
