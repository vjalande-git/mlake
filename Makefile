.PHONY: test lint install synth deploy clean help

help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) | sort | awk 'BEGIN {FS = ":.*?## "}; {printf "\033[36m%-20s\033[0m %s\n", $$1, $$2}'

install: ## Install all dependencies
	cd infra && npm install
	pip install -r requirements-dev.txt

test: ## Run all tests
	python3 -m pytest tests/ -v --tb=short

test-cov: ## Run tests with coverage report
	python3 -m pytest tests/ -v --tb=short --cov=lambdas --cov-report=term-missing

lint: ## Run linting checks
	python3 -m py_compile lambdas/query_api/app.py
	python3 -m py_compile lambdas/query_api/services/nlq_service.py
	python3 -m py_compile lambdas/query_api/services/schema_service.py
	python3 -m py_compile lambdas/query_api/services/athena_service.py
	python3 -m py_compile lambdas/crawler_trigger/handler.py
	python3 -m py_compile lambdas/stream_processor/handler.py
	python3 -m py_compile lambdas/initial_loader/handler.py
	python3 -m py_compile lambdas/shared/dynamodb_utils.py
	python3 -m py_compile lambdas/shared/retry.py
	python3 -m py_compile lambdas/parquet_converter/handler.py
	python3 -m py_compile lambdas/compaction/handler.py

synth: ## Synthesize CDK stack (no deploy)
	cd infra && npx cdk synth

deploy: ## Deploy CDK stack
	cd infra && npx cdk deploy

diff: ## Show CDK diff
	cd infra && npx cdk diff

clean: ## Clean build artifacts
	rm -rf infra/cdk.out
	find . -type d -name __pycache__ -exec rm -rf {} + 2>/dev/null || true
	find . -name "*.pyc" -delete 2>/dev/null || true
	rm -rf .pytest_cache htmlcov .coverage

validate-config: ## Validate tables.json schema
	python3 -c "import json, sys; data = json.load(open('tables.json')); \
	[assert isinstance(t.get('name'), str) and isinstance(t.get('type'), str) \
	for t in data]; print(f'✓ tables.json valid: {len(data)} sources defined')"
