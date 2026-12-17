# Local Prototype Infrastructure

These definitions package the read-only `learning-timeline/1` server adapter (`apps/server`) and browser UI (`apps/web`) on Node 24.12+ using a disposable synthetic SQLite database inside `/tmp`.

## Run directly with Node 24.12+

```sh
node apps/server/src/main.ts
```

To watch a host-generated delayed verdict arrive on a finished run without changing the run revision:

```sh
node apps/server/src/main.ts --demo-loop
```

## Run in a local container

```sh
docker compose -f infra/compose.yaml up --build
```

The container binds strictly to `127.0.0.1:4173`, runs as non-root `node` with a read-only root filesystem, drops all Linux capabilities, and mounts only an ephemeral `/tmp` tmpfs for the disposable synthetic database.

Production identity, TLS termination, and storage backend migration remain separate decisions. Do not attach live data to this prototype.
