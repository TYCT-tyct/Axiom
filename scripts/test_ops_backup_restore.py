"""The host halves of the backup and the restore (scripts/ops/backup.sh, scripts/ops/restore.sh) against a stub docker:
what they do to the program and to the environment file they install; and the backup job's lock on the call log
(deploy/ops/common.sh). Run with `python3 -m unittest discover -s scripts`."""

import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path

from test_runner_host import BASH

try:
    import fcntl  # flock(2), as the program's spill and the scripts' locks take it; Windows has neither
except ImportError:
    fcntl = None

ROOT = Path(__file__).parents[1]
REAL_DOCKER = shutil.which("docker")
FLOCK = shutil.which("flock")

# Every call is recorded. The restore stops at its second step, the cluster's start, unless POSTGRES_STATUS=0: everything
# the first test looks at is done by then. Step 1's job writes the set's environment file into the directory mounted at /out.
# The configuration resolves the restore job's and the database's images from the environment alone, as Compose's
# interpolation prefers it to the file; an image's content ID is a hash of its reference; and the images the steps that
# run them would use are recorded.
DOCKER = r'''#!/usr/bin/env bash
set -euo pipefail
printf '%s\n' "$*" >> "$CALLS"
case "$*" in
  *" config --images")
    # Compose's order is not stable: reversed once the set's file is in play, whose app image SET_IMAGE may change.
    app="${DEPLOY_IMAGE:-axiom:local}"; ops="${DEPLOY_OPS_IMAGE:-axiom-ops:local}"; pg="${DEPLOY_POSTGRES_IMAGE:-axiom-postgres:local}"
    if [ -e "$CALLS.step1" ]; then printf '%s\n' "$pg" "$ops" "${SET_IMAGE:-$app}"; else printf '%s\n' "$app" "$ops" "$pg"; fi ;;
  "image inspect --format {{.Id}} "*)
    echo "sha256:$(printf %s "${*: -1}" | sha256sum | cut -c1-64)" ;;
  "image inspect "*) ;;
  *" config --format json")
    ops="${DEPLOY_OPS_IMAGE:-axiom-ops:local}"; case "$*" in *override.yaml*) ops=registry.example/ops:mutable ;; esac
    jq -nc --arg ops "$ops" --arg pg "${DEPLOY_POSTGRES_IMAGE:-axiom-postgres:local}" \
      --arg app "${DEPLOY_IMAGE:-axiom:local}" \
      '{services: {restore: {image: $ops}, postgres: {image: $pg}, migrate: {image: $app}}}' ;;
  *" --entrypoint env restore")
    printf '%s\n' AXIOM_BACKUP_BUCKET=sets AXIOM_BACKUP_PREFIX=axiom AXIOM_OBJECTSTORE_ENDPOINT=https://s3.example.com \
      AXIOM_OBJECTSTORE_ACCESS_KEY_ID=a AXIOM_OBJECTSTORE_SECRET_ACCESS_KEY=s AXIOM_OBJECTSTORE_REGION=us-east-1 \
      AXIOM_OBJECTSTORE_PATH_STYLE=true ;;
  *" --env AXIOM_RESTORE_STEP=config "*)
    printf 'restore runs %s\n' "${DEPLOY_OPS_IMAGE-}" >> "$CALLS"; : > "$CALLS.step1"
    for arg in "$@"; do case $arg in *:/out) cp "$SET_ENV" "${arg%:/out}/deploy.env" ;; esac; done ;;
  *" --env AXIOM_RESTORE_STEP=data "*) printf 'restore runs %s\n' "${DEPLOY_OPS_IMAGE-}" >> "$CALLS" ;;
  *" up --detach --wait --wait-timeout 120 postgres")
    printf 'postgres runs %s\n' "${DEPLOY_POSTGRES_IMAGE-}" >> "$CALLS"; exit "${POSTGRES_STATUS:-1}" ;;
  *" ps --status running --quiet axiom") echo "${NODE-}" ;;
  *" run --rm migrate") printf 'migrate runs %s\n' "${DEPLOY_IMAGE-}" >> "$CALLS" ;;
  *" run --rm -T backup") printf 'archives %s\n' "${AXIOM_BACKUP_ENV_FILE-}" >> "$CALLS"; echo "backup: dumped the database; the program may start"; exit "${JOB_STATUS:-0}" ;;
esac
'''

