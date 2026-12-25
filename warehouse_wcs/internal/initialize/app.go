package initialize

import (
	"context"
	"fmt"
	"github.com/redis/go-redis/v9"
	"net/http"
	"os"
	"time"
	"warehouse_wcs/internal/infra/redisstate"

	"github.com/jackc/pgx/v5/pgxpool"
	"go.uber.org/zap"

	"warehouse_wcs/internal/device"
	"warehouse_wcs/internal/engine"
	"warehouse_wcs/internal/execution"
	"warehouse_wcs/internal/gateway"
	"warehouse_wcs/internal/infra/config"
	"warehouse_wcs/internal/infra/logger"
	"warehouse_wcs/internal/infra/postgres"
	httpadapter "warehouse_wcs/internal/integration/http"
	"warehouse_wcs/internal/mapspace"
)

type App struct {
	Cfg           *config.Config
	Log           *zap.Logger
	Pool          *pgxpool.Pool
	MapService    *mapspace.Service
	ExecService   *execution.Service
	DeviceService *device.Service
	StateCache    *redis.Client
	LeaseManager  *postgres.LeaseManager
	HTTPServer    *http.Server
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

	// Clean Architecture DI wiring (Map + Engine + Gateway + Execution domains)
	txMgr := postgres.NewTxManager(pool)
	mapRepo := postgres.NewMapRepository(pool)
	execRepo := postgres.NewExecutionRepository(pool)
	wfRepo := postgres.NewWorkflowRepository(pool)
	mapSvc := mapspace.NewService(mapRepo, txMgr)

	mapCache := engine.NewMapCache(mapSvc)
	worldState := postgres.NewLeaseManager(pool)

	adapterReg := gateway.NewRegistry()
	adapterReg.Register(gateway.NewGRPCAdapter("REAL", ""))
	adapterReg.Register(gateway.NewGRPCAdapter("SIM", cfg.Gateway.SimulationEndpoint))

	var stateCache *redis.Client
	var stateReader *redisstate.Reader
	if cfg.Redis.Addr != "" {
		username := os.Getenv("WCS_REDIS_USERNAME")
		if username == "" {
			username = cfg.Redis.Username
		}
		password := os.Getenv("WCS_REDIS_PASSWORD")
		if password == "" {
			password = cfg.Redis.Password
		}
		stateCache = redis.NewClient(&redis.Options{Addr: cfg.Redis.Addr, Username: username, Password: password, AuthEmptyPassword: username != "" && password == "", DB: cfg.Redis.DB, DialTimeout: 500 * time.Millisecond, ReadTimeout: 500 * time.Millisecond, WriteTimeout: 500 * time.Millisecond, MaxRetries: 0})
		stateReader = redisstate.New(stateCache)
	}
	var deviceSvc *device.Service
	if stateReader == nil {
		deviceSvc = device.NewService(execRepo, mapRepo, txMgr, adapterReg, nil)
	} else {
		deviceSvc = device.NewService(execRepo, mapRepo, txMgr, adapterReg, stateReader)
	}

	execSvc := execution.NewService(execRepo, wfRepo, mapRepo, txMgr, adapterReg, deviceSvc, mapCache, worldState, log)

	wmsWebhookSecret := os.Getenv("WCS_WMS_WEBHOOK_SECRET")
	if wmsWebhookSecret == "" {
		wmsWebhookSecret = cfg.WMS.WebhookSecret
	}
	api := httpadapter.NewServer(mapSvc, execSvc, deviceSvc, log, httpadapter.Options{
		Mode:             cfg.Server.Mode,
		EnableSwagger:    cfg.Server.EnableSwagger,
		WMSWebhookURL:    cfg.WMS.WebhookURL,
		WMSWebhookSecret: wmsWebhookSecret,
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
		Cfg:           cfg,
		Log:           log,
		Pool:          pool,
		MapService:    mapSvc,
		ExecService:   execSvc,
		DeviceService: deviceSvc,
		StateCache:    stateCache,
		LeaseManager:  worldState,
		HTTPServer:    httpSrv,
	}, nil
}

func (a *App) Run(ctx context.Context) error {
	if a.StateCache != nil {
		go a.LeaseManager.Mirror(ctx, a.StateCache)
		defer a.StateCache.Close()
	}
	if a.ExecService != nil {
		if recovered, err := a.ExecService.RecoverInterruptedExecutions(ctx); err != nil {
			a.Log.Warn("startup execution recovery failed", zap.Error(err))
		} else if recovered > 0 {
			a.Log.Info("recovered interrupted executions on startup", zap.Int("count", recovered))
		}
		go a.ExecService.StartRecoveryWorker(ctx, 2*time.Second)
	}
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
