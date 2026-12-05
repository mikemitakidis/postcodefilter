"""Download a pinned ONSPD release and generate private lookup files.

Never commit or publish the generated files. An authorised organisation must
review the Northern Ireland licence before running this importer for deployment.
"""
import argparse
import pathlib
import re
import shutil
import subprocess
import sys
import tempfile
import urllib.request
import zipfile

RELEASE = "2026-11"
ITEM = "c30935856807445cb57da840abf54b29"
URL = f"https://www.arcgis.com/sharing/rest/content/items/{ITEM}/data"
MAX_DOWNLOAD = 400 * 1024 * 1024
MAX_CSV = 4 * 1024 * 1024 * 1024

def download(path):
    req = urllib.request.Request(URL, headers={"User-Agent": "PostCodeFilter/2.0"})
    with urllib.request.urlopen(req, timeout=90) as src, open(path, "wb") as dst:
        total = 0
        while chunk := src.read(1024 * 1024):
            total += len(chunk)
            if total > MAX_DOWNLOAD:
                raise ValueError("Unexpectedly large ONSPD archive")
            dst.write(chunk)
    if not zipfile.is_zipfile(path):
        raise ValueError("Official download did not return a ZIP archive")

def extract_nationwide(archive, destination):
    with zipfile.ZipFile(archive) as z:
        candidates = [info for info in z.infolist() if re.fullmatch(
            r"ONSPD[_ -]NOV[_ -]2026[_ -]UK\.csv",
            pathlib.PurePosixPath(info.filename).name,
            flags=re.I)]
        if len(candidates) != 1:
            raise ValueError("Expected exactly one November 2026 nationwide ONSPD CSV")
        info = candidates[0]
        if info.file_size > MAX_CSV:
            raise ValueError("Unexpectedly large ONSPD CSV")
        with z.open(info) as src, open(destination, "wb") as dst:
            shutil.copyfileobj(src, dst, 1024 * 1024)

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archive", type=pathlib.Path, help="Use a locally downloaded official ZIP instead")
    p.add_argument("--inspect-only", action="store_true", help="Validate archive layout without generating postcode data")
    p.add_argument("--licence-reviewed", action="store_true", help="Run only after the organisation has reviewed the data-use terms")
    p.add_argument("--gb-only", action="store_true", help="Exclude Northern Ireland records; use only OGL postcode data")
    args = p.parse_args()
    if args.gb_only and args.licence_reviewed:
        p.error("Choose either GB-only or separately authorised UK reference")
    if not args.inspect_only and not args.licence_reviewed and not args.gb_only:
        p.error("Organisational licence review is required before generating the lookup")
    with tempfile.TemporaryDirectory() as d:
        root = pathlib.Path(d)
        archive = args.archive or root / "onspd.zip"
        if not args.archive:
            download(archive)
        if args.inspect_only:
            with zipfile.ZipFile(archive) as z:
                names = [pathlib.PurePosixPath(i.filename).name for i in z.infolist()]
                nationwide = [n for n in names if re.fullmatch(r"ONSPD[_ -]NOV[_ -]2026[_ -]UK\.csv", n, flags=re.I)]
                if len(nationwide) != 1:
                    raise ValueError("Expected exactly one nationwide CSV")
                print("Official archive layout validated; no postcode data extracted.")
            return
        csv_path = root / "national.csv"
        extract_nationwide(archive, csv_path)
        subprocess.run([sys.executable, "scripts/build_postcodes.py", str(csv_path), RELEASE] + (["--gb-only"] if args.gb_only else []), check=True)

if __name__ == "__main__":
    main()
