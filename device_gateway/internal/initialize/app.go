package initialize

import (
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net"
	"os"
	"time"

	"device_gateway/internal/gateway"
	"device_gateway/internal/infra/config"
	driverfactory "device_gateway/internal/infra/drivers"
	"device_gateway/internal/infra/postgres"
	"device_gateway/internal/infra/telemetry"
	grpcadapter "device_gateway/internal/integration/grpc"
	"device_simulator/virtual"
	"github.com/redis/go-redis/v9"
	"google.golang.org/grpc"
	pb "wcs_contracts/device/v1"
)

type Options struct {
	ConfigPath  string
	MigrateOnly bool
	SeedOnly    bool
}

type App struct {
	Cfg         config.Config
	Store       *postgres.Store
	RedisClient *redis.Client
	Service     *gateway.Server
	Telemetry   *telemetry.Writer
	GRPCServer  *grpc.Server
	DriverCount int
}

// Build wires all Clean Architecture layers of the Device Gateway:
// Config -> PostgreSQL Store -> Hardware Driver Factory -> Gateway Service -> Telemetry/Redis -> gRPC Server.
func Build(ctx context.Context, opts Options) (*App, bool, error) {
	cfg, err := config.Load(opts.ConfigPath)
	if err != nil {
		return nil, false, err
	}
	dsn, err := cfg.DatabaseDSN()
	if err != nil {
		return nil, false, err
	}

	startupCtx, cancel := context.WithTimeout(ctx, 45*time.Second)
	defer cancel()

	store, err := postgres.Open(startupCtx, dsn, cfg.GatewayID, cfg.Mode, cfg.LegacyJournal)
	if err != nil {
		return nil, false, err
	}

	if opts.MigrateOnly {
		if err := store.Migrate(startupCtx); err != nil {
			store.Close()
			return nil, false, err
		}
		store.Close()
		log.Print("Gateway database migrations applied")
		return nil, true, nil
	}

	if err := store.Claim(startupCtx); err != nil {
		store.Close()
		return nil, false, err
	}

	seenSeeds := map[string]bool{}
	for _, entry := range cfg.Devices {
		if seenSeeds[entry.SN] {
			store.Close()
			return nil, false, fmt.Errorf("duplicate seed SN %s", entry.SN)
		}
		seenSeeds[entry.SN] = true
		raw, err := json.Marshal(entry)
		if err != nil {
			store.Close()
			return nil, false, err
		}
		if err := store.Seed(startupCtx, postgres.Device{
			SN:               entry.SN,
			Driver:           entry.Driver,
			Config:           raw,
			PhysicalIdentity: config.PhysicalIdentity(entry),
		}); err != nil {
			store.Close()
			return nil, false, err
		}
	}

	if err := store.ImportLegacy(startupCtx); err != nil {
		store.Close()
		return nil, false, err
	}

	if opts.SeedOnly {
		store.Close()
		log.Print("Gateway registry seed import complete")
		return nil, true, nil
	}

	definitions, err := store.Devices(startupCtx)
	if err != nil {
		store.Close()
		return nil, false, err
	}

	drivers, virtualDefinitions, err := driverfactory.BuildFromRegistry(cfg.Mode, definitions)
	if err != nil {
		store.Close()
		return nil, false, err
	}

	service, err := gateway.NewWithJournal(startupCtx, drivers, store, cfg.Mode)
	if err != nil {
		store.Close()
		return nil, false, err
	}

	if cfg.AllowVirtualDevices {
		if cfg.Mode != "SIM" {
			store.Close()
			return nil, false, fmt.Errorf("virtual devices require SIM gateway")
		}
		service.EnableVirtualDevices(func(sn, profile string, raw []byte) (gateway.Driver, error) {
			snapCtx, snapCancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer snapCancel()
			saved, err := store.LoadSnapshot(snapCtx, sn)
			if err != nil {
				return nil, err
			}
			return virtual.NewWithSnapshot(sn, profile, raw, saved, func(snapshot []byte) error {
				saveCtx, saveCancel := context.WithTimeout(context.Background(), 3*time.Second)
				defer saveCancel()
				return store.SaveSnapshot(saveCtx, sn, snapshot)
			})
		})
		for _, entry := range virtualDefinitions {
			if _, err := service.RegisterSimulation(startupCtx, &pb.SimulationRegistration{
				DeviceSn:   entry.SN,
				Mode:       "SIM",
				Profile:    entry.Driver,
				ConfigJson: entry.Config,
			}); err != nil {
				store.Close()
				return nil, false, err
			}
		}
	} else if len(virtualDefinitions) > 0 {
		store.Close()
		return nil, false, fmt.Errorf("virtual registration is disabled for configured virtual devices")
	}

	var cache *redis.Client
	if cfg.RedisAddress != "" {
		username := os.Getenv("GATEWAY_REDIS_USERNAME")
		if username == "" {
			username = cfg.RedisUsername
		}
		password := os.Getenv(cfg.RedisPasswordEnv)
		cache = redis.NewClient(&redis.Options{
			Addr:              cfg.RedisAddress,
			Username:          username,
			Password:          password,
			AuthEmptyPassword: username != "" && password == "",
			DialTimeout:       time.Second,
			ReadTimeout:       time.Second,
			WriteTimeout:      time.Second,
			MaxRetries:        0,
		})
	}

	writer := telemetry.New(store, cache, cfg.GatewayID, cfg.Mode)
	grpcServer := grpcadapter.NewServer(service)

	return &App{
		Cfg:         cfg,
		Store:       store,
		RedisClient: cache,
		Service:     service,
		Telemetry:   writer,
		GRPCServer:  grpcServer,
		DriverCount: len(drivers),
	}, false, nil
}

// Run starts telemetry workers and serves gRPC until ctx is cancelled.
func (a *App) Run(ctx context.Context) error {
	defer a.Close()

	a.Telemetry.Run(ctx)
	a.Service.RunTelemetry(ctx, time.Duration(a.Cfg.TelemetryIntervalMS)*time.Millisecond, a.Telemetry.Observe)

	listener, err := net.Listen("tcp", a.Cfg.Listen)
	if err != nil {
		return err
	}

	go func() {
		<-ctx.Done()
		a.GRPCServer.Stop()
	}()

	log.Printf("Device Gateway [%s] listening on %s (%d devices)", a.Cfg.GatewayID, a.Cfg.Listen, a.DriverCount)
	return a.GRPCServer.Serve(listener)
}

// Close releases Redis and PostgreSQL resources cleanly.
func (a *App) Close() {
	if a.RedisClient != nil {
		_ = a.RedisClient.Close()
	}
	if a.Store != nil {
		a.Store.Close()
	}
}
