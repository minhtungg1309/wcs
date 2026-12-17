package ports

import "context"

// TxManager executes a function within a single atomic database transaction.
// Repositories automatically participate in the active transaction via ctx.
type TxManager interface {
	WithTx(ctx context.Context, fn func(ctx context.Context) error) error
}
