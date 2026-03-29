#!/bin/bash
set -e

echo "==================================="
echo "  FacelessVideo - Docker Launcher"
echo "==================================="
echo ""

# Check Docker is running
if ! docker info >/dev/null 2>&1; then
  echo "ERROR: Docker is not running. Please start Docker Desktop first."
  exit 1
fi

# Load .env if it exists
if [ -f .env ]; then
  export $(grep -v '^#' .env | grep -v '^$' | xargs)
fi

# Also load backend .env for API keys
if [ -f backend/.env ]; then
  export $(grep -v '^#' backend/.env | grep -v '^$' | xargs)
fi

echo "Building and starting containers..."
echo "(First run will download whisper model ~142MB — be patient)"
echo ""

docker compose up --build

echo ""
echo "Stopped."
