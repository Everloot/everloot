"""Exercise Wago upload metadata, the multipart request and the release's -forever copy without uploading."""
import hashlib
import importlib.util
import os
import shutil
import subprocess
import tempfile
import textwrap
import unittest
from pathlib import Path
from unittest.mock import patch

root = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("upload_wago", Path(__file__).with_name("upload-wago.py"))
upload = importlib.util.module_from_spec(spec)
spec.loader.exec_module(upload)
URL = "https://addons.wago.io/api/projects/abc123/version"


class Response:
    def __init__(self, url=URL, status=201): self.url, self.status = url, status
    def __enter__(self): return self
    def __exit__(self, *args): pass
    def geturl(self): return self.url


class UploadTests(unittest.TestCase):
    def test_stability_follows_the_release_channel_line(self):
        for notes, stability in [("Release channel: Alpha\nPending live checks.", "alpha"),
                                 ("Release channel: Beta", "beta"),
                                 ("Stable fixes.", "stable"),
                                 ("Mentions Release channel: Alpha mid-line only.", "stable")]:
            data = upload.metadata("0.3.35", notes)
            self.assertEqual(data, {"label": "0.3.35", "changelog": notes, "stability": stability,
                                    "supported_forever_patches": ["1.60.1"]})

    def test_multipart_preserves_the_zip_and_uses_bearer_auth(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / "Everloot-0.3.35.zip"
            content = b"PK\x03\x04\x00\xff\r\nexact archive bytes"
            archive.write_bytes(content)
            with patch.dict(os.environ, {"WAGO_API_TOKEN": "private-test-token"}), patch.object(upload, "urlopen", return_value=Response()) as send:
                self.assertEqual(upload.publish(archive, upload.metadata("0.3.35", "Release channel: Alpha"), "abc123"), 201)
            request = send.call_args.args[0]
            self.assertEqual(request.full_url, URL)
            self.assertEqual(request.get_method(), "POST")
            self.assertEqual(request.get_header("Authorization"), "Bearer private-test-token")
            self.assertIn(content, request.data)
            self.assertIn(b'name="metadata"', request.data)
            self.assertIn(b'"supported_forever_patches": ["1.60.1"]', request.data)
            self.assertIn(b'filename="Everloot-0.3.35.zip"', request.data)
            self.assertNotIn(b"private-test-token", request.data)

    def test_a_redirect_to_sign_in_is_a_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / "Everloot-0.3.35.zip"
            archive.write_bytes(b"PK")
            with patch.dict(os.environ, {"WAGO_API_TOKEN": "test"}), patch.object(upload, "urlopen", return_value=Response("https://addons.wago.io/login", 200)):
                with self.assertRaises(ValueError): upload.publish(archive, {}, "abc123")

    def test_missing_token_or_project_never_sends(self):
        for env, project, message in [({}, "abc123", "WAGO_API_TOKEN"), ({"WAGO_API_TOKEN": "test"}, "", "WAGO_PROJECT_ID")]:
            with patch.dict(os.environ, env, clear=True), patch.object(upload, "urlopen") as send:
                with self.assertRaisesRegex(ValueError, message):
                    upload.publish(Path("missing.zip"), {}, project)
                send.assert_not_called()

    def test_network_failure_propagates_without_retry(self):
        with tempfile.TemporaryDirectory() as temp:
            archive = Path(temp) / "Everloot-0.3.35.zip"
            archive.write_bytes(b"PK")
            with patch.dict(os.environ, {"WAGO_API_TOKEN": "test"}), patch.object(upload, "urlopen", side_effect=OSError("offline")) as send:
                with self.assertRaises(OSError): upload.publish(archive, {}, "abc123")
                self.assertEqual(send.call_count, 1)

    def test_nightly_version_is_rejected(self):
        with self.assertRaises(ValueError): upload.metadata("0.3.35-nightly.1", "notes")


class ReleaseAssetTests(unittest.TestCase):
    def test_checksum_step_adds_a_forever_copy_of_the_same_bytes(self):
        # Run the release workflow's own Checksum step against a stand-in zip; nothing is pushed.
        source = (root / ".github/workflows/release.yml").read_text(encoding="utf-8")
        step = source.split("      - name: Checksum\n", 1)[1].split("        run: |\n", 1)[1].split("\n      - ", 1)[0] + "\n"
        bash = shutil.which("bash") if os.name != "nt" else "C:/Program Files/Git/bin/bash.exe"
        with tempfile.TemporaryDirectory() as temp:
            folder = Path(temp)
            (folder / "web/public/downloads").mkdir(parents=True)
            content = b"PK\x03\x04 stand-in archive"
            (folder / "web/public/downloads/Everloot-0.3.35.zip").write_bytes(content)
            (folder / "step.sh").write_text(textwrap.dedent(step), encoding="utf-8", newline="\n")
            subprocess.run([bash, "--noprofile", "--norc", "-e", "step.sh"], cwd=temp, env=dict(os.environ, VERSION="0.3.35"), check=True)
            self.assertEqual((folder / "Everloot-0.3.35-forever.zip").read_bytes(), content)
            digest = hashlib.sha256(content).hexdigest()
            # Git for Windows' sha256sum marks binary mode with "*"; the Linux runner writes a second space.
            sums = (folder / "SHA256SUMS").read_text(encoding="utf-8").replace(" *", "  ").splitlines()
            self.assertEqual(sums, [f"{digest}  Everloot-0.3.35.zip", f"{digest}  Everloot-0.3.35-forever.zip"])
        self.assertIn("Everloot-${{ env.VERSION }}-forever.zip", source)
        self.assertIn('scripts/upload-curseforge.py "${GITHUB_REF_NAME#addon-v}"', source)


if __name__ == "__main__":
    unittest.main()
