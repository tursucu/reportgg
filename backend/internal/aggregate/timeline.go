// Timeline aggregation: minute-by-minute Match-V5 timeline events folded into
// the same champion_stats buckets as foldMatch. Feeds the champion detail
// page's ability order matrix, item purchase timings (Time target) and
// purchase-ORDERED core builds — the parts final inventories can't tell.
//
// New counter families on champion_stats docs (all $inc, like items/runes):
//   sk.<level>_<slot>.g   skill chosen at that level (1-18 × slot 1-4)
//   maxo.<a>_<b>_<c>.g    max order of Q/W/E (slots by final points)
//   st.<item>.g           starter purchases (< 90s; duplicates count)
//   it.<item>.n/.ts       first-purchase count + summed seconds (avg = ts/n)
//   bo.<a>_<b>_<c>.g/.w   first three distinct purchases kept to game end,
//                         in PURCHASE order (unlike builds' slot-sorted trio)
//   tlg                   timelines folded into this bucket (denominator)
//
// Idempotence: the match doc's tla flag is the durable "already folded" mark —
// timeline docs expire (30d TTL) and may be refetched, tagg alone can't be
// trusted across that.
package aggregate

import (
	"context"
	"fmt"
	"log"
	"math"
	"runtime"
	"sort"
	"strconv"
	"sync"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo/options"

	"github.com/tursucu/reportgg/backend/internal/enrich"
	"github.com/tursucu/reportgg/backend/internal/insight"
	"github.com/tursucu/reportgg/backend/internal/storage"
)

const tlBatchSize = 150 // timeline'lar ağır (~400KB) — maç batch'inden küçük

// RunTimelines drains the tagg:false backlog forever (companion of Run).
func (s *Service) RunTimelines(ctx context.Context) {
	log.Printf("aggregate/timelines: starting (batch %d, every %s when idle)", tlBatchSize, loopInterval)
	for ctx.Err() == nil {
		n, err := s.ProcessTimelineBatch(ctx)
		if err != nil {
			s.errs.Capture(ctx, "aggregate", "timeline_batch", err, nil)
		}
		if n == tlBatchSize {
			continue
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(loopInterval):
		}
	}
}

// ProcessTimelineBatch folds up to tlBatchSize unprocessed timelines.
func (s *Service) ProcessTimelineBatch(ctx context.Context) (int, error) {
	docs, err := s.store.UnprocessedTimelines(ctx, tlBatchSize)
	if err != nil {
		return 0, err
	}
	if len(docs) == 0 {
		return 0, nil
	}

	ids := make([]string, len(docs))
	for i, d := range docs {
		ids[i] = d.MatchID
	}
	matches, err := s.store.MatchesByIDs(ctx, ids)
	if err != nil {
		return 0, err
	}

	// Decode+fold paralel (2026-07-09): ~400KB'lık timeline BSON decode'u
	// CPU-bound; tek goroutine ~300 maç/dk'da kalıyor, indirme (~2.6k/dk)
	// stok yığıyordu. Her worker KENDİ map'lerine katlar ($inc toplamsal,
	// embeds anahtarları maç-başına ayrık), sonda toplanır — flush ve
	// sonrası tek akışta kalır, çift sayım penceresi yok.
	type foldOut struct {
		incs, pIncs, embeds map[string]bson.M
		folded              []string
	}
	nw := runtime.GOMAXPROCS(0) / 2
	if nw < 2 {
		nw = 2
	}
	if nw > 8 {
		nw = 8
	}
	jobs := make(chan storage.TimelineDoc)
	outs := make([]foldOut, nw)
	var wg sync.WaitGroup
	for w := 0; w < nw; w++ {
		wg.Add(1)
		go func(o *foldOut) {
			defer wg.Done()
			o.incs, o.pIncs, o.embeds = map[string]bson.M{}, map[string]bson.M{}, map[string]bson.M{}
			for tl := range jobs {
				match, ok := matches[tl.MatchID]
				if !ok || match.Tla {
					continue // maç silinmiş ya da zaten katlanmış: yalnız tagg işaretle
				}
				if err := s.foldTimeline(ctx, tl, match, o.incs, o.pIncs, o.embeds); err != nil {
					s.errs.Capture(ctx, "aggregate", "fold_timeline", err, map[string]string{"matchId": tl.MatchID})
				}
				o.folded = append(o.folded, tl.MatchID)
			}
		}(&outs[w])
	}
	for _, tl := range docs {
		jobs <- tl
	}
	close(jobs)
	wg.Wait()

	incs := make(map[string]bson.M)
	pIncs := make(map[string]bson.M) // player_season satırlarına recap sayaçları
	embeds := make(map[string]bson.M)
	folded := make([]string, 0, len(docs))
	mergeIncs := func(dst, src map[string]bson.M) {
		for id, m := range src {
			d, ok := dst[id]
			if !ok {
				dst[id] = m
				continue
			}
			for k, v := range m {
				if cur, ok := d[k]; ok {
					d[k] = cur.(int64) + v.(int64)
				} else {
					d[k] = v
				}
			}
		}
	}
	for _, o := range outs {
		mergeIncs(incs, o.incs)
		mergeIncs(pIncs, o.pIncs)
		for id, e := range o.embeds { // maç-başına ayrık anahtarlar
			embeds[id] = e
		}
		folded = append(folded, o.folded...)
	}

	if err := s.flush(ctx, s.stats, incs); err != nil {
		return 0, err
	}
	if err := s.flushPlayer(ctx, s.pstats, pIncs, 5); err != nil {
		return 0, err
	}
	// derivedTl: ham silinmeden önce maç dokümanına oyuncu başına kompakt
	// blok gömülür (maç-maç timeline görünümleri + skor v2 buradan okur).
	if err := s.store.BulkSetDerivedTl(ctx, embeds); err != nil {
		return 0, err
	}
	if err := s.store.MarkTimelineFolded(ctx, folded); err != nil {
		return 0, err
	}
	// Katla-ve-sil: ham payload işini bitirdi — davranış tla bayrağında
	// yaşıyor, disk maliyeti taşınmaz (maç detayı altın grafiği geldiğinde
	// on-demand fetch yolu zaten var; görüntülenen timeline yeniden iner).
	if err := s.store.DeleteTimelines(ctx, ids); err != nil {
		return 0, err
	}
	return len(docs), nil
}

