"""Lit un pnpm-lock.yaml sur l’entrée standard, l’écrit en JSON. safe_load ne construit que des données ; une clé répétée est refusée."""
import json
import sys

import yaml


class Strict(yaml.SafeLoader):
    pass


def mapping(loader, node):
    keys = [loader.construct_object(key, deep=True) for key, _ in node.value]
    if len(set(keys)) != len(keys) or not all(isinstance(key, str) for key in keys):
        raise ValueError("clé répétée ou inattendue")
    return loader.construct_mapping(node, deep=True)


Strict.add_constructor("tag:yaml.org,2002:map", mapping)
json.dump(yaml.load(sys.stdin.read(), Loader=Strict), sys.stdout)
