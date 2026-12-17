package main

import (
	"context"
	"flag"
	"log"
	"os/signal"
	"syscall"

	"warehouse_wcs/internal/initialize"
)

// @title           Warehouse WCS API
// @version         1.0
// @description     Standalone Agnostic WCS / RCS REST API (Map, Binding, Devices & Execution)
// @BasePath        /api/v1/wcs
// @securityDefinitions.apikey BearerAuth
// @in              header
// @name            Authorization
func main() {
	cfgPath := flag.String("config", "configs/local.yaml", "path to config yaml")
	flag.Parse()

	ctx, stop := signal.NotifyContext(context.Background(), syscall.SIGINT, syscall.SIGTERM)
	defer stop()

	app, err := initialize.Build(ctx, *cfgPath)
	if err != nil {
		log.Fatalf("init warehouse_wcs: %v", err)
	}

	if err := app.Run(ctx); err != nil {
		log.Fatalf("run warehouse_wcs: %v", err)
	}
}
