"""Exercise the signed helper's actual entry point without injecting keyboard input."""
import os
import selectors
import subprocess
import sys

helper = sys.argv[1]
args = [helper, "--capture-hotkey", str(os.getpid()), "8"]
first = subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
try:
    selector = selectors.DefaultSelector()
    selector.register(first.stdout, selectors.EVENT_READ)
    assert selector.select(5), "registration did not report readiness"
    assert first.stdout.readline() == b"ready\n"
    second = subprocess.run(args, input=b"", stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=5)
    assert second.returncode == 69, f"conflicting registration returned {second.returncode}"
    assert second.stdout == b""
    assert first.stdin is not None
    first.stdin.close()
    assert first.wait(timeout=5) == 0, "helper did not exit on parent pipe EOF"
    print("ready=1 exclusive_conflict=1 eof_cleanup=1 synthetic_key_events=0")
finally:
    if first.poll() is None:
        first.kill()
        first.wait()
