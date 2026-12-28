import json
import subprocess
import sys
from pathlib import Path

EXTRACTION = Path(__file__).parents[1]
FIXTURE = EXTRACTION.parents[1] / "packages/evals/fixtures/lab-pt.dataset.json"
VERSIONS = EXTRACTION / "lab/g1/versions.json"


def test_the_labs_committed_set_is_what_the_generator_writes(tmp_path: Path) -> None:
    """To move the Lab's set, run `python -m lab.g1 generate` and copy its dataset-pt.json."""
    version = json.loads(FIXTURE.read_bytes())["version"]
    records = json.loads(VERSIONS.read_bytes())
    record = next(each for each in records if each["version"] == version)
    assert record == records[-1], "the Lab asks an older version than the last recorded one"

    out = tmp_path / "version"
    command = [sys.executable, "-m", "lab.g1", "generate", "--out", str(out)]
    command += ["--seed", str(record["seed"]), "--commit", record["commit"]]
    command += ["--scale", record["scale"], "--per-cell", str(record["perCell"])]
    subprocess.run(command, cwd=EXTRACTION, check=True, capture_output=True)

    assert json.loads((out / "manifest.json").read_bytes())["digest"] == record["digest"]
    assert (out / "dataset-pt.json").read_bytes() == FIXTURE.read_bytes()
