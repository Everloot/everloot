"""Upload a tagged release's tested zip to Wago Addons.

Request shape follows the BigWigs packager's upload_wago (https://github.com/BigWigsMods/packager, release.sh):
a multipart POST of `metadata` (JSON) and `file` to /api/projects/<id>/version with a Bearer token.
Wago's game list (https://addons.wago.io/api/data/game) names Forever's patch "1.60.1". Nightlies are never uploaded.
"""
import argparse
import json
import os
import re
import sys
import uuid
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.request import Request, urlopen


def metadata(version: str, notes: str) -> dict:
    if not re.fullmatch(r"\d+\.\d+\.\d+", version):
        raise ValueError("Only tagged addon versions may be uploaded")
    # The changelog line that makes the GitHub release a pre-release also sets Wago's stability.
    lines = notes.splitlines()
    stability = "alpha" if "Release channel: Alpha" in lines else "beta" if "Release channel: Beta" in lines else "stable"
    return {"label": version, "changelog": notes, "stability": stability, "supported_forever_patches": ["1.60.1"]}


def publish(archive: Path, data: dict, project: str) -> int:
    token = os.environ.get("WAGO_API_TOKEN", "").strip()
    if not token:
        raise ValueError("WAGO_API_TOKEN must be set")
    if not re.fullmatch(r"[A-Za-z0-9_-]+", project):
        raise ValueError("WAGO_PROJECT_ID must be set")
    boundary = "everloot-" + uuid.uuid4().hex
    body = (f'--{boundary}\r\nContent-Disposition: form-data; name="metadata"\r\n'
            'Content-Type: application/json\r\n\r\n').encode() + json.dumps(data).encode("utf-8")
    body += (f'\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{archive.name}"\r\n'
             'Content-Type: application/zip\r\n\r\n').encode() + archive.read_bytes()
    body += f"\r\n--{boundary}--\r\n".encode()
    url = f"https://addons.wago.io/api/projects/{project}/version"
    request = Request(url, data=body, headers={"Authorization": f"Bearer {token}", "Accept": "application/json",
                                               "Content-Type": f"multipart/form-data; boundary={boundary}"})
    # Do not retry a POST: an interrupted response can still mean the file was uploaded.
    with urlopen(request, timeout=120) as response:
        # Wago answers a bad token with a redirect to its sign-in page, which urllib would follow as a GET.
        if response.geturl() != url or response.status not in (200, 201):
            raise ValueError("Wago did not accept the upload; check the token and project before retrying")
        return response.status


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("version")
    args = parser.parse_args()
    try:
        data = metadata(args.version, Path("release-notes.md").read_text(encoding="utf-8"))
        status = publish(Path(f"Everloot-{args.version}.zip"), data, os.environ.get("WAGO_PROJECT_ID", "").strip())
    except HTTPError as error:
        print(f"Wago upload failed: HTTP {error.code}. Check the project before retrying.", file=sys.stderr)
        return 1
    except (OSError, URLError, ValueError) as error:
        print(f"Wago upload failed ({type(error).__name__}). Check configuration and the project before retrying.", file=sys.stderr)
        return 1
    print(f"Wago upload accepted (HTTP {status}): Everloot {data['label']} ({data['stability']}, Forever 1.60.1)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
