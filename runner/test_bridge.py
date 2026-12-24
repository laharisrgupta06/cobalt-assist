"""File protocol and simulated network probe checks. No Docker required."""
import errno
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import bridge

BRIDGE = Path(__file__).resolve().with_name("bridge.py")


class NetworkTest(unittest.TestCase):
    def test_unknown_interfaces_block_before_compilation(self):
        for sysfs, namespace in [(["lo", "extra"], ["lo"]), (["lo"], ["lo", "extra"]), ([], [])]:
            with patch.object(bridge.os, "listdir", return_value=sysfs), \
                 patch.object(bridge.socket, "if_nameindex", return_value=list(enumerate(namespace))):
                with self.assertRaisesRegex(ValueError, "sysfs=.*namespace="):
                    bridge.verify_network()

    @patch.object(bridge.os, "listdir", return_value=["lo"])
    @patch.object(bridge.socket, "if_nameindex", return_value=[(1, "lo")])
    @patch.object(bridge.socket, "socket")
    def test_route_lookup_fails_closed(self, factory, _names, _sysfs):
        connect = factory.return_value.connect
        blocked = OSError(errno.ENETUNREACH, "no route")
        connect.side_effect = [blocked, blocked]
        bridge.verify_network()
        for results in [[None], [blocked, None]]:
            connect.side_effect = results
            with self.assertRaisesRegex(ValueError, "external route"):
                bridge.verify_network()
        connect.side_effect = OSError(errno.EIO, "ambiguous")
        with self.assertRaises(OSError):
            bridge.verify_network()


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
