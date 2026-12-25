package ports

import "context"

// ResourceLeaseManager holds ownership until explicitly released or reconciled.
// Redis telemetry/cache is never a source of authorization.
type ResourceLeaseManager interface {
	ResumeVerifiedLease(ctx context.Context, resourceKey, ownerID string) error
	AcquireWithWait(ctx context.Context, resourceKey, ownerID string) error
	Release(ctx context.Context, resourceKey, ownerID string) error
	Hold(ctx context.Context, resourceKey, ownerID, reason string) error
}
