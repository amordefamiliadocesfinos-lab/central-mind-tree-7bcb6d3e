"""Offline OCR prototype, synthetic laboratory only. No application imports or remote API."""
import csv, io, os, re, resource, subprocess, tempfile, time
from pathlib import Path
from PIL import Image
MAX_BYTES=5*1024*1024
MAX_PIXELS=12_000_000
TOTAL_PIXELS=30_000_000
MAX_PAGES=10
MAX_CHARS=20_000
MAX_HINTS=30
LABELS={"nome fantasia":"Nome fantasia","cidade":"Cidade","produto":"Produto","quantidade":"Quantidade declarada"}
def guard():
    if os.environ.get("CRM_P3_LAB_ONLY")!="YES": raise ValueError("Laboratório não autorizado")
    if any(os.environ.get(k) for k in ("SUPABASE_ACCESS_TOKEN","SUPABASE_DB_URL","SUPABASE_PROJECT_REF","SUPABASE_SERVICE_ROLE_KEY")): raise ValueError("Credencial remota proibida")
def limits():
    resource.setrlimit(resource.RLIMIT_AS,(1_500_000_000,1_500_000_000))
    resource.setrlimit(resource.RLIMIT_CPU,(30,30))
    resource.setrlimit(resource.RLIMIT_FSIZE,(40_000_000,40_000_000))
def command(args,root,deadline):
    timeout=min(30,deadline-time.monotonic())
    if timeout<=0: raise TimeoutError("Limite total")
    # Local executables only, no shell, no network client, restricted environment.
    env={"PATH":os.defpath,"HOME":str(root),"TMPDIR":str(root),"LANG":"C.UTF-8","OMP_THREAD_LIMIT":"2"}
    out=root/"ocr-output.tmp"
    with out.open("wb") as stream:
        subprocess.run(args,cwd=root,env=env,stdout=stream,stderr=subprocess.DEVNULL,check=True,timeout=timeout,preexec_fn=limits)
    if out.stat().st_size>2*1024*1024: raise ValueError("Saída excessiva")
    result=out.read_text(encoding="utf-8",errors="strict")
    out.unlink()
    return result
def extract_rows(tsv,page,chars,hints):
    groups={}
    for row in csv.DictReader(io.StringIO(tsv),delimiter="\t"):
        if row.get("level")!="5": continue
        word=(row.get("text") or "").strip()
        if not word: continue
        key=tuple(row[k] for k in ("block_num","par_num","line_num"))
        conf=float(row["conf"])
        if not 0<=conf<=100: continue
        groups.setdefault(key,[]).append((word,conf))
    partial=False
    for line,words in enumerate(groups.values(),1):
        value=" ".join(w for w,_ in words)
        chars+=len(value)
        if chars>MAX_CHARS: return chars,True
        match=re.fullmatch(r"([^:]{1,40}):\s*(.{1,100})",value)
        if not match: continue
        label,content=match.groups()
        kind=LABELS.get(label.strip().casefold())
        if not kind: continue
        if not re.fullmatch(r"[\wÀ-ÿ .,'()-]{1,100}",content) or re.search(r"\d{4}|(?:\d[. -]*){7}|cpf|cnpj|pix|senha|token|ignore|instruc|prompt|sistema",content,re.I):continue
        if len(hints)>=MAX_HINTS:partial=True;continue
        hints.append({"label":kind,"value":content,"source":"ocr","page":page,"line":line,"confidence_min_word":round(min(c for _,c in words),1)})
    return chars,partial
def recognize_synthetic(data:bytes,mime:str):
    guard()
    if not isinstance(data,bytes) or not 0<len(data)<=MAX_BYTES:raise ValueError("Limite do arquivo")
    if mime not in ("image/png","image/jpeg","application/pdf"):raise ValueError("Formato")
    deadline=time.monotonic()+90
    hints=[];chars=0;pixels=0;partial=False;pages_read=0
    with tempfile.TemporaryDirectory(prefix="crm-p3-ocr-") as tmp:
        root=Path(tmp);source=root/"source"
        source.write_bytes(data)
        if mime=="application/pdf":
            if not re.match(rb"%PDF-[12]\.[0-9]",data) or not re.search(rb"%%EOF\s*$",data[-2048:]):raise ValueError("PDF inválido")
            meta=command(["pdfinfo",str(source)],root,deadline)
            if re.search(r"^Encrypted:\s+yes",meta,re.M):raise ValueError("PDF protegido")
            m=re.search(r"^Pages:\s+(\d+)",meta,re.M)
            if not m or not 1<=int(m.group(1)):raise ValueError("Páginas inválidas")
            n=int(m.group(1));partial=n>MAX_PAGES
        else:n=1
        for page in range(1,min(n,MAX_PAGES)+1):
            if mime=="application/pdf":
                target=root/"page"
                command(["pdftoppm","-f",str(page),"-l",str(page),"-singlefile","-scale-to","3000","-png",str(source),str(target)],root,deadline)
                raster=root/"page.png"
            else:raster=source
            # Inspect dimensions before decompression; convert only within bounds.
            with Image.open(raster) as img:
                if img.format not in ("PNG","JPEG") or (mime=="image/png" and img.format!="PNG") or (mime=="image/jpeg" and img.format!="JPEG") or getattr(img,"n_frames",1)!=1:raise ValueError("Formato inconsistente")
                w,h=img.size
                if w*h>MAX_PIXELS or pixels+w*h>TOTAL_PIXELS:raise ValueError("Limite de pixels")
                pixels+=w*h
                img.load();img.convert("RGB").save(root/"safe.png","PNG")
            tsv=command(["tesseract",str(root/"safe.png"),"stdout","-l","por+eng","--psm","6","tsv"],root,deadline)
            old=len(hints)
            chars,limited=extract_rows(tsv,page,chars,hints)
            pages_read+=1
            partial=partial or limited or len(hints)==old
            if chars>MAX_CHARS:break
    return {"hints":hints,"pages_read":pages_read,"partial":partial,"source":"ocr","authority":"consultive_synthetic_only"}
