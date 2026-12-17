.PHONY: infra-up infra-down sqlc swagger build test migrate run

infra-up:
	docker compose up -d wcs_postgres wcs_redis

infra-down:
	docker compose down

sqlc:
	docker run --rm -v "$(CURDIR):/src" -w /src sqlc/sqlc:1.28.0 generate

swagger:
	go run github.com/swaggo/swag/cmd/swag@v1.16.4 init -g cmd/server/main.go -o docs/swagger --parseInternal

build:
	go build ./...

test:
	go test -v ./...

migrate:
	go run ./cmd/tools/migrate -config configs/local.yaml

run:
	go run ./cmd/server -config configs/local.yaml
