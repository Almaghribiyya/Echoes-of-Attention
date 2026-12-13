"""Bundle the local Astro story, pilot dataset and client modules for offline use."""

import argparse
from base64 import b64encode
from functools import cache
from pathlib import Path
from posixpath import dirname, join
import re

root = Path(__file__).resolve().parents[1]
dist = root / "dist"


def uri(asset, mime):
    return (
        "data:"
        + mime
        + ";base64,"
        + b64encode((dist / asset.lstrip("/")).read_bytes()).decode()
    )


@cache
def module_uri(asset):
    source = (dist / asset.lstrip("/")).read_text(encoding="utf-8")
    source = re.sub(
        r'"(\./[a-zA-Z0-9._-]+\.js)"',
        lambda match: '"' + module_uri(join(dirname(asset), match[1][2:])) + '"',
        source,
    )
    for name, mime in (("pilot.json", "application/json"), ("metrics.csv", "text/csv")):
        source = source.replace(f'"/data/{name}"', f'"{uri("data/" + name, mime)}"')
    return "data:text/javascript;base64," + b64encode(source.encode()).decode()


def bundle(out):
    html = (dist / "index.html").read_text(encoding="utf-8")
    html, entries = re.subn(
        r'<script type="module" src="(/_astro/[^"]+\.js)"></script>',
        lambda match: f'<script type="module" src="{module_uri(match[1])}"></script>',
        html,
    )
    if not entries:
        raise ValueError("Expected a built story entry script")
    html = re.sub(
        r'<link rel="stylesheet" href="(/_astro/[^"]+\.css)">',
        lambda match: "<style>" + (dist / match[1][1:]).read_text(encoding="utf-8") + "</style>",
        html,
    )
    for font in set(re.findall(r"/_astro/[a-zA-Z0-9._-]+\.woff2", html)):
        html = html.replace(font, uri(font, "font/woff2"))
    html = html.replace("/mark.svg", uri("mark.svg", "image/svg+xml"))
    for name, mime in (
        ("daily.csv", "text/csv"), ("pilot.json", "application/json"),
        ("dictionary.md", "text/markdown"),
    ):
        html = html.replace(f'href="/data/{name}" download', f'download="{name}" href="{uri("data/" + name, mime)}"')
        html = html.replace(f'href="/data/{name}"', f'download="{name}" href="{uri("data/" + name, mime)}"')
    html = html.replace(
        "</head>",
        "<style>a[data-path]:not(.logo),.site-menu{display:none!important}</style></head>",
    ).replace('class="logo" href="/"', 'class="logo" href="#main"')
    out.write_text(html, encoding="utf-8", newline="\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=root / "PRATINJAU.html")
    bundle(parser.parse_args().output)
