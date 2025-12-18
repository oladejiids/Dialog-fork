.PHONY: help run-backend run-frontend run swagger fmt fmt-backend fmt-frontend build-frontend install-frontend local-test deploy

help:
	@echo "Available commands:"
	@echo "  make local-test     - Run local testing environment (Postgres + Air + Vite)"
	@echo "  make run-backend    - Run the backend server"
	@echo "  make run-frontend   - Run the frontend dev server"
	@echo "  make run            - Run both backend and frontend (in parallel)"
	@echo "  make swagger        - Generate/update Swagger documentation"
	@echo "  make fmt            - Format both backend (Go) and frontend (TypeScript)"
	@echo "  make fmt-backend    - Format Go code only"
	@echo "  make fmt-frontend   - Lint frontend code only"
	@echo "  make build-frontend - Build frontend for production"
	@echo "  make install-frontend - Install frontend dependencies"
	@echo "  make deploy         - Deploy to GCP (uses deploy.sh)"

run-backend:
	@cd backend && go run .

run-frontend:
	@cd frontend && npm run dev

run:
	@echo "Note: Run 'make run-backend' and 'make run-frontend' in separate terminals"
	@echo "Or use: make run-backend & make run-frontend"

swagger:
	@cd backend && swag init -g main.go -o docs

fmt: fmt-backend fmt-frontend

fmt-backend:
	@cd backend && go fmt ./...

fmt-frontend:
	@cd frontend && npm run lint

build-frontend:
	@cd frontend && npm run build

install-frontend:
	@cd frontend && npm install

local-test:
	@chmod +x start_local.sh
	@./start_local.sh

deploy:
	@chmod +x deploy.sh
	@./deploy.sh

