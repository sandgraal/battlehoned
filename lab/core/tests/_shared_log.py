"""One log file that several of a test's child processes append to.

The server runs CLI children at once, so two can be logging together. Windows'
C runtime appends by seeking to the end and then writing, which is not atomic:
one child's line lands on another's and the log no longer parses. A lock file
beside the log makes each append whole on every platform.
"""

# Source, not a function: it is prepended to the scripts run as `python -c`.
# Defines `append_line(path, line)`.
APPEND_LINE = """\
def append_line(path, line):
    import os, time
    lock = str(path) + ".lock"
    deadline = time.monotonic() + 30
    while True:
        try:
            os.close(os.open(lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
            break
        except (FileExistsError, PermissionError):
            # PermissionError: Windows, while the last holder's file is going.
            if time.monotonic() > deadline:
                raise
            time.sleep(0.005)
    try:
        with open(path, "a", encoding="utf-8") as f:
            f.write(line + "\\n")
    finally:
        os.unlink(lock)
"""