// tlPayload is the slice of a Match-V5 timeline we aggregate over.
type tlPayload struct {
	Info struct {
		Participants []struct {
			ParticipantID int    `bson:"participantId"`
			PUUID         string `bson:"puuid"`
		} `bson:"participants"`
		Frames []struct {
			Timestamp         int64                 `bson:"timestamp"`
			Events            []tlEvent             `bson:"events"`
			ParticipantFrames map[string]tlPartFrame `bson:"participantFrames"`
		} `bson:"frames"`
	} `bson:"info"`
}

// tlPartFrame is the per-minute participant snapshot (jungle rotası + seviye
// tempoları frame'lerden çıkar — timeline'da kamp olayı yok, rota YAKLAŞIK).
type tlPartFrame struct {
	Position struct {
		X int `bson:"x"`
		Y int `bson:"y"`
	} `bson:"position"`
	Level     int `bson:"level"`
	TotalGold int `bson:"totalGold"` // skor v2: gd10/gd15 + takım açığı
	Xp        int `bson:"xp"`        // skor v2: xd10/xd15
}

type tlEvent struct {
	Type          string `bson:"type"`
	ParticipantID int    `bson:"participantId"`
	ItemID        int    `bson:"itemId"`
	BeforeID      int    `bson:"beforeId"` // ITEM_UNDO: geri alınan eşya
	SkillSlot     int    `bson:"skillSlot"`
	LevelUpType   string `bson:"levelUpType"`
	Timestamp     int64  `bson:"timestamp"` // ms, maç başından
	// Skor v2 olayları (CHAMPION_KILL / ELITE_MONSTER_KILL / BUILDING_KILL /
	// TURRET_PLATE_DESTROYED).
	KillerID int   `bson:"killerId"`
	VictimID int   `bson:"victimId"`
	Assists  []int `bson:"assistingParticipantIds"`
	Position struct {
		X int `bson:"x"`
		Y int `bson:"y"`
	} `bson:"position"`
}

type tlPurchase struct {
	item int
	ts   int64
}

