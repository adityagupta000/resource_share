# Docker Compose Stack

CampusConnect uses one supported Compose file: [`compose.yaml`](../compose.yaml).
The older `docker-compose.yml`, `docker-compose.dev.yml`, and `Dockerfile.dev`
configurations have been retired because they used outdated credentials,
storage, or runtime assumptions.

The Compose file builds the app, cron, and backup services from the named stages
in [`Dockerfile`](../Dockerfile). It also configures PostgreSQL and a local
Mailpit service. See [Docker Guide](DOCKER_GUIDE.md) for startup, secret
configuration, and volume-management instructions.
