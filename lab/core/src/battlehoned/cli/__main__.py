"""`python -m battlehoned.cli`: the `battlehoned` command, as `python -m battlehoned`
runs it (M16-111). `cli` became a package, which Python runs only through
this file."""

from battlehoned.cli import app

if __name__ == "__main__":
    app(prog_name="battlehoned")
