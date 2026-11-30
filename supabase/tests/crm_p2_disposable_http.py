#!/usr/bin/env python3
"""P2 disposable, real local Auth/PostgREST/Storage; no production credentials."""
import base64, hashlib, json, os, secrets, subprocess, time, urllib.request, urllib.error, uuid
from pathlib import Path
from urllib.parse import urlsplit
ROOT=Path(os.environ["GITHUB_WORKSPACE"])
WORK=Path(os.environ["CRM_P2_WORKSPACE"])
assert str(WORK).startswith("/tmp/crm-p2-disposable-")
v={}
for line in (WORK/"status.private").read_text().splitlines():
    if "=" in line:
        k,s=line.split("=",1); v[k]=s.strip().strip('"')
API=v["API_URL"].rstrip("/")
assert urlsplit(API).hostname in ("127.0.0.1","localhost") and urlsplit(API).scheme=="http"
ANON=v["ANON_KEY"]; SERVICE=v["SERVICE_ROLE_KEY"]
assert ANON and SERVICE and ANON!=SERVICE
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
opener=urllib.request.build_opener(NoRedirect)
def request(method,path,token=None,admin=False,body=None,mime="application/json"):
    assert path.startswith("/") and not path.startswith("//")
    h={"apikey":SERVICE if admin else ANON,"Authorization":"Bearer "+(SERVICE if admin else token or ANON),"Content-Type":mime}
    b=body if isinstance(body,bytes) else json.dumps(body).encode() if body is not None else None
    try:
        with opener.open(urllib.request.Request(API+path,headers=h,data=b,method=method),timeout=20) as res:
            return res.status,res.read(5242881)
    except urllib.error.HTTPError as e: return e.code,b""
def expect(label,code,allowed):
    assert code in allowed,f"{label}: unexpected HTTP {code}"
    print("P2",label,code)
def json_request(*args,**kwargs):
    code,data=request(*args,**kwargs)
    return code,json.loads(data) if data else None
def identity(label):
    email=f"crm-p2-{label}-{secrets.token_hex(5)}@example.test"; password=secrets.token_urlsafe(28)
    code,user=json_request("POST","/auth/v1/admin/users",admin=True,body={"email":email,"password":password,"email_confirm":True})
    expect("synthetic identity "+label,code,{200,201})
    code,data=json_request("POST","/auth/v1/token?grant_type=password",body={"email":email,"password":password})
    expect("real JWT "+label,code,{200})
    return user["id"],data["access_token"]
ids={k:identity(k) for k in ("a","b","admin","inactive","unlinked","nomodule","duplicate")}
ps=subprocess.run(["docker","ps","--format","{{.Names}}"],check=True,capture_output=True,text=True).stdout.splitlines()
assert ps.count("supabase_db_crm-p2-isolated-lab")==1
DB="supabase_db_crm-p2-isolated-lab"
def sql(s,output=False):
    cp=subprocess.run(["docker","exec","-i",DB,"psql","-X","-A","-t","-v","ON_ERROR_STOP=1","-U","postgres","-d","postgres"],input=s,text=True,capture_output=True,timeout=90)
    assert cp.returncode==0,"Local SQL failed: "+cp.stderr[-1000:]
    return cp.stdout.strip() if output else None
def apply(path): sql((ROOT/path).read_text())
def uid(): return str(uuid.uuid4())
def q(s): return "'"+s.replace("'","''")+"'"
A,B=uid(),uid(); C1,C2=uid(),uid(); M1,M2=uid(),uid(); D1,D2=uid(),uid(); K1,K2=uid(),uid()
DATA=b"Nome fantasia: Loja Ficticia\nCidade: Itapema\nProduto: Trufas\n"
HASH=hashlib.sha256(DATA).hexdigest()
def bucket(name,public):
    code,_=request("POST","/storage/v1/bucket",admin=True,body={"id":name,"name":name,"public":public,**({"file_size_limit":5242880,"allowed_mime_types":["application/pdf","text/plain"]} if not public else {})})
    expect("bucket "+name,code,{200,201})
