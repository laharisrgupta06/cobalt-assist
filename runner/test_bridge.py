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
    def setUp(self):
        self.names = ["lo"]
        self.sysfs = ["lo"]
        self.files = {
            "/proc/net/route": "Iface Destination Gateway Flags\n",
            "/proc/net/ipv6_route": "0" * 32 + " 00 " + "0" * 32 + " 00 " +
                                    "0" * 32 + " ffffffff 00000001 00000000 00200200 lo\n",
            "/proc/net/if_inet6": "0" * 31 + "1 01 80 10 80 lo\n",
            "/proc/net/fib_trie": "Main:\n   |-- 127.0.0.1\n      /32 host LOCAL\n",
        }

    def check_network(self, outcomes=None):
        def read(path):
            if str(path) not in self.files:
                raise FileNotFoundError(str(path))
            return self.files[str(path)]

        blocked = OSError(errno.ENETUNREACH, "no route")
        with patch.object(bridge.os, "listdir", return_value=self.sysfs), \
             patch.object(bridge.socket, "if_nameindex", return_value=list(enumerate(self.names, 1))), \
             patch.object(Path, "read_text", read), \
             patch.object(bridge.socket, "socket") as factory:
            connect = factory.return_value.connect
            connect.side_effect = outcomes if outcomes is not None else [blocked, blocked]
            bridge.verify_network()
            self.assertEqual(connect.call_count, 2)

    def add_tunnel(self, name, kind, flags="0x80", state="down"):
        self.names.append(name)
        self.sysfs.append(name)
        root = "/sys/class/net/" + name + "/"
        self.files.update({root + "type": str(kind), root + "flags": flags,
                           root + "operstate": state})

    def test_loopback_only_and_docker_desktop(self):
        self.check_network()
        self.sysfs.append("bonding_masters")
        for name, kind in [("tunl0", 768), ("gre0", 778), ("gretap0", 1),
                           ("erspan0", 1), ("ip_vti0", 768), ("ip6_vti0", 769),
                           ("sit0", 776), ("ip6tnl0", 769), ("ip6gre0", 823)]:
            self.add_tunnel(name, kind, "0x1002" if kind == 1 else "0x80")
        self.check_network()

    def test_missing_or_disagreeing_interfaces(self):
        for self.sysfs, self.names in [(["lo", "gre0"], ["lo"]), (["lo"], ["lo", "gre0"]), ([], [])]:
            with self.subTest(names=self.names), self.assertRaises(ValueError):
                self.check_network()

    def test_unknown_device_even_when_down(self):
        self.add_tunnel("eth0", 1)
        with self.assertRaises(ValueError):
            self.check_network()

    def test_active_wrong_type_or_missing_state(self):
        self.add_tunnel("gre0", 778)
        for field, value in [("flags", "0x81"), ("operstate", "up"), ("type", "1")]:
            with self.subTest(field=field), patch.dict(self.files, {"/sys/class/net/gre0/" + field: value}):
                with self.assertRaises(ValueError):
                    self.check_network()
        del self.files["/sys/class/net/gre0/flags"]
        with self.assertRaises(OSError):
            self.check_network()

    def test_external_routes_and_addresses(self):
        self.add_tunnel("gre0", 778)
        for table, extra in [
            ("route", "gre0 00000000 0100000A 0003\n"),
            ("ipv6_route", self.files["/proc/net/ipv6_route"].replace("lo", "gre0")),
            ("if_inet6", "20010db8000000000000000000000001 02 40 00 80 gre0\n"),
            ("fib_trie", "  |-- 192.0.2.2\n    /32 host LOCAL\n"),
        ]:
            path = "/proc/net/" + table
            with self.subTest(table=table), patch.dict(self.files, {path: self.files[path] + extra}):
                with self.assertRaises(ValueError):
                    self.check_network()

    def test_missing_network_table(self):
        for path in list(self.files):
            with self.subTest(path=path), patch.dict(self.files):
                del self.files[path]
                with self.assertRaises(OSError):
                    self.check_network()

    def test_route_lookup_fails_closed(self):
        blocked = OSError(errno.ENETUNREACH, "no route")
        for results in [[None], [blocked, None]]:
            with self.assertRaisesRegex(ValueError, "external route"):
                self.check_network(results)
        with self.assertRaises(OSError):
            self.check_network([OSError(errno.EIO, "ambiguous")])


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
