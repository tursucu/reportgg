package ads

import (
	"context"
	"time"

	"go.mongodb.org/mongo-driver/bson"
	"go.mongodb.org/mongo-driver/mongo"
	"go.mongodb.org/mongo-driver/mongo/options"
)

// Service manages ad slots: named placements on the site (home_top,
// profile_sidebar, ...) whose content the admin dashboard edits. The public
// API only ever sees enabled slots inside their date window.
type Service struct {
	col *mongo.Collection
}

// Slot is one ad placement's content.
type Slot struct {
	Key       string     `bson:"_id"`
	Name      string     `bson:"name"`
	Enabled   bool       `bson:"enabled"`
	Kind      string     `bson:"kind"` // image | html
	ImageURL  string     `bson:"imageUrl,omitempty"`
	LinkURL   string     `bson:"linkUrl,omitempty"`
	HTML      string     `bson:"html,omitempty"`
	StartsAt  *time.Time `bson:"startsAt,omitempty"`
	EndsAt    *time.Time `bson:"endsAt,omitempty"`
	UpdatedAt time.Time  `bson:"updatedAt"`
}

func New(db *mongo.Database) *Service {
	return &Service{col: db.Collection("ad_slots")}
}

// Active returns the enabled slots among keys whose date window contains now.
func (s *Service) Active(ctx context.Context, keys []string) ([]Slot, error) {
	now := time.Now()
	cur, err := s.col.Find(ctx, bson.M{
		"_id":     bson.M{"$in": keys},
		"enabled": true,
		"$and": []bson.M{
			{"$or": []bson.M{{"startsAt": nil}, {"startsAt": bson.M{"$lte": now}}}},
			{"$or": []bson.M{{"endsAt": nil}, {"endsAt": bson.M{"$gte": now}}}},
		},
	})
	if err != nil {
		return nil, err
	}
	var slots []Slot
	if err := cur.All(ctx, &slots); err != nil {
		return nil, err
	}
	return slots, nil
}

// All returns every slot, disabled ones included (admin view).
func (s *Service) All(ctx context.Context) ([]Slot, error) {
	cur, err := s.col.Find(ctx, bson.M{}, options.Find().SetSort(bson.D{{Key: "_id", Value: 1}}))
	if err != nil {
		return nil, err
	}
	var slots []Slot
	if err := cur.All(ctx, &slots); err != nil {
		return nil, err
	}
	return slots, nil
}

// Upsert creates or replaces a slot.
func (s *Service) Upsert(ctx context.Context, slot Slot) (*Slot, error) {
	slot.UpdatedAt = time.Now()
	_, err := s.col.ReplaceOne(ctx, bson.M{"_id": slot.Key}, slot,
		options.Replace().SetUpsert(true))
	if err != nil {
		return nil, err
	}
	return &slot, nil
}

// Delete removes a slot; reports whether it existed.
func (s *Service) Delete(ctx context.Context, key string) (bool, error) {
	res, err := s.col.DeleteOne(ctx, bson.M{"_id": key})
	if err != nil {
		return false, err
	}
	return res.DeletedCount > 0, nil
}