def upload(bucket,key,token=None,admin=False,data=DATA,mime="text/plain"):
    return request("POST",f"/storage/v1/object/{bucket}/{key}",token,admin,data,mime)[0]
bucket("media",True)
apply("supabase/tests/crm_p2_disposable_fixture.sql")
expect("media baseline upload",upload("media","baseline.txt",ids["a"][1]),{200,201})
baseline=sql("SELECT md5(to_jsonb(b)::text) FROM storage.buckets b WHERE id='media'; SELECT md5(string_agg(to_jsonb(p)::text,',' ORDER BY policyname)) FROM pg_policies p WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'crm_p2_fixture_media_%';",True)
apply("supabase/candidates/crm_p2_private_documents_LAB_ONLY.sql")
bucket("crm-documents-private",False)
for key in (K1,K2): expect("service upload private",upload("crm-documents-private",key,admin=True),{200,201})
sql(f"INSERT INTO public.contacts VALUES ('{A}'),('{B}'); INSERT INTO public.service_conversations VALUES ('{C1}','{A}'),('{C2}','{B}'); INSERT INTO public.service_messages VALUES ('{M1}','{C1}','customer'),('{M2}','{C2}','customer');")
for name,(actor,_) in ids.items():
    if name=="unlinked": continue
    sql(f"INSERT INTO public.app_users VALUES ('{uid()}','{actor}',{'false' if name=='inactive' else 'true'},'Administrador');")
    if name=="duplicate": sql(f"INSERT INTO public.app_users VALUES ('{uid()}','{actor}',true,'Administrador');")
    if name!="nomodule": sql(f"INSERT INTO public.app_user_module_grants VALUES ('{actor}','crm');")
for d,m,c,a,k in [(D1,M1,C1,A,K1),(D2,M2,C2,B,K2)]:
    sql(f"INSERT INTO crm_p2_private.assets VALUES ('{d}','{m}','{c}','{a}','{k}','{HASH}',{len(DATA)},'text/plain','ready');")
for name,contact,purpose in [("a",A,"read"),("b",B,"read"),("inactive",A,"read"),("nomodule",A,"read"),("duplicate",A,"read")]:
    sql(f"INSERT INTO crm_p2_private.access_grants VALUES ('{ids[name][0]}','{contact}','{purpose}',now()+interval '1 hour',NULL);")
sql("NOTIFY pgrst, 'reload schema';");time.sleep(3)
def resolve(token,asset,purpose):
    # Prototype server adapter. No user-supplied actor/session/path.
    if not token or purpose not in ("read","ocr"): return None
    code,user=json_request("GET","/auth/v1/user",token=token)
    if code!=200 or not user: return None
    try:
        payload=token.split(".")[1]; claims=json.loads(base64.urlsafe_b64decode(payload+"="*(-len(payload)%4)))
        actor=str(uuid.UUID(user["id"])); session=str(uuid.UUID(claims["session_id"]))
        if claims["sub"]!=actor or claims.get("is_anonymous",False): return None
    except (ValueError,KeyError,IndexError): return None
    code,rows=json_request("POST","/rest/v1/rpc/crm_p2_resolve",admin=True,body={"p_actor":actor,"p_session":session,"p_asset":asset,"p_purpose":purpose})
    assert code==200,f"Resolver backend HTTP {code}"
    return rows[0] if len(rows)==1 else None
def read(token,asset,purpose="read"):
    item=resolve(token,asset,purpose)
    if not item:return None
    code,data=request("GET","/storage/v1/object/authenticated/crm-documents-private/"+item["object_key"],admin=True)
    if code!=200 or len(data)!=item["bytes"] or hashlib.sha256(data).hexdigest()!=item["sha256_hex"]: return None
    if resolve(token,asset,purpose)!=item:return None
    return data
