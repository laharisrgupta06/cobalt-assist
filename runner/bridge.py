"""Fixed operations for a single disposable container. No command interpreter."""
import errno
import json
import os
from pathlib import Path
import re
import socket
import stat
import subprocess
import sys


def require(condition):
    if not condition:
        raise ValueError("runner invariant failed")


def verify_network():
    allowed = {
        "tunl0": 768, "gre0": 778, "gretap0": 1, "erspan0": 1,
        "ip_vti0": 768, "ip6_vti0": 769, "sit0": 776, "ip6tnl0": 769, "ip6gre0": 823,
    }
    root = Path("/sys/class/net")
    sysfs = set(os.listdir(root)) - {"bonding_masters"}
    namespace = {name for _, name in socket.if_nameindex()}
    require(sysfs == namespace)
    require("lo" in namespace)
    for name in namespace - {"lo"}:
        require(name in allowed)
        interface = root / name
        flags = int((interface / "flags").read_text().strip(), 16)
        device_type = int((interface / "type").read_text().strip())
        state = (interface / "operstate").read_text().strip()
        require(not (flags & 0x1))
        require(device_type == allowed[name])
        require(state == "down")
    for line in Path("/proc/net/route").read_text().splitlines()[1:]:
        require(line.split()[0] == "lo")
    for line in Path("/proc/net/ipv6_route").read_text().splitlines():
        require(line.split()[-1] == "lo")
    for line in Path("/proc/net/if_inet6").read_text().splitlines():
        fields = line.split()
        require(fields[-1] == "lo")
        require(fields[0] == "0" * 31 + "1")
    import ipaddress
    previous = None
    for line in Path("/proc/net/fib_trie").read_text().splitlines():
        if "host LOCAL" in line:
            require(previous is not None)
            require(previous.is_loopback)
        match = re.search(r"\b\d+\.\d+\.\d+\.\d+\b", line)
        if match:
            previous = ipaddress.IPv4Address(match.group())

    # UDP connect performs a route lookup without sending data. Fail on ambiguous errors.
    for family, address in [(socket.AF_INET, "192.0.2.1"), (socket.AF_INET6, "2001:db8::1")]:
        try:
            sock = socket.socket(family, socket.SOCK_DGRAM)
        except OSError as error:
            if family == socket.AF_INET6 and error.errno == errno.EAFNOSUPPORT:
                continue
            raise
        with sock:
            try:
                sock.connect((address, 9))
            except OSError as error:
                if error.errno not in (errno.ENETUNREACH, errno.EHOSTUNREACH):
                    raise
            else:
                raise ValueError(f"external route available for {family.name}")


def probe():
    require(os.getuid() == os.getgid() == 65534)
    require(not Path("/var/run/docker.sock").exists())
    require(os.statvfs("/").f_flag & os.ST_RDONLY)
    require(os.statvfs("/work").f_blocks * os.statvfs("/work").f_frsize <= 96 << 20)
    verify_network()
    status = dict(line.split(":", 1) for line in Path("/proc/self/status").read_text().splitlines() if ":" in line)
    require(int(status["CapEff"], 16) == 0 and int(status["NoNewPrivs"]) == 1 and int(status["Seccomp"]) == 2)
    cg = Path("/sys/fs/cgroup")
    require(int((cg / "memory.max").read_text()) <= 512 << 20)
    require(int((cg / "pids.max").read_text()) <= 64)
    quota, period = map(int, (cg / "cpu.max").read_text().split())
    require(0 < quota <= period)
    require(not any(k.lower().endswith("_proxy") or "KEY" in k or "TOKEN" in k for k in os.environ))
    src = Path("probe.cbl")
    src.write_text("       identification division.\n       program-id. probejob.\n       procedure division.\n           display 'READY'.\n           stop run.\n")
    subprocess.run(["cobc", "-x", "-o", "probejob", src], check=True, timeout=10)
    require(subprocess.check_output(["./probejob"], timeout=3).strip() == b"READY")
    print(subprocess.check_output(["cobc", "--version"], text=True).splitlines()[0])


def transfer(mode):
    data = json.load(sys.stdin)
    if mode == "sources":
        for path, value in data.items():
            require(re.fullmatch(r"(src|copybooks)/[a-zA-Z0-9_-]+\.(cbl|cob|cobol|cpy|copy)", path, re.I))
            Path(path).parent.mkdir(exist_ok=True)
            with open(path, "x", encoding="utf8") as f:
                f.write(value)
    elif mode == "inputs":
        os.mkdir("io")
        for name, value in data.items():
            require(re.fullmatch("[A-Z0-9_-]+", name))
            with open("io/" + name + ".dat", "x", encoding="utf8") as f:
                f.write(value)
    elif mode == "outputs":
        result = {}
        remaining = 2 << 20
        directory = os.open("io", os.O_DIRECTORY | os.O_NOFOLLOW)
        for name in data:
            require(re.fullmatch(r"[A-Z0-9_-]+\.dat|trace-[0-9]+\.log", name))
            try:
                fd = os.open(name, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=directory)
            except FileNotFoundError:
                if name.endswith(".log"):
                    continue
                raise
            require(stat.S_ISREG(os.fstat(fd).st_mode))
            with os.fdopen(fd, "rb") as f:
                raw = f.read(remaining + 1)
            remaining -= len(raw)
            require(remaining >= 0)
            result[name] = raw.decode("utf8")
        print(json.dumps(result, ensure_ascii=False))
    else:
        raise ValueError("unsupported operation")


if __name__ == "__main__":
    if sys.argv[1] == "probe":
        probe()
    else:
        transfer(sys.argv[1])
