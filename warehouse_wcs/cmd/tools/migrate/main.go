package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"

	"warehouse_wcs/internal/infra/config"
)

func main() {
	cfgPath := flag.String("config", "configs/local.yaml", "path to config yaml")
	migDir := flag.String("dir", "db/migrations", "path to migrations directory")
	enableTimescale := flag.Bool("timescale", true, "attempt to enable TimescaleDB hypertable on wcs.device_events")
	flag.Parse()

	cfg, err := config.Load(*cfgPath)
	if err != nil {
		log.Fatalf("load config: %v", err)
	}

	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()

	conn, err := pgx.Connect(ctx, cfg.Database.DSN)
	if err != nil {
		log.Fatalf("connect db: %v", err)
	}
	defer conn.Close(ctx)

	_, err = conn.Exec(ctx, `
		CREATE TABLE IF NOT EXISTS public.wcs_schema_migrations (
			filename TEXT PRIMARY KEY,
			applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
		);
	`)
	if err != nil {
		log.Fatalf("ensure migrations table: %v", err)
	}

	entries, err := os.ReadDir(*migDir)
	if err != nil {
		log.Fatalf("read migrations dir: %v", err)
	}

	var files []string
	for _, e := range entries {
		if !e.IsDir() && strings.HasSuffix(e.Name(), ".up.sql") {
			files = append(files, e.Name())
		}
	}
	sort.Strings(files)

	for _, name := range files {
		var exists bool
		err := conn.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM public.wcs_schema_migrations WHERE filename = $1)`, name).Scan(&exists)
		if err != nil {
			log.Fatalf("check migration %s: %v", name, err)
		}
		if exists {
			fmt.Printf("skip  %s (already applied)\n", name)
			continue
		}

		sqlBytes, err := os.ReadFile(filepath.Join(*migDir, name))
		if err != nil {
			log.Fatalf("read %s: %v", name, err)
		}

		tx, err := conn.Begin(ctx)
		if err != nil {
			log.Fatalf("begin tx for %s: %v", name, err)
		}
		if _, err := tx.Exec(ctx, string(sqlBytes)); err != nil {
			_ = tx.Rollback(ctx)
			log.Fatalf("apply %s: %v", name, err)
		}
		if _, err := tx.Exec(ctx, `INSERT INTO public.wcs_schema_migrations (filename) VALUES ($1)`, name); err != nil {
			_ = tx.Rollback(ctx)
			log.Fatalf("record %s: %v", name, err)
		}
		if err := tx.Commit(ctx); err != nil {
			log.Fatalf("commit %s: %v", name, err)
		}
		fmt.Printf("apply %s OK\n", name)
	}

	if *enableTimescale {
		var hasDeviceEvents bool
		if err := conn.QueryRow(ctx, `SELECT to_regclass('wcs.device_events') IS NOT NULL`).Scan(&hasDeviceEvents); err != nil {
			fmt.Printf("warn  check wcs.device_events failed: %v\n", err)
		} else if !hasDeviceEvents {
			fmt.Println("skip  TimescaleDB hypertable (wcs.device_events not created yet)")
		} else if _, err := conn.Exec(ctx, `CREATE EXTENSION IF NOT EXISTS timescaledb CASCADE;`); err != nil {
			fmt.Printf("warn  timescaledb extension unavailable (skipping hypertable): %v\n", err)
		} else {
			_, err := conn.Exec(ctx, `SELECT create_hypertable('wcs.device_events', 'occurred_at', if_not_exists => TRUE);`)
			if err != nil {
				fmt.Printf("warn  create_hypertable failed: %v\n", err)
			} else {
				fmt.Println("apply TimescaleDB hypertable wcs.device_events OK")
			}
		}
	}
}