def t(name):return ids[name][1]
assert read(t("a"),D1)==DATA
assert read(t("b"),D2)==DATA
for who in ("b","admin","inactive","unlinked","nomodule","duplicate"): assert read(t(who),D1) is None,who
assert read(None,D1) is None
assert read(t("a"),D2) is None
assert read(t("a"),uid()) is None
assert read(t("a"),D1,"ocr") is None
sql(f"INSERT INTO crm_p2_private.access_grants VALUES ('{ids['a'][0]}','{A}','ocr',now()+interval '1 hour',NULL);")
assert read(t("a"),D1,"ocr")==DATA
sql(f"UPDATE crm_p2_private.access_grants SET revoked_at=now() WHERE auth_user_id='{ids['a'][0]}' AND purpose='ocr';")
assert read(t("a"),D1,"ocr") is None and read(t("a"),D1)==DATA
sql(f"UPDATE public.service_conversations SET contact_id='{B}' WHERE id='{C1}';")
assert read(t("a"),D1) is None and read(t("b"),D1) is None
sql(f"UPDATE public.service_conversations SET contact_id='{A}' WHERE id='{C1}';")
sql(f"UPDATE crm_p2_private.assets SET sha256_hex=repeat('0',64) WHERE id='{D1}';")
assert read(t("a"),D1) is None
sql(f"UPDATE crm_p2_private.assets SET sha256_hex='{HASH}' WHERE id='{D1}';")
sql(f"UPDATE crm_p2_private.access_grants SET revoked_at=now() WHERE auth_user_id='{ids['a'][0]}' AND purpose='read';")
assert read(t("a"),D1) is None
print("P2 backend authorization and revocation PASS")
for token in (None,t("a"),t("b"),t("admin")):
    code,_=request("GET","/storage/v1/object/authenticated/crm-documents-private/"+K1,token)
    expect("direct private read denied",code,{400,401,403,404})
    code,_=request("GET","/storage/v1/object/public/crm-documents-private/"+K1,token)
    expect("public URL denied",code,{400,401,403,404})
    expect("direct upload denied",upload("crm-documents-private",uid(),token),{400,401,403,404})
    code,rows=json_request("POST","/storage/v1/object/list/crm-documents-private",token,body={"prefix":"","limit":100})
    assert code in (400,401,403,404) or (code==200 and rows==[])
    code,_=request("POST","/rest/v1/rpc/crm_p2_resolve",token,body={"p_actor":ids["a"][0],"p_session":uid(),"p_asset":D1,"p_purpose":"read"})
    expect("direct resolver denied",code,{400,401,403,404})
    code,_=request("GET","/rest/v1/assets?select=*",token)
    expect("private metadata not exposed",code,{400,401,403,404,406})
    code,_=request("PUT","/storage/v1/object/crm-documents-private/"+K1,token,body=b"changed",mime="text/plain")
    expect("direct update denied",code,{400,401,403,404})
    # Some Storage versions return 200 with empty delete list; verify bytes independently.
    code,_=request("DELETE","/storage/v1/object/crm-documents-private/"+K1,token)
    assert code in (200,204,400,401,403,404)
    code,data=request("GET","/storage/v1/object/authenticated/crm-documents-private/"+K1,admin=True)
    assert code==200 and data==DATA
expect("MIME rejected",upload("crm-documents-private",uid(),admin=True,mime="image/png"),{400,403,413,415})
expect("size rejected",upload("crm-documents-private",uid(),admin=True,data=b"x"*5242881),{400,413})
expect("media after private candidate",upload("media","after.txt",t("a")),{200,201})
code,data=request("GET","/storage/v1/object/public/media/baseline.txt")
assert code==200 and data==DATA
assert baseline==sql("SELECT md5(to_jsonb(b)::text) FROM storage.buckets b WHERE id='media'; SELECT md5(string_agg(to_jsonb(p)::text,',' ORDER BY policyname)) FROM pg_policies p WHERE schemaname='storage' AND tablename='objects' AND policyname LIKE 'crm_p2_fixture_media_%';",True)
assert sql("SELECT count(*) FROM crm_p2_private.audit WHERE allowed=false;",True)!="0"
print("CRM_P2_REAL_LOCAL_AUTH_STORAGE_CONTRACT_PASS")
