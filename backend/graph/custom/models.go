// Package custom holds hand-written GraphQL backing models that the generated
// model package binds to (see gqlgen.yml). They live outside package graph to
// avoid an import cycle (model → custom, graph → model).
package custom

import "github.com/tursucu/reportgg/backend/internal/storage"

// PlayerModel backs the GraphQL Player type: it carries the stored player so
// field resolvers (profile, matches, lpHistory) know whose data to load.
type PlayerModel struct {
	Stored *storage.Player
}

// AdminModel backs the GraphQL Admin type. It is empty on purpose: reaching it
// already required a valid X-Admin-Token (checked in the Query.admin resolver),
// and every field resolves live from services.
type AdminModel struct{}
