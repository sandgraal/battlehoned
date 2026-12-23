"""`python -m battlehoned`: the `battlehoned` command, as the console script runs it.

A child run starts this way, with the running interpreter by absolute
path and `-P`, so no name is looked up on PATH and nothing in the working
directory is imported."""

from battlehoned.cli import app

if __name__ == "__main__":
    app(prog_name="battlehoned")