func (s *Service) foldTimeline(ctx context.Context, tl storage.TimelineDoc, match storage.MatchDoc, incs, pIncs map[string]bson.M, embeds map[string]bson.M) error {
	var m matchPayload
	if err := bson.Unmarshal(match.Data, &m); err != nil {
		return fmt.Errorf("unmarshal match: %w", err)
	}
	if !aggQueues[m.Info.QueueID] || m.Info.GameDuration < 300 {
		return nil
	}
	var t tlPayload
	if err := bson.Unmarshal(tl.Data, &t); err != nil {
		return fmt.Errorf("unmarshal timeline: %w", err)
	}

	// Bucket: foldMatch ile aynı anahtar (tier güncel ladder'dan çözülür —
	// maç agregasyonuyla arasındaki küçük kayma tier bucket'ları arasında
	// kabul edilebilir gürültü, ALL görünümünde tamamen kaybolur).
	patch := patchOf(m.Info.GameVersion)
	tier := s.matchTier(ctx, match.Participants)
	prefix := fmt.Sprintf("%s|%d|%s|%s|", patch, m.Info.QueueID, tier, platformOf(match.MatchID))

	// participantId → maç katılımcısı (champ/rol/win/final envanter).
	byPUUID := make(map[string]aggParticipant, len(m.Info.Participants))
	for _, p := range m.Info.Participants {
		byPUUID[p.PUUID] = p
	}
	byPid := make(map[int]aggParticipant, len(t.Info.Participants))
	for _, tp := range t.Info.Participants {
		if p, ok := byPUUID[tp.PUUID]; ok {
			byPid[tp.ParticipantID] = p
		}
	}

	inc := func(id, field string, by int64) {
		d, ok := incs[id]
		if !ok {
			d = bson.M{}
			incs[id] = d
		}
		if cur, ok := d[field]; ok {
			d[field] = cur.(int64) + by
		} else {
			d[field] = by
		}
	}

	// Skor v2 faz özellikleri: pid başına faz-indeksli K/D/A + objektif + roam.
	// Faz sınırları enrich ile aynı (laning <14dk, mid <25dk, late sonrası).
	type pFeat struct {
		k, d, a, ob [4]int // 1..3 faz indeksli
		rk          int
	}
	feats := map[int]*pFeat{}
	feat := func(pid int) *pFeat {
		f, ok := feats[pid]
		if !ok {
			f = &pFeat{}
			feats[pid] = f
		}
		return f
	}
	phaseOf := func(ts int64) int {
		switch {
		case ts < 840_000:
			return 1
		case ts < 1_500_000:
			return 2
		}
		return 3
	}
	// Oyuncunun "kendi koridoru" (roam tespiti): TOP→T, MID→M, BOT+SUP→B.
	ownLane := func(pid int) byte {
		switch byPid[pid].TeamPosition {
		case "TOP":
			return 'T'
		case "MIDDLE":
			return 'M'
		case "BOTTOM", "UTILITY":
			return 'B'
		}
		return 0 // jungle/bilinmeyen: roam sayılmaz
	}

	// Olayları katılımcı başına topla.
	purchases := make(map[int][]tlPurchase) // pid → alımlar (undo işlenmiş)
	skills := make(map[int][]int)           // pid → seviye sırasıyla slotlar
	for _, fr := range t.Info.Frames {
		for _, ev := range fr.Events {
			switch ev.Type {
			case "ITEM_PURCHASED":
				if ev.ItemID > 0 {
					purchases[ev.ParticipantID] = append(purchases[ev.ParticipantID], tlPurchase{ev.ItemID, ev.Timestamp})
				}
			case "ITEM_UNDO":
				// Satın almanın geri alınması: son eşleşen alımı düşür.
				if ev.BeforeID > 0 {
					list := purchases[ev.ParticipantID]
					for i := len(list) - 1; i >= 0; i-- {
						if list[i].item == ev.BeforeID {
							purchases[ev.ParticipantID] = append(list[:i], list[i+1:]...)
							break
						}
					}
				}
			case "SKILL_LEVEL_UP":
				if ev.LevelUpType == "NORMAL" && ev.SkillSlot >= 1 && ev.SkillSlot <= 4 {
					skills[ev.ParticipantID] = append(skills[ev.ParticipantID], ev.SkillSlot)
				}
			case "CHAMPION_KILL":
				ph := phaseOf(ev.Timestamp)
				if ev.KillerID > 0 {
					feat(ev.KillerID).k[ph]++
				}
				if ev.VictimID > 0 {
					feat(ev.VictimID).d[ph]++
				}
				for _, aid := range ev.Assists {
					feat(aid).a[ph]++
				}
				// Roam: laning fazında kendi koridoru dışındaki kill/asist.
				if ph == 1 {
					zone := laneZone(ev.Position.X, ev.Position.Y)
					credit := append([]int{}, ev.Assists...)
					if ev.KillerID > 0 {
						credit = append(credit, ev.KillerID)
					}
					for _, pid := range credit {
						if l := ownLane(pid); l != 0 && l != zone {
							feat(pid).rk++
						}
					}
				}
			case "ELITE_MONSTER_KILL", "BUILDING_KILL", "TURRET_PLATE_DESTROYED":
				ph := phaseOf(ev.Timestamp)
				if ev.KillerID > 0 {
					feat(ev.KillerID).ob[ph]++
				}
				for _, aid := range ev.Assists {
					feat(aid).ob[ph]++
				}
			}
		}
	}

	// Dakika frame'lerinden altın/xp anlık görüntüleri (10/15 dk; 10dk'dan kısa
	// maçta son frame) + takımın en büyük toplam altın açığı (geri dönüş ölçüsü).
	var fr10, fr15 map[string]tlPartFrame
	teamDefMax := map[int]int{}
	for _, fr := range t.Info.Frames {
		if len(fr.ParticipantFrames) == 0 {
			continue
		}
		if fr10 == nil && fr.Timestamp >= 600_000 {
			fr10 = fr.ParticipantFrames
		}
		if fr15 == nil && fr.Timestamp >= 900_000 {
			fr15 = fr.ParticipantFrames
		}
		gold := map[int]int{}
		for key, pf := range fr.ParticipantFrames {
			pid, _ := strconv.Atoi(key)
			if p, ok := byPid[pid]; ok {
				gold[p.TeamID] += pf.TotalGold
			}
		}
		for _, pair := range [2][2]int{{100, 200}, {200, 100}} {
			if def := gold[pair[1]] - gold[pair[0]]; def > teamDefMax[pair[0]] {
				teamDefMax[pair[0]] = def
			}
		}
	}
	if fr10 == nil && len(t.Info.Frames) > 0 {
		fr10 = t.Info.Frames[len(t.Info.Frames)-1].ParticipantFrames
	}

	pInc := func(id, field string, by int64) {
		d, ok := pIncs[id]
		if !ok {
			d = bson.M{}
			pIncs[id] = d
		}
		if cur, ok := d[field]; ok {
			d[field] = cur.(int64) + by
		} else {
			d[field] = by
		}
	}
	season := seasonOf(match.GameEndTs)
	embed := bson.M{}

	// DNA benchmark sayaçları (tier ortalaması radar katmanı): maç BİR kez
	// katılır — dnab claim'i fold ile tek seferlik backfill'in yarışını çözer.
	dnaOK, dnaErr := s.store.ClaimDnaBench(ctx, match.MatchID)
	if dnaErr != nil {
		s.errs.Capture(ctx, "aggregate", "dna_claim", dnaErr, map[string]string{"matchId": match.MatchID})
	}

	// puuid → participantId (frame anahtarları pid string'i).
	pidOf := make(map[string]int, len(t.Info.Participants))
	for _, tp := range t.Info.Participants {
		pidOf[tp.PUUID] = tp.ParticipantID
	}

	for pid, p := range byPid {
		if p.ChampionName == "" {
			continue
		}
		role := p.TeamPosition
		if role == "" {
			role = "UNKNOWN"
		}
		id := prefix + p.ChampionName + "|" + role
		// Recap sayaçları oyuncunun sezonluk şampiyon satırına da akar.
		playerRow := ""
		if season != "" && p.PUUID != "" {
			playerRow = fmt.Sprintf("%s|%d|%s|%s|%s", p.PUUID, m.Info.QueueID, season, p.ChampionName, role)
		}
		perPlayer := bson.M{}
		inc(id, "tlg", 1)

		// Skill matrisi + max order.
		seq := skills[pid]
		points := [5]int{}
		reach := [5]int{99, 99, 99, 99, 99} // slotun 5 puana ulaştığı sıra
		for i, slot := range seq {
			if i < 18 {
				inc(id, fmt.Sprintf("sk.%d_%d.g", i+1, slot), 1)
			}
			points[slot]++
			if points[slot] == 5 && reach[slot] == 99 {
				reach[slot] = i
			}
		}
		if len(seq) >= 6 { // çok kısa maçlarda max order anlamsız
			order := []int{1, 2, 3}
			sort.SliceStable(order, func(a, b int) bool {
				sa, sb := order[a], order[b]
				if points[sa] != points[sb] {
					return points[sa] > points[sb]
				}
				return reach[sa] < reach[sb]
			})
			inc(id, fmt.Sprintf("maxo.%d_%d_%d.g", order[0], order[1], order[2]), 1)
		}

		// Eşya alımları.
		final := map[int]bool{}
		for _, it := range []int{p.Item0, p.Item1, p.Item2, p.Item3, p.Item4, p.Item5} {
			if it > 0 {
				final[it] = true
			}
		}
		seen := map[int]bool{}
		kept := make([]int, 0, 6) // oyun sonuna dek tutulan alımlar, sırayla
		starters := make([]int, 0, 4)
		for _, pu := range purchases[pid] {
			if pu.ts < 90_000 {
				inc(id, fmt.Sprintf("st.%d.g", pu.item), 1)
				if playerRow != "" {
					pInc(playerRow, fmt.Sprintf("st.%d.g", pu.item), 1)
				}
				if len(starters) < 4 {
					starters = append(starters, pu.item)
				}
			}
			if !seen[pu.item] {
				seen[pu.item] = true
				inc(id, fmt.Sprintf("it.%d.n", pu.item), 1)
				inc(id, fmt.Sprintf("it.%d.ts", pu.item), pu.ts/1000)
				// Alım SIRASI: oyun sonuna dek tutulan farklı eşyalar —
				// starter penceresi hariç (Doran's/iksir slot yemesin;
				// ölçüldü: Ahri'de üçlünün başına @8sn Doran's Ring
				// giriyordu, 2026-07-09). İlk 3 = çekirdek (bo), 4-6 =
				// pozisyon bazlı eşya seçenekleri (op.gg "4th item" paritesi).
				if pu.ts >= 90_000 && len(kept) < 6 && final[pu.item] {
					kept = append(kept, pu.item)
				}
			}
		}
		if len(kept) >= 3 {
			key := fmt.Sprintf("bo.%d_%d_%d", kept[0], kept[1], kept[2])
			inc(id, key+".g", 1)
			if p.Win {
				inc(id, key+".w", 1)
			}
		}
		for pos := 3; pos < len(kept) && pos < 6; pos++ {
			key := fmt.Sprintf("i%d.%d", pos+1, kept[pos]) // i4/i5/i6.<itemId>
			inc(id, key+".g", 1)
			if p.Win {
				inc(id, key+".w", 1)
			}
		}

		// derivedTl bloğu (maça gömülür; ham timeline silinse de kalır).
		if len(starters) > 0 {
			perPlayer["st"] = starters
		}
		if len(seq) > 0 {
			b := make([]byte, 0, 18)
			for i, slot := range seq {
				if i >= 18 {
					break
				}
				b = append(b, byte('0'+slot))
			}
			perPlayer["sk"] = string(b)
		}
		var coreSecV int64
		if len(kept) > 0 {
			perPlayer["core"] = kept[0]
			if ts, ok := firstBuyTs(purchases[pid], kept[0]); ok {
				coreSecV = ts / 1000
				perPlayer["coreSec"] = coreSecV
			}
		}

		// Jungle rotası (YAKLAŞIK — kamp olayı yok; dakika frame'lerinin
		// pozisyonundan bölge dizisi): T=kendi üst orman, B=kendi alt orman,
		// E=rakip yarı, R=orta/nehir. Seviye 4 temposu frame level'ından.
		tlPid := pidOf[p.PUUID]
		if tlPid > 0 {
			route, l4Sec := jungleTrace(t, tlPid, p.TeamID)
			if l4Sec > 0 {
				inc(id, "jl4.s", l4Sec)
				inc(id, "jl4.n", 1)
				perPlayer["l4"] = l4Sec
			}
			if role == "JUNGLE" && route != "" {
				inc(id, fmt.Sprintf("jgr.%s.g", route), 1)
				if p.Win {
					inc(id, fmt.Sprintf("jgr.%s.w", route), 1)
				}
				if playerRow != "" {
					pInc(playerRow, fmt.Sprintf("jgr.%s.g", route), 1)
				}
				perPlayer["route"] = route
			}
		}
		// Skor v2 özellik bloğu (enrich.TlFeatures ile aynı bson anahtarları;
		// sıfır değerler yazılmaz — okumada zaten sıfır çözülür).
		perPlayer["sv"] = 2
		setNZ := func(k string, v int) {
			if v != 0 {
				perPlayer[k] = v
			}
		}
		if ft := feats[pid]; ft != nil {
			setNZ("k1", ft.k[1])
			setNZ("d1", ft.d[1])
			setNZ("a1", ft.a[1])
			setNZ("k2", ft.k[2])
			setNZ("d2", ft.d[2])
			setNZ("a2", ft.a[2])
			setNZ("k3", ft.k[3])
			setNZ("d3", ft.d[3])
			setNZ("a3", ft.a[3])
			setNZ("ob1", ft.ob[1])
			setNZ("ob2", ft.ob[2])
			setNZ("ob3", ft.ob[3])
			setNZ("rk", ft.rk)
		}
		setNZ("td", teamDefMax[p.TeamID])
		// Koridor rakibi: karşı takımda aynı teamPosition. Çözülürse gd/xd
		// farkları frame anlık görüntülerinden.
		var gd10v int
		if role != "UNKNOWN" && tlPid > 0 && fr10 != nil {
			for _, opp := range m.Info.Participants {
				if opp.TeamID == p.TeamID || opp.TeamPosition != p.TeamPosition {
					continue
				}
				oppPid := pidOf[opp.PUUID]
				own, okA := fr10[strconv.Itoa(tlPid)]
				their, okB := fr10[strconv.Itoa(oppPid)]
				if oppPid > 0 && okA && okB {
					perPlayer["lok"] = true
					gd10v = own.TotalGold - their.TotalGold
					setNZ("gd10", gd10v)
					setNZ("xd10", own.Xp-their.Xp)
					if fr15 != nil {
						if o15, ok := fr15[strconv.Itoa(tlPid)]; ok {
							if t15, ok := fr15[strconv.Itoa(oppPid)]; ok {
								setNZ("gd15", o15.TotalGold-t15.TotalGold)
								setNZ("xd15", o15.Xp-t15.Xp)
							}
						}
					}
				}
				break
			}
		}
		// DNA benchmark katkısı: insight.ContribsFor — formül insight'ta
		// yaşar, burada yalnız sayaçlara akıtılır (dna.* + dna.n payda).
		if dnaOK {
			tlf := enrich.TlFeatures{Gd10: gd10v}
			if ft := feats[pid]; ft != nil {
				tlf.K1, tlf.D1, tlf.A1 = ft.k[1], ft.d[1], ft.a[1]
				tlf.Ob1, tlf.Ob2, tlf.Ob3 = ft.ob[1], ft.ob[2], ft.ob[3]
				tlf.Rk = ft.rk
			}
			durMin := math.Max(1, float64(m.Info.GameDuration)/60)
			cspm := float64(p.TotalMinionsKilled+p.NeutralMinionsKilled) / durMin
			kp := -1.0
			if d, ok := match.Derived[p.PUUID]; ok {
				cspm = d.Cspm
				if d.Kp != nil {
					kp = *d.Kp
				}
			}
			c := insight.ContribsFor(&tlf, role, durMin, cspm,
				float64(p.VisionScore)/durMin, float64(p.Deaths)/durMin, kp, coreSecV)
			sc := func(v float64) int64 { return int64(math.Round(v * 1000)) }
			inc(id, "dna.n", 1)
			inc(id, "dna.ag", sc(c.Agg))
			inc(id, "dna.ob", sc(c.Obj))
			inc(id, "dna.di", sc(c.Disc))
			inc(id, "dna.ec", sc(c.Eco))
			inc(id, "dna.vi", sc(c.Vis))
			if c.HasTempo {
				inc(id, "dna.tp", sc(c.Tempo))
				inc(id, "dna.tpn", 1)
			}
			if c.HasKp {
				inc(id, "dna.kp", sc(c.Kp))
				inc(id, "dna.kpn", 1)
			}
			if p.Win {
				inc(id, "dna.w", 1)
				if durMin < 28 {
					inc(id, "dna.sw", 1)
				}
			}
		}
		if len(perPlayer) > 0 && p.PUUID != "" {
			embed[p.PUUID] = perPlayer
		}
	}
	if len(embed) > 0 {
		embeds[match.MatchID] = embed
	}
	return nil
}

