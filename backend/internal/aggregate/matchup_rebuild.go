package aggregate

// player_matchups'ı ROL kırılımıyla yeniden kurar.
//
// Neden gerekli: anahtar 2026-08-02'ye dek puuid|queue|sezon|champ|opp'ydi —
// rol yoktu. Shen'i hem TOP hem MID oynayan bir oyuncuda iki koridorun
// rakipleri tek satır kümesinde toplanıyordu; profil kartını hangi koridordan
// açarsan aç aynı "vs" listesi geliyordu (kullanıcı bildirimi). Yeni anahtar
// role'ü taşıyor ama ESKİ satırlar geriye dönük bölünemez: maçların yeniden
// okunması gerekir.
//
// Neden ayrı bir iş: normal katlama `pagg` bayrağıyla korunuyor ve AYNI geçişte
// player_champion_stats'ı da yazıyor. Bayrağı sıfırlamak kariyer tablosunu ÇİFT
// sayardı. Bu iş yalnız matchup verisini yeniden üretir; kariyer tablosuna hiç
// dokunmaz, dolayısıyla Şampiyonlar sekmesinin kendisi bir an bile boşalmaz.
//
// Neden VARSAYILAN KAPALI: 1.5M maçın tam taraması, CX23'ün 1GB WiredTiger
// cache'ini süpürür ve kullanıcı yolunu yavaşlatır (tl_candidates ve
// DNA_BACKFILL derslerinin aynısı). PLAYER_MATCHUP_REBUILD=on ile açılır;
// tercihen AX52'ye taşındıktan sonra.
//
// İlerleme agg_meta'da bir imleçle tutulur (_id sırası): iş yarıda kesilirse
// kaldığı yerden devam eder, aynı maç iki kez katlanmaz.
//
// GEÇİCİ KOLEKSİYONA yazılır ve bitince TAKAS edilir (renameCollection,
// dropTarget). İlk sürüm canlı koleksiyonu düşürüp yeniden dolduruyordu:
// ölçüldü, laptop'ta ~51k maç/dk ile bile bu ~30 dakika boyunca TÜM
// oyuncuların "vs" listelerinin boş görünmesi demekti. Şimdi eski satırlar
// iş bitene dek okunmaya devam eder (UI onları "tüm koridorlar" diye
// etiketler), takas anında yeni veriye geçilir.

import (
	"context"
	"log"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

const (
	matchupRebuildKey = "pmatchup_role_rebuild"
	tmpMatchupColl    = "player_matchups_rebuild"
)

type rebuildState struct {
	Done   bool   `bson:"done"`
	Cursor string `bson:"cursor"`
	Seen   int64  `bson:"seen"`
}

// RunPlayerMatchupRebuild folds every match's lane matchups into the
// role-keyed player_matchups collection, once per deployment history.
func (s *Service) RunPlayerMatchupRebuild(ctx context.Context) {
	var st rebuildState
	if err := s.meta.FindOne(ctx, bson.M{"_id": matchupRebuildKey}).Decode(&st); err == nil && st.Done {
		return
	}

	tmp := s.pmatchups.Database().Collection(tmpMatchupColl)
	if st.Cursor == "" {
		// Yarım kalmış önceki denemenin artığı temizlenir; CANLI koleksiyona
		// dokunulmaz (okuma yolu iş bitene dek eski satırları görür).
		if err := tmp.Drop(ctx); err != nil {
			s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_drop", err, nil)
			return
		}
		log.Println("aggregate/matchups: rol kırılımlı yeniden kurma başladı (geçici koleksiyon)")
	} else {
		log.Printf("aggregate/matchups: yeniden kurma devam ediyor (imleç %s, %d maç)", st.Cursor, st.Seen)
	}

	const batch = 400
	for {
		select {
		case <-ctx.Done():
			return
		default:
		}

		docs, err := s.store.MatchesAfterID(ctx, st.Cursor, batch)
		if err != nil {
			s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_scan", err, nil)
			time.Sleep(30 * time.Second)
			continue
		}
		if len(docs) == 0 {
			break
		}

		muIncs := make(map[string]bson.M)
		for _, doc := range docs {
			// foldPlayerMatch iki hedefi de doldurur; kariyer tarafını atıyoruz
			// (formül tek yerde kalsın diye ayrı bir kopya yazılmadı).
			throwaway := make(map[string]bson.M)
			var recs []recCand
			if err := s.foldPlayerMatch(doc, throwaway, muIncs, &recs); err != nil {
				s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_fold", err,
					map[string]string{"matchId": doc.MatchID})
			}
			st.Cursor = doc.MatchID
		}
		if err := s.flushPlayer(ctx, tmp, muIncs, 6); err != nil {
			s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_flush", err, nil)
			time.Sleep(30 * time.Second)
			continue
		}
		st.Seen += int64(len(docs))

		if _, err := s.meta.UpdateOne(ctx, bson.M{"_id": matchupRebuildKey},
			bson.M{"$set": bson.M{"cursor": st.Cursor, "seen": st.Seen, "done": false, "at": time.Now()}},
			options.Update().SetUpsert(true)); err != nil {
			s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_mark", err, nil)
		}
		if st.Seen%20000 < batch {
			log.Printf("aggregate/matchups: %d maç yeniden katlandı", st.Seen)
		}
	}

	// Takas: geçici koleksiyon canlının yerine geçer. Okuma yolu tek adımda
	// rol kırılımlı veriye döner; indeksler aşağıda yeniden kurulur (rename
	// indeksleri taşır ama yeni koleksiyonda hiç kurulmamıştı).
	db := s.pmatchups.Database()
	cmd := bson.D{
		{Key: "renameCollection", Value: db.Name() + "." + tmpMatchupColl},
		{Key: "to", Value: db.Name() + ".player_matchups"},
		{Key: "dropTarget", Value: true},
	}
	if err := db.Client().Database("admin").RunCommand(ctx, cmd).Err(); err != nil {
		s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_swap", err, nil)
		return // done işaretlenmez: sonraki açılışta imleçten devam edip yeniden dener
	}
	if _, err := s.pmatchups.Indexes().CreateOne(ctx, mongo.IndexModel{
		Keys: bson.D{{Key: "puuid", Value: 1}, {Key: "queue", Value: 1}, {Key: "champ", Value: 1}},
	}); err != nil {
		s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_index", err, nil)
	}
	if _, err := s.meta.UpdateOne(ctx, bson.M{"_id": matchupRebuildKey},
		bson.M{"$set": bson.M{"done": true, "seen": st.Seen, "at": time.Now()}},
		options.Update().SetUpsert(true)); err != nil {
		s.errs.Capture(ctx, "aggregate", "pmatchup_rebuild_done", err, nil)
	}
	log.Printf("aggregate/matchups: rol kırılımlı yeniden kurma bitti ve takas edildi (%d maç)", st.Seen)
}
