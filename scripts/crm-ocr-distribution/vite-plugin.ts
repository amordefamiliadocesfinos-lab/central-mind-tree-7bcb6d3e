// CRM-UX02 local OCR distribution (same-origin, no CDN, no binaries in Git).
// Reuses the #1395 candidate package (supabase/tests/crm_p3_browser_lab) and
// copies only runtime assets from lock-verified node_modules into /crm-ocr-v1/.
// Distribution of files is NOT a legal release or acceptance; see notices.
import type { Plugin } from "vite";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

export const CRM_OCR_BASE = "crm-ocr-v1";
const root = path.resolve(__dirname, "../..");
const lab = path.join(root, "supabase/tests/crm_p3_browser_lab");
// Root dependency name -> name in the candidate package lock.
const PACKAGES: Record<string, string> = {
  "tesseract.js": "tesseract.js",
  "tesseract.js-core": "tesseract.js-core",
  "@tesseract.js-data/por": "@tesseract.js-data/por",
  "@tesseract.js-data/eng": "@tesseract.js-data/eng",
  "crm-ocr-pdfjs-dist": "pdfjs-dist",
};
const ALLOWED_LICENSES = ["Apache-2.0", "MIT"];
type Asset = { path: string; source: Buffer };

const sha256 = (b: Buffer) => createHash("sha256").update(b).digest("hex");
const nm = (name: string) => path.join(root, "node_modules", name);
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

function bunIntegrity(name: string): string | undefined {
  const lock = readFileSync(path.join(root, "bun.lock"), "utf8");
  const esc = name.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&");
  return new RegExp(`^\\s+"${esc}": \\[.*"(sha512-[A-Za-z0-9+/]+=*)"\\],?$`, "m").exec(lock)?.[1];
}

function licenseFiles(dir: string) {
  return readdirSync(dir).filter((f) => /^(license|licence|notice|copying|copyright)(\.|$)/i.test(f)).sort();
}

