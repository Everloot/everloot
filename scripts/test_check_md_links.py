"""Run: python scripts/test_check_md_links.py"""
import os
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, os.path.dirname(__file__))
from check_md_links import broken_links, links_site_paths, site_page_exists  # noqa: E402

with tempfile.TemporaryDirectory() as tmp:
    root = Path(tmp)
    app = root / "web/src/app"
    for page in ["page.tsx", "changes/page.tsx", "changes/[post]/page.tsx", "tools/professions/page.tsx", "(site)/about/page.tsx"]:
        (app / page).parent.mkdir(parents=True, exist_ok=True)
        (app / page).write_text("", encoding="utf-8")
    (app / "tools/empty").mkdir(parents=True)

    for ok in ["/", "/changes", "/changes/", "/tools/professions", "/changes/us-123", "/about"]:
        assert site_page_exists(app, ok), ok
    for bad in ["/nope", "/tools", "/tools/empty", "/tools/professions/extra/deep"]:
        assert not site_page_exists(app, bad), bad

    md = root / "kb/curated/blue-writeups/us-1.md"
    md.parent.mkdir(parents=True)
    md.write_text("See [changes](/changes), [tools](/tools/professions#x), [gone](/nope) and [web](https://x.test).\n", encoding="utf-8")
    assert [t for _, t in broken_links(md, root, site_paths=True)] == ["/nope"]
    # Outside the write-ups a leading slash still means a file in the repository.
    assert [t for _, t in broken_links(md, root)] == ["/changes", "/tools/professions#x", "/nope"]

assert links_site_paths("kb/curated/blue-writeups/us-1.md")
assert not links_site_paths("kb/curated/blue-writeups/README.md")
assert not links_site_paths("docs/readme.md")
print("ok")
