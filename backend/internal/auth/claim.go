// Simge doğrulamalı hesap sahiplenme (2026-08-19 ürün kararı; RSO YOK).
//
// Akış: kullanıcı sahiplenmek istediği Riot hesabını girer → sistem RASTGELE
// bir profil simgesi seçer (herkesin sahip olduğu varsayılan simge havuzundan)
// → kullanıcı oyunda simgesini o simgeyle değiştirir → "doğrula" der →
// backend profili tazeler ve simge tutuyorsa hesap kullanıcıya bağlanır.
//
// Neden bu tasarım: RSO onayı beklemeden, oyuncunun hesabına gerçekten
// eriştiğini kanıtlayan tek yol istemcide görünür bir değişiklik yapmasıdır.
// op.gg/mobalytics da (RSO öncesi) aynı deseni kullandı.
//
// Kurallar:
//   - Kullanıcı başına EN FAZLA 1 hesap (users.puuid tekil kısmi indeksi).
//   - Bir hesabı iki kullanıcı sahiplenemez (aynı indeks).
//   - Meydan okuma 30 dakika geçerli (TTL indeksi siler).
//   - Hedef simge HER ZAMAN mevcut simgeden farklı seçilir — yoksa hiçbir şey
//     yapmadan "doğrulandı" denebilirdi.
//
// **Riot çağrısı bu pakette YOK**: doğrulama anında profili tazeleme işi
// çağırana (graph/resolver.go → service.UpdateSummoner) aittir; oradaki 60sn
// cooldown ve rate limiter aynen geçerlidir.
package auth

import (
	"context"
	"crypto/rand"
	"errors"
	"math/big"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

var (
	ErrClaimExists   = errors.New("auth: user already claimed an account")
	ErrAccountTaken  = errors.New("auth: account already claimed by someone else")
	ErrClaimMismatch = errors.New("auth: profile icon does not match the challenge")
	ErrNoClaim       = errors.New("auth: no pending claim")
)

// ClaimTTL: meydan okumanın geçerlilik süresi.
const ClaimTTL = 30 * time.Minute

// claimIcons: OYUNDAKİ HERKESİN sahip olduğu klasik varsayılan profil
// simgeleri (0-28 aralığı, League'in açılıştan beri gelen seti). Ücretli/
// etkinlik simgesi seçilirse kullanıcı doğrulamayı TAMAMLAYAMAZ — bu yüzden
// havuz bilerek dar ve kalıcı tutuldu.
var claimIcons = []int{
	0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
	10, 11, 12, 13, 14, 15, 16, 17, 18, 19,
	20, 21, 22, 23, 24, 25, 26, 27, 28,
}

// Claim — bekleyen simge meydan okuması. _id = userID: kullanıcı başına tek
// aktif meydan okuma (yenisi eskisini ezer).
type Claim struct {
	UserID     string    `bson:"_id"`
	PUUID      string    `bson:"puuid"`
	GameName   string    `bson:"gameName"`
	TagLine    string    `bson:"tagLine"`
	Region     string    `bson:"region"`
	TargetIcon int       `bson:"targetIcon"`
	FromIcon   int       `bson:"fromIcon"`
	CreatedAt  time.Time `bson:"createdAt"`
	ExpiresAt  time.Time `bson:"expiresAt"`
	Attempts   int       `bson:"attempts"`
}

// pickIcon: mevcut simgeden FARKLI rastgele hedef (crypto/rand — tahmin
// edilebilir hedef, sahiplenmeyi zayıflatır).
func pickIcon(current int) int {
	for i := 0; i < 16; i++ {
		n, err := rand.Int(rand.Reader, big.NewInt(int64(len(claimIcons))))
		if err != nil {
			break
		}
		if v := claimIcons[n.Int64()]; v != current {
			return v
		}
	}
	// Kriptografik kaynak çalışmıyorsa bile farklı bir değer dön.
	for _, v := range claimIcons {
		if v != current {
			return v
		}
	}
	return claimIcons[0]
}

// StartClaim opens (or replaces) a claim challenge for the user.
// currentIcon: oyuncunun ŞU ANKİ simgesi (çağıran profilden okur) — hedef
// bundan farklı seçilir.
func (s *Service) StartClaim(ctx context.Context, userID string, p ClaimTarget, currentIcon int) (*Claim, error) {
	u, err := s.UserByID(ctx, userID)
	if err != nil {
		return nil, err
	}
	if u.PUUID != "" {
		return nil, ErrClaimExists
	}
	// Hesap başkasına bağlı mı?
	if other, err := s.UserByPUUID(ctx, p.PUUID); err == nil && other.ID != userID {
		return nil, ErrAccountTaken
	} else if err != nil && !errors.Is(err, ErrNotFound) {
		return nil, err
	}
	now := s.now().UTC()
	c := Claim{
		UserID: userID, PUUID: p.PUUID, GameName: p.GameName, TagLine: p.TagLine,
		Region: p.Region, TargetIcon: pickIcon(currentIcon), FromIcon: currentIcon,
		CreatedAt: now, ExpiresAt: now.Add(ClaimTTL),
	}
	_, err = s.claims.ReplaceOne(ctx, bson.M{"_id": userID}, c, options.Replace().SetUpsert(true))
	if err != nil {
		return nil, err
	}
	return &c, nil
}

// ClaimTarget — sahiplenilmek istenen hesabın kimliği.
type ClaimTarget struct {
	PUUID    string
	GameName string
	TagLine  string
	Region   string
}

// PendingClaim returns the active challenge, if any.
func (s *Service) PendingClaim(ctx context.Context, userID string) (*Claim, error) {
	var c Claim
	err := s.claims.FindOne(ctx, bson.M{"_id": userID}).Decode(&c)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNoClaim
	}
	if err != nil {
		return nil, err
	}
	if s.now().UTC().After(c.ExpiresAt) {
		_, _ = s.claims.DeleteOne(ctx, bson.M{"_id": userID})
		return nil, ErrNoClaim
	}
	return &c, nil
}