# A set's file as a deployment may write it: every assignment form Compose reads (scripts/ops/env-file.sh).
SET_ENV = "\n".join([
    "AXIOM_POSTGRES_PASSWORD=fixture",
    "AXIOM_APP_PASSWORD=fixture",
    "AXIOM_MIGRATOR_PASSWORD=fixture",
    "AXIOM_AUDIT_REPLICA_ENDPOINT=https://s3.example.com",
    "export AXIOM_AUDIT_REPLICA_BUCKET=audit",
    "  AXIOM_AUDIT_REPLICA_REGION = us-east-1",
    'export   AXIOM_AUDIT_REPLICA_ACCESS_KEY_ID="A"',
    "AXIOM_AUDIT_REPLICA_SECRET_ACCESS_KEY='S'   # the replica's key",
    "AXIOM_AUDIT_REPLICA_PATH_STYLE=true\r",
    "export AXIOM_BACKUP_WAL_BUCKET=wal",
]) + "\n"
CLEARED = ["AXIOM_AUDIT_REPLICA_" + n for n in
           ("ENDPOINT", "BUCKET", "REGION", "ACCESS_KEY_ID", "SECRET_ACCESS_KEY", "PATH_STYLE")] + ["AXIOM_BACKUP_WAL_BUCKET"]


def clean_environment(root: Path, **extra: str) -> dict:
    environment = {k: v for k, v in os.environ.items() if not k.startswith(("AXIOM_", "COMPOSE_", "DEPLOY_"))}
    environment.update({"PATH": f"{root}:{os.environ['PATH']}", "CALLS": str(root / "calls"), **extra})
    return environment


def stub(root: Path) -> None:
    docker = root / "docker"
    docker.write_text(DOCKER)
    docker.chmod(0o755)


def values(env_file: Path) -> dict:
    """The file's AXIOM_* settings as the scripts read them: the last assignment of each name."""
    out = subprocess.run([BASH, "-c", '. scripts/ops/env-file.sh; env_assignments "$1"', "_", str(env_file)],
                         cwd=ROOT, text=True, capture_output=True, check=True).stdout
    return dict(line.split("\t", 1) for line in out.splitlines())


