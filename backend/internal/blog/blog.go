// Package blog stores editorial posts written from the admin console.
//
// Neden veritabanı: blog ilk sürümde frontend'de statik TypeScript dizisiydi
// (lib/blog/posts.ts) — her yazı için deploy gerekiyordu. AdSense "düşük
// değerli içerik" reddinin cevabı düzenli içerik üretmek olduğundan yazı
// akışı deploy'dan bağımsız olmalı: panelden yaz, anında yayında.
//
// Bloklar JSON metni olarak saklanır (BlocksJSON). GraphQL'de blok başına tip
// birliği (union) açmak şemayı da resolver'ı da şişirirdi; blok sözleşmesi
// zaten frontend'de tipli (lib/blog/posts.ts Block) ve tek okuyucusu orası.
// Aynı desen matchTimeline'da da kullanılıyor (ham JSON).
package blog

import (
	"context"
	"errors"
	"strings"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Service is the blog_posts collection's gateway.
type Service struct {
	col *mongo.Collection
}

// Post is one editorial article. Slug is the document id — URL'ler
// /blog/<slug> olduğundan tekillik veritabanı düzeyinde garanti edilir.
type Post struct {
	Slug        string    `bson:"_id"`
	Title       string    `bson:"title"`
	Description string    `bson:"description"`
	Date        string    `bson:"date"`              // ISO (YYYY-MM-DD) — Article şeması + liste sırası
	Updated     string    `bson:"updated,omitempty"` // ISO; boşsa "güncellendi" gösterilmez
	Tags        []string  `bson:"tags"`
	Minutes     int       `bson:"minutes"`
	Cover       string    `bson:"cover,omitempty"` // kapak görseli (mutlak URL ya da DDragon yolu)
	BlocksJSON  string    `bson:"blocks"`          // frontend Block[] dizisi, JSON metni
	Published   bool      `bson:"published"`
	UpdatedAt   time.Time `bson:"updatedAt"`
}

func New(db *mongo.Database) *Service {
	return &Service{col: db.Collection("blog_posts")}
}

// ErrInvalid is returned for input the store refuses to persist.
var ErrInvalid = errors.New("blog: geçersiz yazı")

// List returns posts newest-first. publishedOnly kamu yolunun kullandığı
// filtredir; admin listesi taslakları da görür.
func (s *Service) List(ctx context.Context, publishedOnly bool) ([]Post, error) {
	filter := bson.M{}
	if publishedOnly {
		filter["published"] = true
	}
	cur, err := s.col.Find(ctx, filter, options.Find().
		SetSort(bson.D{{Key: "date", Value: -1}, {Key: "_id", Value: 1}}))
	if err != nil {
		return nil, err
	}
	var posts []Post
	if err := cur.All(ctx, &posts); err != nil {
		return nil, err
	}
	return posts, nil
}

// Get returns one post; published olmayan yazı kamu yolundan istenirse
// (publishedOnly) bulunamamış sayılır.
func (s *Service) Get(ctx context.Context, slug string, publishedOnly bool) (*Post, error) {
	filter := bson.M{"_id": slug}
	if publishedOnly {
		filter["published"] = true
	}
	var p Post
	if err := s.col.FindOne(ctx, filter).Decode(&p); err != nil {
		if errors.Is(err, mongo.ErrNoDocuments) {
			return nil, nil
		}
		return nil, err
	}
	return &p, nil
}

// Upsert writes a post (create or edit). Slug normalize edilir: URL'de
// yaşayacağı için boşluk/büyük harf kabul edilmez.
func (s *Service) Upsert(ctx context.Context, p Post) (*Post, error) {
	p.Slug = NormalizeSlug(p.Slug)
	if p.Slug == "" || strings.TrimSpace(p.Title) == "" {
		return nil, ErrInvalid
	}
	if p.Tags == nil {
		p.Tags = []string{}
	}
	if p.BlocksJSON == "" {
		p.BlocksJSON = "[]"
	}
	if p.Date == "" {
		p.Date = time.Now().UTC().Format("2006-01-02")
	}
	p.UpdatedAt = time.Now()
	set := bson.M{
		"title":       p.Title,
		"description": p.Description,
		"date":        p.Date,
		"updated":     p.Updated,
		"tags":        p.Tags,
		"minutes":     p.Minutes,
		"cover":       p.Cover,
		"blocks":      p.BlocksJSON,
		"published":   p.Published,
		"updatedAt":   p.UpdatedAt,
	}
	if _, err := s.col.UpdateOne(ctx, bson.M{"_id": p.Slug},
		bson.M{"$set": set}, options.Update().SetUpsert(true)); err != nil {
		return nil, err
	}
	return &p, nil
}

// Delete removes a post permanently. Yayından kaldırmak için published:false
// yeterli — silme geri alınamaz.
func (s *Service) Delete(ctx context.Context, slug string) (bool, error) {
	res, err := s.col.DeleteOne(ctx, bson.M{"_id": NormalizeSlug(slug)})
	if err != nil {
		return false, err
	}
	return res.DeletedCount == 1, nil
}

// NormalizeSlug lowercases and strips everything that does not belong in a
// URL path segment. Türkçe harfler ASCII karşılıklarına düşer (ş→s) —
// aksi halde yüzde-kodlu, paylaşılması zor URL'ler çıkardı.
func NormalizeSlug(in string) string {
	repl := strings.NewReplacer(
		"ı", "i", "İ", "i", "ş", "s", "Ş", "s", "ğ", "g", "Ğ", "g",
		"ü", "u", "Ü", "u", "ö", "o", "Ö", "o", "ç", "c", "Ç", "c",
	)
	s := strings.ToLower(repl.Replace(strings.TrimSpace(in)))
	var b strings.Builder
	lastDash := false
	for _, r := range s {
		switch {
		case (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9'):
			b.WriteRune(r)
			lastDash = false
		case r == '-' || r == ' ' || r == '_' || r == '/':
			if !lastDash && b.Len() > 0 {
				b.WriteByte('-')
				lastDash = true
			}
		}
	}
	return strings.Trim(b.String(), "-")
}
