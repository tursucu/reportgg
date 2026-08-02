// Package insight — "Parmak İzi + LP Reçetesi" analiz sistemi (2026-07-20
// kullanıcı kararı; Mobalytics GPI'ın ŞEFFAF karşılığı, vizyon: aynı açık
// veriden daha iyi VE hesabı gösterilen analiz).
//
// Parmak izi: oyuncunun son ranked maçlarından 6 eksenli davranış vektörü
// (0-100, rol-normalize, formüller bu dosyada ve UI'da açık). Reçete:
// oyuncunun KENDİ maçlarından kanıtlı tırmanma içgörüleri (örneklem
// eşiğiyle; sayılar gösterilir, "hissiyat" satılmaz).
//
// Girdi: stored maçlar (data + derived + derivedTl sv:2 + lp atıfları).
// Yeni veri toplama YOK — Skor v2 hattının kariyer katmanı.
package insight

import (
	"math"
	"sort"
	"time"

	"go.mongodb.org/mongo-driver/bson"

	"github.com/tursucu/reportgg/backend/internal/enrich"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

// Axis keys (UI i18n anahtarlarıyla birebir).
const (
	AxAggression = "aggression"
	AxTempo      = "tempo"
	AxObjective  = "objective"
	AxDiscipline = "discipline"
	AxEconomy    = "economy"
	AxVision     = "vision"
)

type Axis struct {
	Key   string
	Value int // 0-100
}

// Recipe: tek bir kanıtlı içgörü. A/B karşılaştırmalı winrate'ler + örneklemler;
// frontend kind'a göre i18n şablonuyla cümleye döker.
type Recipe struct {
	Kind string  // gameLength | laningImpact | sessionTilt | poolFocus
	WrA  float64 // yüzde
	WrB  float64
	NA   int
	NB   int
	// Extra: kind'a özel etiket (gameLength: "short|mid|long" [en iyi kova],
	// poolFocus: en çok oynanan şampiyon adı).
	Extra string
}

type Fingerprint struct {
	Axes      []Axis
	Archetype string // arketip anahtarı (i18n)
	Games     int    // örneklem (sv2'li maç sayısı eksenler için)
	Recipes   []Recipe
	MainRole  string // en çok oynanan rol — benchmark rol filtresi
}

// matchPayload: ihtiyaç duyulan dilim (enrich deseninin kopyası — paketler
// arası import döngüsüne girmemek için lokal).
type matchPayload struct {
	Info struct {
		GameDuration int   `bson:"gameDuration"`
		QueueID      int   `bson:"queueId"`
		Participants []struct {
			PUUID                string `bson:"puuid"`
			TeamPosition         string `bson:"teamPosition"`
			ChampionName         string `bson:"championName"`
			Kills                int    `bson:"kills"`
			Deaths               int    `bson:"deaths"`
			Assists              int    `bson:"assists"`
			TotalMinionsKilled   int    `bson:"totalMinionsKilled"`
			NeutralMinionsKilled int    `bson:"neutralMinionsKilled"`
			VisionScore          int    `bson:"visionScore"`
			Win                  bool   `bson:"win"`
		} `bson:"participants"`
	} `bson:"info"`
}

// perMatch: bir maçtan çıkarılan, eksen/reçete hesaplarının tükettiği satır.
type perMatch struct {
	win      bool
	durMin   float64
	role     string
	champ    string
	endTs    int64
	kp       float64 // 0-1 (yoksa -1)
	cspm     float64
	visPmin  float64
	deathPm  float64
	tl       *enrich.TlFeatures
	coreSec  int64
	laning   float64 // faz skoru (sv2 değilse -1)
	lpDiff   *int
}

// FromMatches: dış API — stored maçlardan parmak izini üretir.
func FromMatches(docs []storage.MatchDoc, puuid string) *Fingerprint {
	return compute(extract(docs, puuid))
}

// extract: MatchDoc listesinden (yeniden eskiye) subject'in satırlarını çıkarır.
func extract(docs []storage.MatchDoc, puuid string) []perMatch {
	out := make([]perMatch, 0, len(docs))
	for _, doc := range docs {
		var m matchPayload
		if bson.Unmarshal(doc.Data, &m) != nil || m.Info.GameDuration < 300 {
			continue
		}
		for _, p := range m.Info.Participants {
			if p.PUUID != puuid {
				continue
			}
			durMin := math.Max(1, float64(m.Info.GameDuration)/60)
			row := perMatch{
				win:     p.Win,
				durMin:  durMin,
				role:    p.TeamPosition,
				champ:   p.ChampionName,
				endTs:   doc.GameEndTs,
				kp:      -1,
				cspm:    float64(p.TotalMinionsKilled+p.NeutralMinionsKilled) / durMin,
				visPmin: float64(p.VisionScore) / durMin,
				deathPm: float64(p.Deaths) / durMin,
				laning:  -1,
			}
			if d, ok := doc.Derived[puuid]; ok {
				if d.Kp != nil {
					row.kp = *d.Kp
				}
				row.cspm = d.Cspm
			}
			if dtl, ok := doc.DerivedTl[puuid]; ok && dtl.Sv >= 2 {
				tl := dtl.TlFeatures
				row.tl = &tl
				row.coreSec = dtl.CoreSec
				if ps := enrich.PhaseScoresFor(tl, p.TeamPosition, p.Win, m.Info.GameDuration); ps != nil && ps.Laning != nil {
					row.laning = *ps.Laning
				}
			}
			if lp, ok := doc.Lp[puuid]; ok && lp.Diff != nil {
				v := *lp.Diff
				row.lpDiff = &v
			}
			out = append(out, row)
		}
	}
	return out
}

// roleScale: eksen normalizasyonunda rol tabanları (şeffaf sabitler — Master+
// agregat ortalamalarından türetildi; UI "nasıl hesaplanır"da gösterilir).
type roleScale struct{ earlyKA, obj, cspm, vision float64 }

var scales = map[string]roleScale{
	"TOP":     {earlyKA: 3.0, obj: 2.0, cspm: 7.5, vision: 0.9},
	"JUNGLE":  {earlyKA: 4.0, obj: 4.5, cspm: 6.0, vision: 1.2},
	"MIDDLE":  {earlyKA: 3.5, obj: 2.0, cspm: 8.0, vision: 0.9},
	"BOTTOM":  {earlyKA: 3.5, obj: 2.2, cspm: 8.5, vision: 0.9},
	"UTILITY": {earlyKA: 4.0, obj: 2.2, cspm: 1.5, vision: 2.2},
}

func scaleFor(role string) roleScale {
	if s, ok := scales[role]; ok {
		return s
	}
	return roleScale{earlyKA: 3.5, obj: 2.2, cspm: 7.0, vision: 1.0}
}

func clamp100(v float64) int { return int(math.Round(math.Max(0, math.Min(100, v)))) }

// Contribs: TEK maçın eksenlere düşen katkıları (0-1). Hem oyuncu parmak izi
// hem tier benchmark sayaçları (fold-time $inc) buradan beslenir — formül
// iki yerde değil, yalnız burada yaşar.
type Contribs struct {
	Agg, Obj, Disc, Eco, Vis float64
	Tempo                    float64
	HasTempo                 bool // coreSec biliniyorsa
	Kp                       float64
	HasKp                    bool
}

// ContribsFor: maç başına eksen katkıları. kp yoksa -1 ver.
func ContribsFor(t *enrich.TlFeatures, role string, durMin, cspm, visPmin, deathPm, kp float64, coreSec int64) Contribs {
	s := scaleFor(role)
	c := Contribs{
		Agg:  math.Min(1, (float64(t.K1)+0.6*float64(t.A1)+0.7*float64(t.Rk))/s.earlyKA),
		Obj:  math.Min(1, float64(t.Ob1+t.Ob2+t.Ob3)/(s.obj*math.Max(1, durMin/25))),
		Disc: math.Max(0, 1-0.45*float64(t.D1)) * math.Max(0, 1-deathPm/0.28),
		Eco:  math.Min(1, 0.5*(cspm/s.cspm)+0.5*math.Max(0, 0.5+float64(t.Gd10)/3000)),
		Vis:  math.Min(1, visPmin/s.vision),
	}
	if coreSec > 0 {
		// Çekirdek eşyaya erken ulaşmak = tempo (roldeki tipik ~14-17dk bandı).
		c.Tempo = math.Max(0, math.Min(1, (1150-float64(coreSec-600))/1150*0.9+0.1))
		c.HasTempo = true
	}
	if kp >= 0 {
		c.Kp = kp
		c.HasKp = true
	}
	return c
}

// BenchSums: katkı toplamları — oyuncu tarafında compute()'un ara durumu,
// benchmark tarafında champion_stats'taki dna.* sayaçlarının okunmuş hali.
type BenchSums struct {
	N                              int // sv2'li maç (katkı) sayısı
	Agg, Obj, Disc, Eco, Vis       float64
	Tempo                          float64
	TempoN                         int
	Kp                             float64
	KpN                            int
	Wins, ShortWins                int // kısa (<28dk) galibiyet tempo kanıtı
}

// Add katkıyı toplama işler (win/shortWin çağıranın bilgisi).
func (s *BenchSums) Add(c Contribs, win bool, durMin float64) {
	s.N++
	s.Agg += c.Agg
	s.Obj += c.Obj
	s.Disc += c.Disc
	s.Eco += c.Eco
	s.Vis += c.Vis
	if c.HasTempo {
		s.Tempo += c.Tempo
		s.TempoN++
	}
	if c.HasKp {
		s.Kp += c.Kp
		s.KpN++
	}
	if win {
		s.Wins++
		if durMin < 28 {
			s.ShortWins++
		}
	}
}

// AxesFromSums: toplamları 0-100 eksen vektörüne çevirir — oyuncu ve
// benchmark AYNI karışımdan geçer (karşılaştırma dürüstlüğü).
func AxesFromSums(s BenchSums) []Axis {
	if s.N == 0 {
		return nil
	}
	fn := float64(s.N)
	tempoBase := 0.5
	if s.TempoN > 0 {
		tempoBase = s.Tempo / float64(s.TempoN)
	}
	if s.Wins > 0 {
		tempoBase = 0.7*tempoBase + 0.3*(float64(s.ShortWins)/float64(s.Wins))
	}
	kpBoost := 0.0
	if s.KpN > 0 {
		kpBoost = s.Kp / float64(s.KpN) // 0-1
	}
	return []Axis{
		{AxAggression, clamp100((0.75*(s.Agg/fn) + 0.25*kpBoost) * 100)},
		{AxTempo, clamp100(tempoBase * 100)},
		{AxObjective, clamp100(s.Obj / fn * 100)},
		{AxDiscipline, clamp100(s.Disc / fn * 100)},
		{AxEconomy, clamp100(s.Eco / fn * 100)},
		{AxVision, clamp100(s.Vis / fn * 100)},
	}
}

// compute: eksenler + arketip + reçeteler. rows yeniden→eskiye sıralı gelmeli.
func compute(rows []perMatch) *Fingerprint {
	if len(rows) == 0 {
		return nil
	}

	// --- Eksenler (yalnız sv2'li maçlar; timeline türevi olmadan davranış ölçülmez) ---
	var sums BenchSums
	for _, r := range rows {
		if r.tl == nil {
			continue
		}
		sums.Add(ContribsFor(r.tl, r.role, r.durMin, r.cspm, r.visPmin, r.deathPm, r.kp, r.coreSec), false, 0)
	}
	if sums.N == 0 {
		return &Fingerprint{Games: 0, Recipes: computeRecipes(rows), MainRole: mainRole(rows)}
	}
	// Kısa kazanç oranı tempo'ya karışır: erken bitirilen galibiyet tempo
	// kanıtı. Oyuncu tarafında TÜM maçlar sayılır (sv2 şartı yok) — Add'in
	// win parametresi bu yüzden yukarıda false: burada ayrıca toplanır.
	for _, r := range rows {
		if r.win {
			sums.Wins++
			if r.durMin < 28 {
				sums.ShortWins++
			}
		}
	}

	axes := AxesFromSums(sums)
	return &Fingerprint{
		Axes:      axes,
		Archetype: archetypeOf(axes),
		Games:     sums.N,
		Recipes:   computeRecipes(rows),
		MainRole:  mainRole(rows),
	}
}

// mainRole: en çok oynanan rol (benchmark'ın rol filtresi buradan).
func mainRole(rows []perMatch) string {
	counts := map[string]int{}
	best, bestN := "", 0
	for _, r := range rows {
		if r.role == "" {
			continue
		}
		counts[r.role]++
		if counts[r.role] > bestN {
			best, bestN = r.role, counts[r.role]
		}
	}
	return best
}

// archetypeOf: en baskın iki eksenden etiket (i18n anahtarı "arch_<a>_<b>",
// a<b alfabetik — 15 kombinasyon, sözlükte karşılıkları var).
func archetypeOf(axes []Axis) string {
	sorted := append([]Axis(nil), axes...)
	sort.SliceStable(sorted, func(i, j int) bool { return sorted[i].Value > sorted[j].Value })
	a, b := sorted[0].Key, sorted[1].Key
	if a > b {
		a, b = b, a
	}
	return "arch_" + a + "_" + b
}

const minBucket = 8 // reçete kovası başına en az maç — altında içgörü uydurmayız

func wr(w, n int) float64 {
	if n == 0 {
		return 0
	}
	return math.Round(float64(w)/float64(n)*1000) / 10
}

func computeRecipes(rows []perMatch) []Recipe {
	var out []Recipe

	// 1) Maç süresi: kısa (<28dk) / uzun (≥32dk) kovaları anlamlı ayrışıyorsa.
	var sw, sn, lw, ln int
	for _, r := range rows {
		if r.durMin < 28 {
			sn++
			if r.win {
				sw++
			}
		} else if r.durMin >= 32 {
			ln++
			if r.win {
				lw++
			}
		}
	}
	if sn >= minBucket && ln >= minBucket {
		a, b := wr(sw, sn), wr(lw, ln)
		if math.Abs(a-b) >= 8 {
			extra := "short"
			if b > a {
				extra = "long"
			}
			out = append(out, Recipe{Kind: "gameLength", WrA: a, WrB: b, NA: sn, NB: ln, Extra: extra})
		}
	}

	// 2) Laning etkisi: koridoru kazandığı (faz ≥6.5) vs kaybettiği (≤4.5) maçlar.
	var gw, gn, bw, bn int
	for _, r := range rows {
		if r.laning < 0 {
			continue
		}
		if r.laning >= 6.5 {
			gn++
			if r.win {
				gw++
			}
		} else if r.laning <= 4.5 {
			bn++
			if r.win {
				bw++
			}
		}
	}
	if gn >= minBucket && bn >= minBucket {
		out = append(out, Recipe{Kind: "laningImpact", WrA: wr(gw, gn), WrB: wr(bw, bn), NA: gn, NB: bn})
	}

	// 3) Seans yorgunluğu: aynı UTC günün 1-2. maçları vs 4+. maçları.
	type dayKey struct{ y, d int }
	perDay := map[dayKey][]int{} // gün → satır indeksleri (endTs artan)
	for i, r := range rows {
		t := time.UnixMilli(r.endTs).UTC()
		k := dayKey{t.Year(), t.YearDay()}
		perDay[k] = append(perDay[k], i)
	}
	var ew, en, tw, tn int // early(1-2) / tired(4+)
	for _, idx := range perDay {
		sort.Slice(idx, func(a, b int) bool { return rows[idx[a]].endTs < rows[idx[b]].endTs })
		for ord, i := range idx {
			switch {
			case ord < 2:
				en++
				if rows[i].win {
					ew++
				}
			case ord >= 3:
				tn++
				if rows[i].win {
					tw++
				}
			}
		}
	}
	if en >= minBucket && tn >= minBucket {
		a, b := wr(ew, en), wr(tw, tn)
		if a-b >= 8 { // yalnız gerçek düşüş varsa söyle
			out = append(out, Recipe{Kind: "sessionTilt", WrA: a, WrB: b, NA: en, NB: tn})
		}
	}

	// 4) Havuz odağı: en çok oynanan şampiyon vs geri kalan.
	champN := map[string]int{}
	for _, r := range rows {
		champN[r.champ]++
	}
	best, bestN := "", 0
	for c, cn := range champN {
		if cn > bestN {
			best, bestN = c, cn
		}
	}
	if bestN >= minBucket && len(rows)-bestN >= minBucket {
		var mw, ow int
		for _, r := range rows {
			if r.champ == best {
				if r.win {
					mw++
				}
			} else if r.win {
				ow++
			}
		}
		a, b := wr(mw, bestN), wr(ow, len(rows)-bestN)
		if math.Abs(a-b) >= 6 {
			out = append(out, Recipe{Kind: "poolFocus", WrA: a, WrB: b, NA: bestN, NB: len(rows) - bestN, Extra: best})
		}
	}

	return out
}
