"""Source-notice evidence for the pinned OCR build; no upstream code executed."""
import hashlib
import json
import os
from pathlib import Path, PurePosixPath
import re
import subprocess
import tempfile

CORE = "3d12e9b2d4e0e9e64bd0793e2c55b2d8f6404884"
EMSDK = "9eff02bc816c50ab0e3b70a3bd5b72a8dc2893a2"
REPOS = {
    "leptonica": "https://github.com/DanBloomberg/leptonica.git",
    "libjpeg": "https://github.com/LuaDist/libjpeg.git",
    "giflib": "https://github.com/mirrorer/giflib.git",
    "libpng": "https://github.com/glennrp/libpng.git",
    "libtiff": "https://gitlab.com/libtiff/libtiff.git",
    "libwebp": "https://github.com/webmproject/libwebp.git",
    "zlib": "https://github.com/madler/zlib.git",
    "tesseract": "https://github.com/Balearica/tesseract.git",
    "openlibm": "https://github.com/JuliaMath/openlibm.git",
}
ROOT = Path("notice-evidence")
ROOT.mkdir(exist_ok=False)
ENV = {**os.environ, "GIT_TERMINAL_PROMPT": "0", "GIT_CONFIG_NOSYSTEM": "1", "GIT_CONFIG_GLOBAL": "/dev/null"}
def git(repo, *args):
    return subprocess.check_output(["git", "-C", str(repo), *args], env=ENV, timeout=120)
def fetch(tmp, name, url, sha):
    if not re.fullmatch(r"[a-f0-9]{40}", sha):
        raise ValueError("unpinned revision")
    dest = Path(tmp) / name
    dest.mkdir()
    git(dest, "init", "--bare", "-q")
    git(dest, "-c", "protocol.file.allow=never", "-c", "protocol.ext.allow=never",
        "fetch", "--no-tags", "--depth=1", url, sha)
    if git(dest, "rev-parse", "FETCH_HEAD").decode().strip() != sha:
        raise ValueError("revision mismatch")
    return dest
def tree(repo, sha):
    records = git(repo, "ls-tree", "-rz", sha).split(b"\x00")
    result = {}
    for record in records:
        if not record:
            continue
        fields, path = record.split(b"\t", 1)
        mode, kind, oid = fields.decode().split()
        path = path.decode("utf8")
        result[path] = (mode, kind, oid)
    return result
def save(name, path, data):
    p = PurePosixPath(path)
    if p.is_absolute() or ".." in p.parts or len(data) > 2_000_000:
        raise ValueError("unsafe notice path or size")
    dest = ROOT / name / p
    dest.parent.mkdir(parents=True, exist_ok=True)
    dest.write_bytes(data)
    return {"path": str(dest.relative_to(ROOT)), "bytes": len(data),
            "sha256": hashlib.sha256(data).hexdigest()}
def notices(repo, sha, name):
    rows = tree(repo, sha)
    found = []
    for path, (mode, kind, oid) in rows.items():
        # Include exact source license/copyright/notice/PATENTS files, plus root READMEs
        # (libjpeg, giflib, etc. can place licensing text there).
        base = PurePosixPath(path).name
        if mode not in ("100644", "100755") or kind != "blob":
            continue
        if not (re.match(r"^(licen[cs]e|copying|copyright|notice|patents)([._-]|$)", base, re.I)
                or ("/" not in path and re.match(r"^readme([._-]|$)", base, re.I))):
            continue
        found.append(save(name, path, git(repo, "show", sha+":"+path)))
    if not found:
        raise ValueError("no notice evidence: " + name)
    return found
