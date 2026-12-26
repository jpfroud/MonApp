#!/usr/bin/env bash
# Suite produit complète sur un PostgreSQL jetable, puis le total et les échecs ; avec des noms de fichiers, eux seuls.
exec "$(dirname "$0")/../../tests/postgres/run.sh" "$@"
