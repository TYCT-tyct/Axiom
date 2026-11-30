import re
import subprocess
import tempfile
import unittest
from pathlib import Path

from test_runner_host import BASH

ROOT = Path(__file__).parents[1]


@unittest.skipUnless(BASH, "Bash is unavailable")
class InitEnv(unittest.TestCase):
    def run_init(self, file: Path) -> subprocess.CompletedProcess:
        # umask 0 stands for a directory whose default ACL would widen what a umask narrows.
        return subprocess.run([BASH, "-c", 'umask 0; exec bash scripts/ops/init-env.sh "$1"', "_", str(file)], cwd=ROOT,
                              text=True, capture_output=True)

    def test_writes_every_password_compose_requires_once_and_never_overwrites(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / ".env"
            self.assertEqual(self.run_init(file).returncode, 0)
            values = dict(line.split("=", 1) for line in file.read_text().splitlines())
            names = ("AXIOM_POSTGRES_PASSWORD", "AXIOM_APP_PASSWORD", "AXIOM_MIGRATOR_PASSWORD", "AXIOM_RETENTION_PASSWORD")
            for name in names:  # the charset .env.example allows: they go into URLs unencoded
                self.assertRegex(values[name], r"^[0-9a-f]{48}$", name)
            self.assertEqual(len({values[n] for n in names}), 4)
            self.assertEqual(values["AXIOM_RETENTION_DATABASE_URL"],
                             f"postgres://axiom_retention:{values['AXIOM_RETENTION_PASSWORD']}@postgres/axiom?sslmode=disable&pool_max_conns=2")
            self.assertEqual(file.stat().st_mode & 0o777, 0o600)
            before = file.read_text()
            again = self.run_init(file)
            self.assertNotEqual(again.returncode, 0)
            self.assertEqual(file.read_text(), before)
            self.assertEqual([p.name for p in file.parent.iterdir()], [".env"], "a temporary file was left")
            self.assertFalse(re.search(r"[0-9a-f]{48}", again.stdout + again.stderr))


if __name__ == "__main__":
    unittest.main()