export function collectCrmOcrAssets(): { assets: Asset[]; manifest: unknown } {
  const labPkg = readJson(path.join(lab, "package.json"));
  const labLock = readJson(path.join(lab, "package-lock.json"));
  const packages: unknown[] = [];
  for (const [rootName, labName] of Object.entries(PACKAGES)) {
    const want = labPkg.dependencies[labName];
    const locked = labLock.packages["node_modules/" + labName];
    const installed = readJson(path.join(nm(rootName), "package.json"));
    if (installed.version !== want || locked?.version !== want) throw Error(`CRM OCR version drift ${labName}`);
    if (bunIntegrity(rootName) !== locked.integrity) throw Error(`CRM OCR integrity drift ${labName}`);
    if (!ALLOWED_LICENSES.includes(installed.license)) throw Error(`CRM OCR license review needed ${labName}`);
    packages.push({ name: labName, version: want, license: installed.license, integrity: locked.integrity });
  }
  const assets: Asset[] = [];
  const add = (src: string, dst: string) => assets.push({ path: dst, source: readFileSync(src) });
  const t = nm("tesseract.js"), core = nm("tesseract.js-core"), pdf = nm("crm-ocr-pdfjs-dist");
  add(path.join(t, "dist/tesseract.min.js"), "ocr/tesseract.min.js");
  add(path.join(t, "dist/worker.min.js"), "ocr/worker.min.js");
  for (const f of readdirSync(core).filter((n) => /^tesseract-core.*\.(?:js|wasm)$/.test(n)).sort()) add(path.join(core, f), "ocr/core/" + f);
  for (const f of ["tesseract-core.wasm.js", "tesseract-core-simd.wasm.js", "tesseract-core-lstm.wasm.js", "tesseract-core-simd-lstm.wasm.js"])
    if (!assets.some((a) => a.path === "ocr/core/" + f)) throw Error("CRM OCR core missing " + f);
  for (const lang of ["por", "eng"]) add(path.join(nm("@tesseract.js-data/" + lang), `4.0.0_best_int/${lang}.traineddata.gz`), `ocr/lang/${lang}.traineddata.gz`);
  for (const f of ["pdf.mjs", "pdf.worker.mjs"]) add(path.join(pdf, "build", f), "pdf/" + f);
  add(path.join(root, "supabase/candidates/crm_p3_browser_ocr_contract_LAB_ONLY.mjs"), "contract.mjs");
  for (const f of ["adapter.mjs", "review-panel.mjs", "panel-entry.mjs"]) add(path.join(lab, f), f);

  // License/notice texts for the distributed packages and their installed runtime deps.
  const seen = new Set<string>(), notices: unknown[] = [];
  const walk = (name: string, label: string) => {
    if (seen.has(label)) return; seen.add(label);
    const dir = nm(name); if (!existsSync(dir)) { notices.push({ name: label, installed: false }); return; }
    const p = readJson(path.join(dir, "package.json")), files = licenseFiles(dir);
    for (const f of files) add(path.join(dir, f), `licenses/${label.replace("/", "_")}/${f.endsWith(".txt") ? f : f + ".txt"}`);
    notices.push({ name: label, version: p.version, license: p.license ?? "not_declared", files });
    for (const dep of Object.keys(p.dependencies ?? {})) walk(dep, dep);
  };
  for (const [rootName, labName] of Object.entries(PACKAGES)) walk(rootName, labName);
  const coreLicense = licenseFiles(core).find((f) => /^license(\.|$)/i.test(f));
  const apache = coreLicense ? readFileSync(path.join(core, coreLicense), "utf8") : "";
  if (!apache.includes("Apache License") || !apache.includes("Version 2.0")) throw Error("CRM OCR Apache license text not verified");
  add(path.join(core, coreLicense!), "licenses/tessdata_best/APACHE-2.0.txt");

  // Preserve the exact pinned upstream license texts already recovered in G4.
  // Publish textual notices, never the evidence repository's executable source/HTML.
  add(path.join(root, "scripts/crm-ocr-distribution/UPSTREAM_NOTICES.txt"), "licenses/UPSTREAM_NOTICES.txt");
  for (const name of ["tesseract.min.js.LICENSE.txt", "worker.min.js.LICENSE.txt"]) {
    add(path.join(t, "dist", name), "licenses/bundle-adjacent/" + name);
  }

  const index = [
    "OCR third-party attribution index — CRM-UX02 local distribution (same-origin).",
    "Serving these files is not a legal release, acceptance or activation; the feature stays hard-off.",
    "This software is based in part on the work of the Independent JPEG Group.",
    "GlyphLessFont: Tesseract pdf_ttf.h, Zdenko Podobny, Copyright 2020 Google Inc., Apache-2.0.",
    "Tesseract.js and Core, PDF.js: Apache-2.0. Portuguese/English traineddata: npm package MIT metadata; upstream tessdata_best Apache-2.0 (4.0.0_best_int, https://github.com/tesseract-ocr/tessdata_best).",
    "Pinned upstream license and copyright notices for the nine declared source dependencies and Emscripten/LLVM runtime are included in licenses/UPSTREAM_NOTICES.txt; adjacent JavaScript notices are included separately. Source evidence does not establish every linked object or legal clearance.",
    "",
    "Installed package notices:",
    ...assets.filter((a) => a.path.startsWith("licenses/")).map((a) => a.path).sort(),
    "",
  ].join("\n");
  assets.push({ path: "THIRD_PARTY_NOTICES.txt", source: Buffer.from(index, "utf8") });
  const manifest = {
    scope: "CRM-UX02 local OCR distribution; byte copies of lock-verified npm packages; not legal clearance",
    releaseAuthorized: false,
    packages, notices,
    assets: assets.map((a) => ({ path: a.path, bytes: a.source.length, sha256: sha256(a.source) })),
  };
  assets.push({ path: "manifest.json", source: Buffer.from(JSON.stringify(manifest, null, 2)) });
  return { assets, manifest };
}

const TYPES: Record<string, string> = {
  ".mjs": "text/javascript", ".js": "text/javascript", ".wasm": "application/wasm",
  ".gz": "application/octet-stream", ".txt": "text/plain; charset=utf-8", ".json": "application/json",
};

export function crmOcrDistribution(): Plugin {
  let cache: Map<string, Buffer> | null = null;
  const load = () => (cache ??= new Map(collectCrmOcrAssets().assets.map((a) => [a.path, a.source])));
  return {
    name: "crm-ocr-distribution",
    applyToEnvironment: (env) => env.name === "client",
    configureServer(server) {
      server.middlewares.use(`/${CRM_OCR_BASE}/`, (req, res, next) => {
        const key = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\/+/, "");
        const body = load().get(key);
        if (!body) return next();
        res.setHeader("Content-Type", TYPES[path.extname(key)] ?? "application/octet-stream");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.end(body);
      });
    },
    generateBundle() {
      for (const [p, source] of load()) this.emitFile({ type: "asset", fileName: `${CRM_OCR_BASE}/${p}`, source });
    },
  };
}