with tempfile.TemporaryDirectory(prefix="crm-ocr-notices-") as tmp:
    core = fetch(tmp, "core", "https://github.com/naptha/tesseract.js-core.git", CORE)
    core_tree = tree(core, CORE)
    links = {path.split("/")[-1]: oid for path, (mode, kind, oid) in core_tree.items()
             if mode == "160000" and path.startswith("third_party/")}
    if set(links) != set(REPOS):
        raise ValueError("upstream gitlink set changed")
    result = []
    for name, url in REPOS.items():
        sha = links[name]
        repo = fetch(tmp, name, url, sha)
        found = notices(repo, sha, name)
        extra = {"leptonica": ("src/allheaders.h",), "zlib": ("zlib.h",),
                 "tesseract": ("src/api/pdf_ttf.h", "src/api/pdfrenderer.cpp", "CMakeLists.txt")}.get(name, ())
        for path in extra:
            data = git(repo, "show", sha+":"+path)
            # Retain the complete notice preamble, not the source or embedded font bytes.
            if name == "leptonica":
                data = data.split(b"#ifndef", 1)[0]
            elif name == "zlib":
                data = data.split(b"#ifndef", 1)[0]
            elif path.endswith("pdf_ttf.h"):
                font = git(repo, "show", sha+":tessdata/pdf.ttf")
                array = data.split(b"static const uint8_t pdf_ttf[] = {", 1)[1].split(b"};", 1)[0]
                decoded = bytes(int(x, 16) for x in re.findall(rb"0x([0-9a-fA-F]+)", array))
                if decoded != font + b"\x00":
                    raise ValueError("GlyphLessFont source relation changed")
                font_info = {"source": "tessdata/pdf.ttf", "bytes": len(font), "sha256": hashlib.sha256(font).hexdigest(),
                             "header": path, "header_array_bytes": len(decoded), "relation": "exact font bytes plus terminal zero",
                             "license_evidence": "Apache-2.0 header, Google Inc. 2020; not independent legal clearance"}
                found.append(save(name, "font-provenance.json", (json.dumps(font_info, indent=2)+"\n").encode()))
                data = data.split(b"#ifndef", 1)[0]
            elif path.endswith("pdfrenderer.cpp"):
                data = data.split(b"#include", 1)[0]
            if not data:
                raise ValueError("missing supplementary notice")
            found.append(save(name, path.replace("/", "_") + ".txt", data))
        result.append({"name": name, "source": url, "revision": sha, "files": found})
    em = fetch(tmp, "emscripten", "https://github.com/emscripten-core/emscripten.git", EMSDK)
    # Record compiler/runtime source evidence separately, not a claim that all files were linked.
    em_files = notices(em, EMSDK, "emscripten")
    build_files = [save("core-build", "gitmodules.txt" if path == ".gitmodules" else path, git(core, "show", CORE+":"+path))
                   for path in (".gitmodules", "build.sh", "build-with-docker.sh", "build-scripts/build-tesseract.sh", "build-scripts/build-leptonica.sh", "build-scripts/build-openlibm.sh")]
    # Capture neighboring bundled-JS attribution files, if any, using the installed locked package.
    bundled = []
    for name in ("tesseract.js", "tesseract.js-core", "pdfjs-dist"):
        pkg = Path("node_modules") / name
        if not pkg.exists():
            raise ValueError("missing locked package " + name)
        for directory in ("dist", "build"):
            folder = pkg / directory
            if not folder.is_dir():
                continue
            for f in sorted(folder.iterdir()):
                if f.is_file() and not f.is_symlink() and re.search(r"(license|notice|copyright)", f.name, re.I):
                    bundled.append(save("bundle-adjacent", name+"/"+directory+"/"+f.name, f.read_bytes()))
    manifest = {"scope": "source notice evidence only, not an approved redistribution bundle",
                "core_revision": CORE, "emscripten_source_revision": EMSDK,
                "source_dependencies": result, "emscripten_notices": em_files,
                "build_evidence": build_files, "bundle_adjacent": bundled,
                "unresolved": ["review actual linked WASM components and runtime", "review exact license obligations and attribution",
                               "bind reviewed notices to final asset manifest; owner distribution authorization"]}
    (ROOT / "manifest.json").write_text(json.dumps(manifest, indent=2)+"\n", encoding="utf8")
    print("CRM_G4_PINNED_SOURCE_NOTICE_EVIDENCE_READY", len(result), sum(len(x["files"]) for x in result), len(em_files), len(bundled))