// firstBuyTs returns the timestamp of an item's first purchase.
func firstBuyTs(list []tlPurchase, item int) (int64, bool) {
	for _, pu := range list {
		if pu.item == item {
			return pu.ts, true
		}
	}
	return 0, false
}

// jungleTrace derives an approximate early route (zone sequence over the
// first 4 minute-frames) and the level-4 timing in seconds (0 = unknown).
func jungleTrace(t tlPayload, pid, teamID int) (string, int64) {
	route := make([]byte, 0, 4)
	var l4Sec int64
	last := byte(0)
	for _, fr := range t.Info.Frames {
		pf, ok := fr.ParticipantFrames[fmt.Sprintf("%d", pid)]
		if !ok {
			continue
		}
		if l4Sec == 0 && pf.Level >= 4 {
			l4Sec = fr.Timestamp / 1000
		}
		if fr.Timestamp < 45_000 || fr.Timestamp > 260_000 || len(route) >= 4 {
			continue
		}
		x, y := pf.Position.X, pf.Position.Y
		// Mavi taraf (100) sol-alt üs; kırmızı için eksenleri aynala.
		if teamID == 200 {
			x, y = 14800-x, 14800-y
		}
		var z byte
		switch {
		case x+y > 16600:
			z = 'E' // rakip yarı
		case absInt(y-x) < 1500:
			z = 'R' // orta / nehir hattı
		case y > x:
			z = 'T' // kendi üst-taraf ormanı
		default:
			z = 'B' // kendi alt-taraf ormanı
		}
		if z != last {
			route = append(route, z)
			last = z
		}
	}
	return string(route), l4Sec
}