// CompleteClaim binds the account when the observed icon matches the target.
// observedIcon TAZE olmalı (çağıran Riot'tan yeni çekmiş olmalı) — bayat
// profil simgesiyle doğrulama, sahiplenmeyi anlamsızlaştırır.
func (s *Service) CompleteClaim(ctx context.Context, userID string, observedIcon int) (*User, error) {
	c, err := s.PendingClaim(ctx, userID)
	if err != nil {
		return nil, err
	}
	_, _ = s.claims.UpdateByID(ctx, userID, bson.M{"$inc": bson.M{"attempts": 1}})
	if observedIcon != c.TargetIcon {
		return nil, ErrClaimMismatch
	}
	now := s.now().UTC()
	res := s.users.FindOneAndUpdate(ctx,
		// Yalnız hâlâ hesapsızsa bağla (iki sekmeden yarış olmasın).
		bson.M{"_id": userID, "puuid": bson.M{"$exists": false}},
		bson.M{"$set": bson.M{
			"puuid": c.PUUID, "region": c.Region,
			"gameName": c.GameName, "tagLine": c.TagLine,
			"claimedAt": now, "updatedAt": now,
		}},
		options.FindOneAndUpdate().SetReturnDocument(options.After))
	var u User
	if err := res.Decode(&u); err != nil {
		if mongo.IsDuplicateKeyError(err) {
			return nil, ErrAccountTaken // tekil puuid indeksi: başkası kapmış
		}
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, ErrClaimExists // bu kullanıcının zaten hesabı var
		}
		return nil, err
	}
	_, _ = s.claims.DeleteOne(ctx, bson.M{"_id": userID})
	return &u, nil
}

// ReleaseClaim unbinds the account (kullanıcı hesabını bırakır; aynı hesap
// başkası tarafından yeniden sahiplenilebilir).
func (s *Service) ReleaseClaim(ctx context.Context, userID string) (*User, error) {
	now := s.now().UTC()
	res := s.users.FindOneAndUpdate(ctx, bson.M{"_id": userID},
		bson.M{
			"$unset": bson.M{"puuid": "", "region": "", "gameName": "", "tagLine": "", "claimedAt": ""},
			"$set":   bson.M{"updatedAt": now},
		},
		options.FindOneAndUpdate().SetReturnDocument(options.After))
	var u User
	if err := res.Decode(&u); err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, ErrNotFound
		}
		return nil, err
	}
	_, _ = s.claims.DeleteOne(ctx, bson.M{"_id": userID})
	return &u, nil
}

// UserByPUUID: bir Riot hesabını hangi üyenin sahiplendiği (profil sayfasında
// "doğrulanmış hesap" rozeti + çakışma kontrolü).
func (s *Service) UserByPUUID(ctx context.Context, puuid string) (*User, error) {
	if puuid == "" {
		return nil, ErrNotFound
	}
	var u User
	err := s.users.FindOne(ctx, bson.M{"puuid": puuid}).Decode(&u)
	if errors.Is(err, mongo.ErrNoDocuments) {
		return nil, ErrNotFound
	}
	return &u, err
}
