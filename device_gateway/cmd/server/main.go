package main

import (
	"context"
	"flag"
	"log"
	"os/signal"
	"syscall"

	"device_gateway/internal/initialize"
)

func main() {
	cfgPath := flag.String("config", "configs/local.yaml", "Gateway configuration file (.yaml or .json)")
	migrateOnly := flag.Bool("migrate-only", false, "apply database migrations and exit")
	seedOnly := flag.Bool("seed-only", false, "import configured device seeds and exit")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	app, done, err := initialize.Build(ctx, initialize.Options{
		ConfigPath:  *cfgPath,
		MigrateOnly: *migrateOnly,
		SeedOnly:    *seedOnly,
	})
	if err != nil {
		log.Fatal(err)
	}
	if done {
		return
	}
	if err := app.Run(ctx); err != nil {
		log.Fatal(err)
	}
}
