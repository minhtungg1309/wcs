package postgres

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"github.com/redis/go-redis/v9"
)

type LeaseManager struct{ pool *pgxpool.Pool }

func NewLeaseManager(pool *pgxpool.Pool) *LeaseManager { return &LeaseManager{pool: pool} }

// ResumeVerifiedLease preserves ownership while reactivating a reconciled device.
func (m *LeaseManager) ResumeVerifiedLease(ctx context.Context, key, owner string) error {
	var conn pgQuerier = m.pool
	if tx, ok := txFromContext(ctx); ok {
		conn = tx
	}
	tag, err := conn.Exec(ctx, `UPDATE wcs.resource_leases SET status='HELD', reason=NULL, updated_at=now() WHERE resource_key=$1 AND owner_id=$2`, key, owner)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("cannot resume unowned lease %s", key)
	}
	return nil
}
func (m *LeaseManager) AcquireWithWait(ctx context.Context, key, owner string) error {
	ticker := time.NewTicker(250 * time.Millisecond)
	defer ticker.Stop()
	for {
		tag, err := m.pool.Exec(ctx, `
			INSERT INTO wcs.resource_leases(resource_key, owner_id, status)
			VALUES($1, $2, 'HELD')
			ON CONFLICT (resource_key) DO UPDATE
			SET updated_at = now()
			WHERE wcs.resource_leases.owner_id = EXCLUDED.owner_id
			  AND wcs.resource_leases.status = 'HELD'
		`, key, owner)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 1 {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-ticker.C:
		}
	}
}
func (m *LeaseManager) Release(ctx context.Context, key, owner string) error {
	tag, err := m.pool.Exec(ctx, "DELETE FROM wcs.resource_leases WHERE resource_key=$1 AND owner_id=$2", key, owner)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 1 {
		return nil
	}
	var existingOwner string
	err = m.pool.QueryRow(ctx, "SELECT owner_id FROM wcs.resource_leases WHERE resource_key=$1", key).Scan(&existingOwner)
	if err != nil {
		// Row does not exist -> already released (idempotent)
		return nil
	}
	return fmt.Errorf("lease %s owned by %s, not %s", key, existingOwner, owner)
}
func (m *LeaseManager) Hold(ctx context.Context, key, owner, reason string) error {
	tag, err := m.pool.Exec(ctx, `
		INSERT INTO wcs.resource_leases(resource_key, owner_id, status, reason, updated_at)
		VALUES($1, $2, 'RECONCILIATION', $3, now())
		ON CONFLICT (resource_key) DO UPDATE
		SET status = 'RECONCILIATION',
		    reason = EXCLUDED.reason,
		    updated_at = now()
		WHERE wcs.resource_leases.owner_id = EXCLUDED.owner_id
	`, key, owner, reason)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("lease ownership not confirmed")
	}
	return nil
}

// Mirror periodically publishes informational leases with short TTL. Database
// rows never expire automatically and all acquisition decisions use PostgreSQL.
func (m *LeaseManager) Mirror(ctx context.Context, cache *redis.Client) {
	if cache == nil {
		return
	}
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			readCtx, cancel := context.WithTimeout(ctx, time.Second)
			rows, err := m.pool.Query(readCtx, "SELECT resource_key,owner_id,status,COALESCE(reason,'') FROM wcs.resource_leases")
			if err != nil {
				cancel()
				continue
			}
			pipe := cache.Pipeline()
			for rows.Next() {
				var key, owner, status, reason string
				if rows.Scan(&key, &owner, &status, &reason) != nil {
					continue
				}
				raw, _ := json.Marshal(map[string]string{"owner_id": owner, "status": status, "reason": reason})
				pipe.Set(readCtx, "wcs:lease:"+key, raw, 5*time.Second)
			}
			rows.Close()
			_, _ = pipe.Exec(readCtx)
			cancel()
		}
	}
}
