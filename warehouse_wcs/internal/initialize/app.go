package initialize

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"

	"warehouse_wcs/internal/infra/config"
	"warehouse_wcs/internal/infra/logger"
	"warehouse_wcs/internal/infra/postgres"
	httpadapter "warehouse_wcs/internal/integration/http"
	"warehouse_wcs/internal/mapspace"
)

type App struct {
	Cfg        *config.Config
	Log        *zap.Logger
	Pool       *pgxpool.Pool
	MapService *mapspace.Service
	HTTPServer *http.Server
}

func Build(ctx context.Context, cfgPath string) (*App, error) {
	cfg, err := config.Load(cfgPath)
	if err != nil {
		return nil, err
	}

	log := logger.New(cfg.Logger)

	poolCfg, err := pgxpool.ParseConfig(cfg.Database.DSN)
	if err != nil {
		_ = log.Sync()
		return nil, fmt.Errorf("parse db dsn: %w", err)
	}
	poolCfg.MaxConns = cfg.Database.MaxConns
	poolCfg.MinConns = cfg.Database.MinConns

	pool, err := pgxpool.NewWithConfig(ctx, poolCfg)
	if err != nil {
		_ = log.Sync()
		return nil, fmt.Errorf("connect postgres: %w", err)
	}
	if err := pool.Ping(ctx); err != nil {
		pool.Close()
		_ = log.Sync()
		return nil, fmt.Errorf("ping postgres: %w", err)
	}
	log.Info("PostgreSQL connected")

	// Clean Architecture DI wiring (Map domain)
	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)

	api := httpadapter.NewServer(mapSvc, log, httpadapter.Options{
		Mode:          cfg.Server.Mode,
		EnableSwagger: cfg.Server.EnableSwagger,
	})
	httpSrv := &http.Server{
		Addr:              fmt.Sprintf("%s:%d", cfg.Server.Host, cfg.Server.Port),
		Handler:           api.Routes(),
		ReadHeaderTimeout: 5 * time.Second,
		ReadTimeout:       15 * time.Second,
		WriteTimeout:      30 * time.Second,
		IdleTimeout:       60 * time.Second,
	}

	return &App{
		Cfg:        cfg,
		Log:        log,
		Pool:       pool,
		MapService: mapSvc,
		HTTPServer: httpSrv,
	}, nil
}

func (a *App) Run(ctx context.Context) error {
	errCh := make(chan error, 1)
	go func() {
		a.Log.Info("HTTP API listening",
			zap.String("addr", a.HTTPServer.Addr),
			zap.Bool("swagger", a.Cfg.Server.EnableSwagger),
		)
		if err := a.HTTPServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			errCh <- err
		}
	}()

	select {
	case <-ctx.Done():
		a.Log.Info("shutting down warehouse_wcs")
		shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_ = a.HTTPServer.Shutdown(shutdownCtx)
		a.Pool.Close()
		_ = a.Log.Sync()
		return nil
	case err := <-errCh:
		a.Pool.Close()
		_ = a.Log.Sync()
		return err
	}
}
