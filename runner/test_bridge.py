"""Exercise only the file protocol. No Docker or code execution required."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

BRIDGE = Path(__file__).resolve().with_name("bridge.py")


class BridgeTest(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)

    def transfer(self, mode, payload, ok=True):
        result = subprocess.run(
            [sys.executable, "-I", BRIDGE, mode], cwd=self.root,
            input=json.dumps(payload), text=True, capture_output=True, timeout=5,
        )
        self.assertEqual(result.returncode == 0, ok, result.stderr)
        return result.stdout

    def test_sources(self):
        self.transfer("sources", {"src/TEST.cbl": "       sample\n"})
        self.assertEqual((self.root / "src/TEST.cbl").read_text(), "       sample\n")
        for path in ["../bad", "src/../../bad.cbl", "src/test.sh", "src/TEST.cbl"]:
            self.transfer("sources", {path: ""}, False)

    def test_outputs(self):
        self.transfer("inputs", {"IN": "0001\n"})
        self.assertEqual((self.root / "io/IN.dat").read_text(), "0001\n")
        path = self.root / "io/OUT.dat"
        self.transfer("outputs", ["OUT.dat"], False)
        path.symlink_to("IN.dat")
        self.transfer("outputs", ["OUT.dat"], False)
        path.unlink()
        path.write_bytes(b"x" * ((2 << 20) + 1))
        self.transfer("outputs", ["OUT.dat"], False)
        path.write_text("000123.45\n")
        self.assertEqual(json.loads(self.transfer("outputs", ["OUT.dat"])), {"OUT.dat": "000123.45\n"})


if __name__ == "__main__":
    unittest.main()
