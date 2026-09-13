package auth

// Admin okuma yolu: kontrol panelinin "Kullanıcılar" sekmesi. Yalnızca
// OKUR — panelden kullanıcı düzenlenmez (şifre/oturum işleri kullanıcının
// kendi akışlarında yaşar).
//
// Güvenlik notu: dönen User değerlerinde PassHash HER ZAMAN boşaltılır
// (sanitize). GraphQL modeli zaten şifre alanı taşımıyor, ama servis
// sınırında temizlemek "ileride biri User'ı loglarsa" kazasını kapatır.

import (
	"context"
	"regexp"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/bson/primitive"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// maxUserPage: tek sayfada dönebilecek en fazla kayıt (panelde 50 varsayılan).
const maxUserPage = 200

// UserStats — panel üstündeki sayaç şeridi.
type UserStats struct {
	Total    int
	Last24h  int
	Last7d   int
	Last30d  int
	Verified int
	Claimed  int // Riot hesabı sahiplenmiş (puuid dolu)
	Premium  int // plan == "premium"
}

// ListUsers, createdAt DESC sırayla sayfalanmış kullanıcı listesi + toplam
// sayıyı döner. `search` boş değilse e-posta VEYA gameName üzerinde
// büyük-küçük harf duyarsız "içerir" araması yapar (regex metakarakterleri
// kaçırılır — panel kutusuna `.*` yazan biri koleksiyonu taramasın).
//
// total, filtre UYGULANMIŞ eşleşme sayısıdır (sayfalama için doğru olan bu).
func (s *Service) ListUsers(ctx context.Context, limit, offset int, search string) ([]User, int, error) {
	if limit <= 0 {
		limit = 50
	}
	if limit > maxUserPage {
		limit = maxUserPage
	}
	if offset < 0 {
		offset = 0
	}

	filter := bson.M{}
	if q := strings.TrimSpace(search); q != "" {
		rx := primitive.Regex{Pattern: regexp.QuoteMeta(q), Options: "i"}
		filter["$or"] = []bson.M{
			{"email": rx},
			{"gameName": rx},
		}
	}

	total, err := s.users.CountDocuments(ctx, filter)
	if err != nil {
		return nil, 0, err
	}

	opt := options.Find().
		SetSort(bson.D{{Key: "createdAt", Value: -1}}).
		SetSkip(int64(offset)).
		SetLimit(int64(limit))
	cur, err := s.users.Find(ctx, filter, opt)
	if err != nil {
		return nil, 0, err
	}
	var out []User
	if err := cur.All(ctx, &out); err != nil {
		return nil, 0, err
	}
	for i := range out {
		// Şifre özeti servis sınırını GEÇMEZ; yalnızca "şifresi var mı"
		// bilgisi taşınır (Provider() için gerekli).
		out[i].HasPassword = out[i].PassHash != ""
		out[i].PassHash = ""
	}
	return out, int(total), nil
}

// UserStats tek $group agregasyonuyla tüm sayaçları çıkarır: koleksiyon bir
// kez taranır (users küçük; ayrı ayrı 7 countDocuments yerine tek tur).
func (s *Service) UserStats(ctx context.Context) (UserStats, error) {
	now := s.now().UTC()
	d1 := now.Add(-24 * time.Hour)
	d7 := now.AddDate(0, 0, -7)
	d30 := now.AddDate(0, 0, -30)

	sum := func(cond bson.M) bson.M {
		return bson.M{"$sum": bson.M{"$cond": []any{cond, 1, 0}}}
	}
	cur, err := s.users.Aggregate(ctx, []bson.M{
		{"$group": bson.M{
			"_id":      nil,
			"total":    bson.M{"$sum": 1},
			"last24h":  sum(bson.M{"$gte": []any{"$createdAt", d1}}),
			"last7d":   sum(bson.M{"$gte": []any{"$createdAt", d7}}),
			"last30d":  sum(bson.M{"$gte": []any{"$createdAt", d30}}),
			"verified": sum(bson.M{"$eq": []any{"$emailVerified", true}}),
			"claimed": sum(bson.M{"$and": []any{
				bson.M{"$ne": []any{bson.M{"$type": "$puuid"}, "missing"}},
				bson.M{"$ne": []any{"$puuid", ""}},
			}}),
			"premium": sum(bson.M{"$eq": []any{"$plan", "premium"}}),
		}},
	})
	if err != nil {
		return UserStats{}, err
	}
	var rows []struct {
		Total    int `bson:"total"`
		Last24h  int `bson:"last24h"`
		Last7d   int `bson:"last7d"`
		Last30d  int `bson:"last30d"`
		Verified int `bson:"verified"`
		Claimed  int `bson:"claimed"`
		Premium  int `bson:"premium"`
	}
	if err := cur.All(ctx, &rows); err != nil {
		return UserStats{}, err
	}
	if len(rows) == 0 {
		return UserStats{}, nil // hiç kullanıcı yok
	}
	r := rows[0]
	return UserStats{
		Total: r.Total, Last24h: r.Last24h, Last7d: r.Last7d, Last30d: r.Last30d,
		Verified: r.Verified, Claimed: r.Claimed, Premium: r.Premium,
	}, nil
}

// Provider, kullanıcının hangi giriş yollarına sahip olduğunu söyler:
// google | password | both (hiçbiri yoksa — olmamalı — "none").
func (u *User) Provider() string {
	pass := u.PassHash != "" || u.HasPassword
	switch {
	case u.GoogleID != "" && pass:
		return "both"
	case u.GoogleID != "":
		return "google"
	case pass:
		return "password"
	}
	return "none"
}
