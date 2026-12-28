from __future__ import annotations

from lib.tree import Tree

# null endpoints = phase does not apply (rads has no enclave).
Window = tuple[str | None, str | None]

PHASES: dict[Tree, dict[str, Window]] = {
    Tree.SECURE_RADS: {
        "host_provisioning": ("executor-launched", "executor-ready"),
        "algorithm_retrieval": ("executor-ready", "artifact-retrieved"),
        "enclave_boot": ("artifact-retrieved", "enclave-started"),
        "sce_unit": ("enclave-started", "unit-ready"),
        "attestation": ("unit-ready", "attested"),
        "data_retrieval": ("attested", "records-stored-locally"),
        "algorithm_processing": ("records-stored-locally", "dc-app-completed"),
        "result_delivery": ("dc-app-completed", "result-persisted"),
        "total": ("run-requested", "result-persisted"),
    },
    Tree.RADS: {
        "host_provisioning": ("executor-launched", "executor-ready"),
        "algorithm_retrieval": ("executor-ready", "artifact-retrieved"),
        "enclave_boot": (None, None),
        "sce_unit": (None, None),
        "attestation": (None, None),
        "data_retrieval": ("artifact-retrieved", "records-stored-locally"),
        "algorithm_processing": ("records-stored-locally", "compute-completed"),
        "result_delivery": ("compute-completed", "result-persisted"),
        "total": ("run-requested", "result-persisted"),
    },
}

# Finer windows for the overhead breakdown: the RunInstances call, plus data_retrieval split in three.
SUB_PHASES: dict[Tree, dict[str, Window]] = {
    Tree.SECURE_RADS: {
        "run_launch": ("run-requested", "executor-launched"),
        "data_fetch": ("attested", "records-fetched"),
        "data_decryption": ("records-fetched", "records-decrypted"),
        "local_write": ("records-decrypted", "records-stored-locally"),
    },
    Tree.RADS: {
        "run_launch": ("run-requested", "executor-launched"),
        "data_fetch": ("artifact-retrieved", "records-fetched"),
        "data_decryption": (None, None),
        "local_write": ("records-fetched", "records-stored-locally"),
    },
}