@unittest.skipUnless(BASH, "Bash is unavailable")
class Restore(unittest.TestCase):
    def test_the_installed_file_names_no_replica_and_no_wal_bucket_however_the_set_spelled_them(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stub(root)
            (root / "set.env").write_text(SET_ENV)
            env_file = root / "deployment.env"
            env_file.write_text("AXIOM_BACKUP_BUCKET=sets\n")
            for name in ("db.key", "keys.key"):
                (root / name).write_text("identity\n")
            result = subprocess.run(
                [BASH, "scripts/ops/restore.sh", "--env-file", str(env_file), "20261109000000-abcdef"], cwd=ROOT,
                env=clean_environment(root, SET_ENV=str(root / "set.env"), AXIOM_RESTORE_DB_IDENTITY=str(root / "db.key"),
                                      AXIOM_RESTORE_SECRETS_IDENTITY=str(root / "keys.key")),
                text=True, capture_output=True)
            self.assertIn("up --detach --wait --wait-timeout 120 postgres", (root / "calls").read_text(), result.stderr)
            installed = values(env_file)
            self.assertEqual({n: installed.get(n) for n in CLEARED}, {n: "" for n in CLEARED})
            self.assertEqual(installed["AXIOM_POSTGRES_PASSWORD"], "fixture")
            self.assertIn("the audit replica https://s3.example.com/audit holds the history", env_file.read_text())
            if REAL_DOCKER:
                # The next start reads the file through Compose: the set armed a whole replica, the installed file none.
                for path, want in ((root / "set.env", "audit"), (env_file, "")):
                    self.assertEqual(self.replica_bucket(path), want, path.name)

    def test_a_set_that_names_another_image_stops_before_the_cluster_is_created(self):
        for set_image, stops in (("axiom:local", False), ("registry.example/axiom@sha256:" + "c" * 64, True)):
            with self.subTest(set_image=set_image), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                stub(root)
                (root / "set.env").write_text(SET_ENV)
                env_file = root / "deployment.env"
                env_file.write_text("AXIOM_BACKUP_BUCKET=sets\n")
                for name in ("db.key", "keys.key"):
                    (root / name).write_text("identity\n")
                result = subprocess.run(
                    [BASH, "scripts/ops/restore.sh", "--env-file", str(env_file), "20261109000000-abcdef"], cwd=ROOT,
                    env=clean_environment(root, SET_ENV=str(root / "set.env"), SET_IMAGE=set_image,
                                          AXIOM_RESTORE_DB_IDENTITY=str(root / "db.key"),
                                          AXIOM_RESTORE_SECRETS_IDENTITY=str(root / "keys.key")),
                    text=True, capture_output=True)
                calls = (root / "calls").read_text()
                self.assertEqual("up --detach --wait --wait-timeout 120 postgres" not in calls, stops, result.stderr)
                if stops:
                    self.assertIn("names other images", result.stderr)
                    self.assertEqual(env_file.read_text(), "AXIOM_BACKUP_BUCKET=sets\nAXIOM_POSTGRES_PASSWORD=unset-before-the-restore\nAXIOM_APP_PASSWORD=unset-before-the-restore\nAXIOM_MIGRATOR_PASSWORD=unset-before-the-restore\n")

    def time_migrations(self, record_digest: str, record_arg=None, files=(), **extra: str) -> tuple[subprocess.CompletedProcess, list, Path]:
        image = "registry.example/axiom@sha256:" + "a" * 64
        root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, root)
        stub(root)
        # cosign as verify-release.sh asks it: a signature, and an SPDX attestation whose predicate is the SBOM beside the
        # record; every call is recorded with the docker calls, so their order shows.
        cosign = root / "cosign"
        cosign.write_text(r'''#!/usr/bin/env bash
printf 'cosign %s\n' "$1" >> "$CALLS"
[ "$1" != verify-attestation ] && exit 0
d="${!#}"; d="${d##*@sha256:}"
jq -nc --arg d "$d" --slurpfile p "$SBOM" '{payload: ({subject: [{digest: {sha256: $d}}], predicateType: "https://spdx.dev/Document", predicate: $p[0]} | tojson | @base64)}'
''')
        cosign.chmod(0o755)
        sbom = root / "sbom.spdx.json"
        sbom.write_text('{"spdxVersion": "SPDX-2.3"}\n')
        record = root / "release.json"
        record.write_text(json.dumps({"image_digest": record_digest,
                                      "sbom_sha256": subprocess.run(["sha256sum", sbom], capture_output=True, text=True,
                                                                    check=True).stdout.split()[0]}))
        (root / "set.env").write_text(SET_ENV + "DEPLOY_IMAGE=registry.example/axiom:old-tag\n"
                                      "DEPLOY_OPS_IMAGE=registry.example/ops:other\n"
                                      "DEPLOY_POSTGRES_IMAGE=registry.example/postgres:other\n")
        env_file = root / "copy.env"
        env_file.write_text("AXIOM_BACKUP_BUCKET=sets\n")
        for name in ("db.key", "keys.key"):
            (root / name).write_text("identity\n")
        result = subprocess.run(
            [BASH, "scripts/ops/restore.sh", *[arg for f in files for arg in ("-f", str(f))],
             "--time-migrations", str(record) if record_arg is None else record_arg,
             "--env-file", str(env_file),
             "20261109000000-abcdef"], cwd=ROOT,
            env=clean_environment(root, SET_ENV=str(root / "set.env"), AXIOM_RESTORE_DB_IDENTITY=str(root / "db.key"),
                                  AXIOM_RESTORE_SECRETS_IDENTITY=str(root / "keys.key"), POSTGRES_STATUS="0",
                                  DEPLOY_IMAGE=image, SBOM=str(sbom), **extra),
            text=True, capture_output=True)
        calls = (root / "calls").read_text().splitlines() if (root / "calls").exists() else []
        return result, calls, env_file

    def test_timing_verifies_the_release_first_and_never_starts_the_program_on_the_copy(self):
        result, calls, env_file = self.time_migrations("sha256:" + "a" * 64)
        self.assertEqual(result.returncode, 0, result.stderr)
        migrations = [i for i, call in enumerate(calls) if call.endswith(" run --rm migrate")]
        self.assertEqual(len(migrations), 2, calls)
        # Interpolation prefers the environment to the installed file, whose DEPLOY_IMAGE is the set's unverified tag.
        self.assertEqual([calls[i + 1] for i in migrations], ["migrate runs registry.example/axiom@sha256:" + "a" * 64] * 2)
        self.assertLess(calls.index("cosign verify"), calls.index("cosign verify-attestation"))
        self.assertTrue(all(" run --rm --no-deps " in call for call in calls if "AXIOM_RESTORE_STEP=config" in call), calls)
        self.assertLess(calls.index("cosign verify-attestation"), migrations[0])
        self.assertFalse([call for call in calls if " up --detach --wait --wait-timeout 180" in call], calls)
        self.assertFalse(env_file.exists(), "the copy keeps production's credentials in its env file")
        self.assertIn("seconds on set 20261109000000-abcdef", result.stdout)
        # The set's file names other images for the restore job and the database; the ones that ran are the content
        # IDs of those this run started with, exported over the file, so no tag is resolved later.
        content_id = lambda ref: "sha256:" + hashlib.sha256(ref.encode()).hexdigest()
        ran = sorted({call for call in calls if call.startswith(("restore runs", "postgres runs"))})
        self.assertEqual(ran, ["postgres runs " + content_id("axiom-postgres:local"),
                               "restore runs " + content_id("axiom-ops:local")])

    def test_timing_refuses_a_compose_file_that_names_an_image_by_tag_before_any_container_starts(self):
        with tempfile.TemporaryDirectory() as tmp:
            override = Path(tmp) / "override.yaml"
            override.write_text("services:\n  restore:\n    image: registry.example/ops:mutable\n")
            result, calls, env_file = self.time_migrations("sha256:" + "a" * 64,
                                                           files=(ROOT / "deploy" / "compose.yaml", override))
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("would run registry.example/ops:mutable", result.stderr)
        self.assertFalse([call for call in calls if " run " in f" {call} " or " up " in f" {call} "], calls)

    def test_timing_without_a_record_runs_nothing(self):
        for record in ("", "/nonexistent/release.json"):
            with self.subTest(record=record):
                result, calls, env_file = self.time_migrations("sha256:" + "a" * 64, record_arg=record)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn("needs the release record", result.stderr)
                self.assertEqual(calls, [])

    def test_timing_an_unverified_release_runs_nothing(self):
        result, calls, env_file = self.time_migrations("sha256:" + "b" * 64)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn("not verified; nothing ran", result.stderr)
        self.assertEqual(calls, [])
        self.assertEqual(env_file.read_text(), "AXIOM_BACKUP_BUCKET=sets\n")

    @staticmethod
    def replica_bucket(env_file: Path) -> str:
        config = subprocess.run([REAL_DOCKER, "compose", "-f", "deploy/compose.yaml", "--env-file", str(env_file),
                                 "config", "--format", "json"], cwd=ROOT, env=clean_environment(Path("/nonexistent")),
                                text=True, capture_output=True, check=True).stdout
        return json.loads(config)["services"]["axiom"]["environment"]["AXIOM_AUDIT_REPLICA_BUCKET"]