func absInt(v int) int {
	if v < 0 {
		return -v
	}
	return v
}

// laneZone classifies a map point into a lane corridor (roam tespiti —
// jungleTrace'in aynadan farklı: taraf-bağımsız, koridor yolu esaslı).
// Üst koridor sol+üst kenar boyunca koşar (x küçük VEYA y büyük), alt koridor
// tersi, orta çapraz bant. Hiçbirine 2000 birimden yakın değilse orman/nehir.
func laneZone(x, y int) byte {
	dTop := minInt(x, 14800-y)
	dBot := minInt(y, 14800-x)
	dMid := absInt(x-y) * 10 / 14 // çaprazın dik uzaklığı ≈ |x-y|/√2
	best, zone := dTop, byte('T')
	if dBot < best {
		best, zone = dBot, 'B'
	}
	if dMid < best {
		best, zone = dMid, 'M'
	}
	if best > 2000 {
		return 'J'
	}
	return zone
}

func minInt(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// PlayerBuild is one player's habitual setup on a champion, derived on demand
// from their stored matches (top-players satırı seçilince workbench bunu
// gösterir — global agregat değil, oyuncunun kendi rün sayfası/eşyaları).
type PlayerBuild struct {
	Games, Wins    int
	Spell1, Spell2 int
	PageKey        string // pages sayacıyla aynı format: style_k_p2_p3_p4_sub_s1_s2
	ShardKey       string // off_flex_def
	Items          []CountRow
	Starters       []int
	// Skills: "lvl_slot" anahtarlı sayaçlar (derivedTl.sk dizilerinden).
	Skills []CountRow
}

// PlayerChampionBuild scans a player's recent stored matches on one champion.
func (s *Service) PlayerChampionBuild(ctx context.Context, puuid, champ string, queue int) (*PlayerBuild, error) {
	docs, _, err := s.store.MatchesPage(ctx, puuid, &queue, 0, 80)
	if err != nil {
		return nil, err
	}
	out := &PlayerBuild{}
	pageN := map[string]int{}
	shardN := map[string]int{}
	spellN := map[string]int{}
	itemN := map[int]*CountRow{}
	startN := map[int]int{}
	skillN := map[string]int{}
	for _, doc := range docs {
		var m matchPayload
		if bson.Unmarshal(doc.Data, &m) != nil {
			continue
		}
		for _, p := range m.Info.Participants {
			if p.PUUID != puuid || p.ChampionName != champ {
				continue
			}
			out.Games++
			if p.Win {
				out.Wins++
			}
			s1, s2 := p.Summoner1ID, p.Summoner2ID
			if s1 > s2 {
				s1, s2 = s2, s1
			}
			spellN[fmt.Sprintf("%d_%d", s1, s2)]++
			if len(p.Perks.Styles) > 1 && len(p.Perks.Styles[0].Selections) == 4 && len(p.Perks.Styles[1].Selections) == 2 {
				pri, sec := p.Perks.Styles[0], p.Perks.Styles[1]
				pageN[fmt.Sprintf("%d_%d_%d_%d_%d_%d_%d_%d",
					pri.Style, pri.Selections[0].Perk, pri.Selections[1].Perk,
					pri.Selections[2].Perk, pri.Selections[3].Perk,
					sec.Style, sec.Selections[0].Perk, sec.Selections[1].Perk)]++
			}
			if sp := p.Perks.StatPerks; sp.Offense > 0 {
				shardN[fmt.Sprintf("%d_%d_%d", sp.Offense, sp.Flex, sp.Defense)]++
			}
			for _, it := range []int{p.Item0, p.Item1, p.Item2, p.Item3, p.Item4, p.Item5} {
				if it <= 0 {
					continue
				}
				row, ok := itemN[it]
				if !ok {
					row = &CountRow{Key: fmt.Sprintf("%d", it)}
					itemN[it] = row
				}
				row.Games++
				if p.Win {
					row.Wins++
				}
			}
			// derivedTl varsa oyuncunun starter + yetenek sırası alışkanlığı.
			if dtl, ok := doc.DerivedTl[puuid]; ok {
				for _, st := range dtl.St {
					startN[st]++
				}
				for i := 0; i < len(dtl.Sk); i++ {
					slot := int(dtl.Sk[i] - '0')
					if slot >= 1 && slot <= 4 {
						skillN[fmt.Sprintf("%d_%d", i+1, slot)]++
					}
				}
			}
		}
	}
	top := func(m map[string]int) string {
		best, bestN := "", 0
		for k, n := range m {
			if n > bestN {
				best, bestN = k, n
			}
		}
		return best
	}
	out.PageKey = top(pageN)
	out.ShardKey = top(shardN)
	if sp := top(spellN); sp != "" {
		fmt.Sscanf(sp, "%d_%d", &out.Spell1, &out.Spell2)
	}
	for _, row := range itemN {
		out.Items = append(out.Items, *row)
	}
	sort.Slice(out.Items, func(i, j int) bool { return out.Items[i].Games > out.Items[j].Games })
	if len(out.Items) > 6 {
		out.Items = out.Items[:6]
	}
	type sc struct {
		id, n int
	}
	scs := []sc{}
	for id, n := range startN {
		scs = append(scs, sc{id, n})
	}
	sort.Slice(scs, func(i, j int) bool { return scs[i].n > scs[j].n })
	for i := 0; i < len(scs) && i < 4; i++ {
		out.Starters = append(out.Starters, scs[i].id)
	}
	for k, n := range skillN {
		out.Skills = append(out.Skills, CountRow{Key: k, Games: int64(n)})
	}
	return out, nil
}

// TimingRow is a per-item first-purchase timing (count + average seconds).
type TimingRow struct {
	Key    string
	Count  int64
	SumSec int64
}

// KeyedTimings reads the it.<id>.{n,ts} map like KeyedCounts reads g/w maps.
func (s *Service) KeyedTimings(ctx context.Context, patch string, queue int, tier, region, champ, role string, limit int) ([]TimingRow, error) {
	rows, err := s.keyedRaw(ctx, patch, queue, tier, region, champ, role, "it")
	if err != nil {
		return nil, err
	}
	out := make([]TimingRow, 0, len(rows))
	for key, entry := range rows {
		out = append(out, TimingRow{Key: key, Count: toInt64(entry["n"]), SumSec: toInt64(entry["ts"])})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Count > out[j].Count })
	if len(out) > limit {
		out = out[:limit]
	}
	return out, nil
}

