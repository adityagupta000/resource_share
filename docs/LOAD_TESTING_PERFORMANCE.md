# Load Testing and Performance

The targets below are goals, not verified measurements for the current
checkout. Benchmark the deployment environment before using them for capacity
planning.

## Targets

| Metric | Target |
| --- | --- |
| Time to Interactive | <3s |
| First Contentful Paint | <1.5s |
| Largest Contentful Paint | <2.5s |
| Cumulative Layout Shift | <0.1 |
| Interaction to Next Paint | <200ms |
| API response time (P95) | <200ms |
| Database query time | <50ms |

## Run existing performance checks

```bash
npm test -- tests/performance/
docker compose -f compose.yaml exec -T db psql -U campusconnect -d campusconnect_demo < scripts/benchmark-search.sql
```

For reproducible database results, record the dataset size, PostgreSQL version,
hardware, query plan, and test date. No measured benchmark report is maintained
in this repository.

## Related documentation

- [Testing](TESTING_FRAMEWORK.md)
- [Architecture](ARCHITECTURE.md)