@unittest.skipUnless(BASH and FLOCK and fcntl, "Bash, flock(1) or flock(2) is unavailable")
class Backup(unittest.TestCase):
    def run_backup(self, root: Path, env_file: Path, **state: str) -> tuple[subprocess.CompletedProcess, list]:
        result = subprocess.run([BASH, "scripts/ops/backup.sh", "--env-file", str(env_file)], cwd=ROOT,
                                env=clean_environment(root, **state), text=True, capture_output=True)
        calls = (root / "calls").read_text().splitlines() if (root / "calls").exists() else []
        return result, [c.split(str(env_file) + " ", 1)[-1] for c in calls]

    def test_a_running_program_is_stopped_for_the_dump_and_started_again(self):
        for name, status in (("success", "0"), ("refusal", "1")):
            with self.subTest(name), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                stub(root)
                env_file = root / "deployment.env"
                env_file.write_text("")
                result, calls = self.run_backup(root, env_file, NODE="n1", JOB_STATUS=status)
                self.assertEqual(result.returncode, int(status), result.stderr)
                self.assertEqual([c for c in calls if c.split()[0] in ("stop", "run", "start")],
                                 ["stop axiom", "run --rm -T backup", "start axiom", "start axiom"])
                # The set archives the file this run was given, though nothing set AXIOM_BACKUP_ENV_FILE.
                self.assertIn(f"archives {env_file.resolve()}", calls)

    def test_an_unreadable_environment_file_stops_nothing(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stub(root)
            result, calls = self.run_backup(root, root / "missing.env", NODE="n1")
            self.assertEqual(result.returncode, 1)
            self.assertIn("cannot read", result.stderr)
            self.assertEqual(calls, [])

    def test_a_second_run_leaves_the_program_alone(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            stub(root)
            env_file = root / "deployment.env"
            env_file.write_text("")
            with open(f"{env_file}.backup-lock", "a") as held:
                fcntl.flock(held, fcntl.LOCK_EX | fcntl.LOCK_NB)
                result, calls = self.run_backup(root, env_file, NODE="n1")
            self.assertEqual(result.returncode, 75, result.stderr)
            self.assertEqual(calls, [])



@unittest.skipUnless(BASH and FLOCK and fcntl, "Bash, flock(1) or flock(2) is unavailable")
class CallLogLock(unittest.TestCase):
    """hold_call_log against the node's own lock: an exclusive non-blocking flock(2) on call-log.lock, as lockDir takes."""

    def hold(self, spill: Path) -> subprocess.Popen:
        held = subprocess.Popen([BASH, "-c", '. deploy/ops/common.sh; hold_call_log "$1"; echo held; read -r _ || true', "_",
                                 str(spill)], cwd=ROOT, env={**os.environ, "PROGRAM": "backup"}, text=True,
                                stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        # A failed assertion must not leave the child waiting on its stdin: closing it ends the run.
        self.addCleanup(held.wait)
        self.addCleanup(lambda: held.stdin.closed or held.stdin.close())
        return held

    @staticmethod
    def node_starts(spill: Path) -> bool:
        with open(spill / "call-log.lock", "a") as lock:
            try:
                fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                return False
            fcntl.flock(lock, fcntl.LOCK_UN)
            return True

    def test_a_first_start_cannot_slip_in_after_the_check_of_an_empty_spill(self):
        with tempfile.TemporaryDirectory() as tmp:
            spill = Path(tmp)
            held = self.hold(spill)
            if held.stdout.readline() != "held\n":
                held.stdin.close()
                self.fail(held.stderr.read())
            lock = (spill / "call-log.lock").stat()
            self.assertEqual((lock.st_uid, lock.st_mode & 0o777), (spill.stat().st_uid, 0o600))
            self.assertEqual(sorted(p.name for p in spill.iterdir()), ["call-log.lock"])
            self.assertFalse(self.node_starts(spill), "a node started while the backup held the call log")
            held.stdin.close()
            self.assertEqual(held.wait(), 0)
            self.assertTrue(self.node_starts(spill), "the lock outlived the backup")

    def test_a_running_node_refuses_the_backup(self):
        with tempfile.TemporaryDirectory() as tmp:
            spill = Path(tmp)
            with open(spill / "call-log.lock", "a") as node:
                fcntl.flock(node, fcntl.LOCK_EX | fcntl.LOCK_NB)
                held = self.hold(spill)
                held.stdin.close()
                self.assertEqual(held.wait(), 1)
                self.assertIn("the program holds the call log", held.stderr.read())
            for stream in (held.stdout, held.stderr):
                stream.close()


if __name__ == "__main__":
    unittest.main()
