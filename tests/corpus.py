# SPDX-License-Identifier: AGPL-3.0-or-later
"""Run the optional OpenSLR 12 test-clean check. No downloads or audio playback."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import statistics
import subprocess
import sys
import tarfile
import tempfile

build, archive = map(Path, sys.argv[1:3])
with archive.open("rb") as source:
    if hashlib.file_digest(source, "md5").hexdigest() != "32fa31d27d2e1cad72775fee3f4849a9":
        raise ValueError("Expected the original OpenSLR 12 test-clean.tar.gz")
rows = []

def process(inputs, folder):
    cmd = ["ffmpeg", "-nostdin", "-v", "error"]
    for audio in inputs:
        cmd.extend(["-i", str(audio)])
    for index, audio in enumerate(inputs):
        cmd.extend(["-map", f"{index}:a:0", "-ar", "48000", "-ac", "1",
                    "-f", "f32le", str(audio.with_suffix(".pcm"))])
    subprocess.run(cmd, check=True)
    results = subprocess.check_output(["node", str(Path(__file__).with_suffix(".cjs")), str(build), str(folder)])
    batch = [json.loads(line) for line in results.splitlines()]
    assert len(batch) == len(inputs)
    rows.extend(batch)
    for audio in inputs:
        audio.unlink()
        audio.with_suffix(".pcm").unlink()
    inputs.clear()
    if len(rows) % 400 == 0:
        print(len(rows), "recordings checked", file=sys.stderr, flush=True)

with tempfile.TemporaryDirectory() as name, tarfile.open(archive, "r|gz") as tar:
    folder = Path(name)
    inputs = []
    for item in tar:
        filename = Path(item.name).name
        if not item.isfile() or not re.fullmatch(r"[0-9]+-[0-9]+-[0-9]+\.flac", filename):
            continue
        dest = folder / filename
        with tar.extractfile(item) as source, dest.open("xb") as target:
            shutil.copyfileobj(source, target)
        inputs.append(dest)
        if len(inputs) == 20:
            process(inputs, folder)
    if inputs:
        process(inputs, folder)

assert len(rows) == len(set(r["id"] for r in rows)) == 2620
total = lambda key: sum(r[key] for r in rows)
def stats(key):
    values = [r[key] for r in rows]
    return [min(values), round(statistics.median(values),5), max(values)]
summary = {
    "source": "https://www.openslr.org/12/", "split":"test-clean",
    "clips":len(rows), "speakers":len(set(r["id"].split("-")[0] for r in rows)),
    "seconds":total("frames")/48000, "peakAdjusted":sum(r["scale"]<1 for r in rows),
    "guestGainDbMinMedianMax":stats("guestDb"),"hostGainDbMinMedianMax":stats("hostDb"),
    "gapAfterDbMinMedianMax":stats("gapAfterDb"),"gapNarrowed":sum(r["guestDb"]>r["hostDb"] for r in rows),
    "activeBlocks":total("active"),"fastActiveBlocks":total("fastActive"),
    "longestFastActiveMs":round(max(r["longest"] for r in rows)*128/48,3),
    "gapBlocks":total("gap"),"fastGapBlocks":total("fastGap"),
}
print(json.dumps({"summary":summary,"rows":rows},separators=(",",":")))
