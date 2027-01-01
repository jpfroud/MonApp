# ADR-0002 — Rendering and storage of the local board

Decision applied on 2026-11-29 for the first version of Canevif. The work is carried out autonomously, as the user directed.

> **Replaced for storage** by [ADR 0007](0007-postgresql-et-plusieurs-pods.md): Canevif now uses only PostgreSQL. Canvas 2D rendering and WebSocket synchronization remain.

## Choice

Use React, Canvas 2D and WebSocket synchronization ordered by the server, with Node.js 24 and SQLite WAL. Keep the local deployment to a single instance during verification. The first implementation uses an object model that is independent of the graphics engine.

## Trade-offs

Canvas 2D can draw primitives and text with the browser’s runtime. Navigating a dense scene requires levels of detail, culling of what is out of view, and caches. WebGL remains an option for scenarios that go beyond these optimizations. SQLite reduces local configuration and makes it possible to verify persistence and restore. A multi-instance or multi-region application requires a separate decision on sessions and storage.

## Verification

The criteria cover browser rendering, client and server permissions, convergence under load, and recovery of a database. The evidence and the thresholds still open are kept with the result. The tests of the local version guide any later change of engine or storage.

[Architecture](../architecture/overview.md) · [Verification](../interne/journal-des-essais.md)
