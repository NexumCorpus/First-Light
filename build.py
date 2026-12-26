"""Bundle the single offline player. Python 3.9+, standard library only."""
import argparse
import base64
from hashlib import sha256
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent
SRC = ROOT / "src"
PLAYER = ROOT / "workbench.html"


def bundle():
    register = (ROOT / "cuts.json").read_bytes()
    catalog = {"digest": sha256(register).hexdigest(), "films": json.loads(register)}
    data = json.dumps(catalog, separators=(",", ":")).replace("<", "\\u003c")
    scripts = ["globalThis.FirstLightRegister = " + data + ";"]
    for f in ("last-train.js", "print-identity.js", "notes.js", "player.js"):
        scripts.append((SRC / f).read_text("utf-8"))
    return render("page.html", scripts)


def short():
    return render("showing.html", [(SRC / f).read_text("utf-8") for f in ("last-train.js", "showing.js")])


def render(template, scripts):
    if any("</script" in s.lower() for s in scripts):
        raise ValueError("Script contains an HTML end tag.")
    hashes = [base64.b64encode(sha256(s.encode()).digest()).decode() for s in scripts]
    html = (SRC / template).read_text("utf-8")
    if "@@CSS@@" in html:
        html = html.replace("@@CSS@@", (SRC / "paper.css").read_text("utf-8"))
    for token, value in (
        ("@@HASHES@@", " ".join("'sha256-" + h + "'" for h in hashes)),
        ("@@SCRIPTS@@", "\n".join("<script>" + s + "</script>" for s in scripts)),
    ):
        if html.count(token) != 1:
            raise ValueError("Missing or duplicated template location.")
        html = html.replace(token, value)
    return html.encode("utf-8")


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--check", action="store_true", help="Check the checked-in bundle without writing")
    args = cli.parse_args()
    for path, body in ((PLAYER, bundle()), (ROOT / "docs" / "index.html", short())):
        if args.check:
            if not path.is_file() or path.read_bytes() != body:
                raise SystemExit(f"{path.name} differs. Run python build.py and review the result.")
        else:
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(body)
        print(sha256(body).hexdigest(), path.relative_to(ROOT))


if __name__ == "__main__":
    main()