// keyedRaw merges one map field across a champion's bucket rows without
// assuming the entry shape (KeyedCounts/KeyedTimings share it).
func (s *Service) keyedRaw(ctx context.Context, patch string, queue int, tier, region, champ, role, field string) (map[string]bson.M, error) {
	match := s.bucketMatch(patch, queue, tier, region)
	match["champ"] = champ
	if role != "" {
		match["role"] = role
	} else {
		match["role"] = bson.M{"$ne": "_BAN"}
	}
	cur, err := s.stats.Find(ctx, match, options.Find().SetProjection(bson.M{field: 1}))
	if err != nil {
		return nil, err
	}
	var docs []bson.M
	if err := cur.All(ctx, &docs); err != nil {
		return nil, err
	}
	sums := make(map[string]bson.M)
	for _, doc := range docs {
		sub, _ := doc[field].(bson.M)
		for key, v := range sub {
			entry, _ := v.(bson.M)
			acc, ok := sums[key]
			if !ok {
				acc = bson.M{}
				sums[key] = acc
			}
			for f, val := range entry {
				if cur, ok := acc[f]; ok {
					acc[f] = toInt64(cur) + toInt64(val)
				} else {
					acc[f] = toInt64(val)
				}
			}
		}
	}
	return sums, nil
}
