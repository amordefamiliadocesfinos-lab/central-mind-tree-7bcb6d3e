#!/usr/bin/env python3
"""Create experimental importer diff in a local review worktree only."""
import argparse, difflib, shutil
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('repo',type=Path);p.add_argument('--write',action='store_true');a=p.parse_args()
path=a.repo/'src/components/financial/StatementImporter.tsx'; orig=path.read_text();s=orig

def replace(old,new):
    global s
    if s.count(old)!=1: raise SystemExit('G3_SOURCE_CHANGED: '+old[:140])
    s=s.replace(old,new,1)
replace("import { supabase } from '@/integrations/supabase/client';", "import { supabase } from '@/integrations/supabase/client';\nimport { G3LabControls } from './G3LabControls';")
replace('  const [cardReady,setCardReady]=useState(false);','  const [cardReady,setCardReady]=useState(false);\n  const [residualReady,setResidualReady]=useState(false);\n  const [authorityReady,setAuthorityReady]=useState(false);')
replace("    let active=true;setCardReady(false);\n    if(open&&originType==='cartao'&&accountId)void Promise.resolve((supabase.rpc as any)('fin_e3_card_writer_status_v1',{p_account:accountId})).then(({data,error})=>{if(active)setCardReady(!error&&data?.contract==='fin-e3-card-v1'&&data?.ready===true&&data?.account_id===accountId);},()=>{if(active)setCardReady(false);});", """    let active=true;setCardReady(false);setResidualReady(false);setAuthorityReady(false);
    if(open&&originType==='cartao'&&accountId)void Promise.resolve((supabase.rpc as any)('fin_g3_lab_status',{p_account:accountId})).then(({data,error})=>{if(active){const valid=!error&&data?.contract==='fin-e3-card-v2-lab'&&data?.account_id===accountId;setCardReady(valid&&data?.ordinary_ready===true);setResidualReady(valid&&data?.residual_ready===true);setAuthorityReady(valid&&data?.authority_ready===true);}},()=>{if(active){setCardReady(false);setResidualReady(false);setAuthorityReady(false);}});""")
replace("if(!open||originType!=='cartao'||!accountId||cardReady||requestingAuthorizationRef.current)return;","if(!open||originType!=='cartao'||!accountId||(cardReady&&residualReady)||requestingAuthorizationRef.current)return;")
replace("('fin_e3_card_writer_status_v1',{p_account:accountId});", "('fin_g3_lab_status',{p_account:accountId});")
replace("status?.contract!=='fin-e3-card-v1'||status?.ready!==true", "status?.contract!=='fin-e3-card-v2-lab'||status?.ordinary_ready!==true")
replace("('fin_e3_import_card_purchases_v1',{p_account:accountId,p_file_name:file.name,p_rows:payload})", "('fin_g3_lab_import',{p_account:accountId,p_file_name:file.name,p_rows:payload})")
replace("if(!file||!cardReview||!cardReady||submitting.current", "if(!file||!cardReview||!residualReady||submitting.current")
replace("('fin_op02_reviewed_residual_preview_v1',{p_id:id})", "('fin_g3_lab_review_preview',{p_id:id})")
replace("if(!residualPreview||!residualConfirmed||!cardReady||reviewRequired", "if(!residualPreview||!residualConfirmed||!residualReady||reviewRequired")
replace("('fin_op02_apply_reviewed_residual_v1',{p_id:residualPreview.id})", "('fin_g3_lab_apply',{p_id:residualPreview.id})")
replace("{cardReady&&residualSchemaReady&&<section", "{residualReady&&residualSchemaReady&&<section")
replace("{!cardReady&&<div className=\"rounded border p-3 space-y-2\">", "{(!cardReady||!residualReady)&&<div className=\"rounded border p-3 space-y-2\">")
replace("A aprovação é realizada pelo canal protegido do proprietário.", "Uma autoridade financeira distinta do solicitante decide os escopos no painel experimental.")
replace('        </DialogHeader>', '''        </DialogHeader>
        {originType==='cartao'&&accountId&&<G3LabControls accountId={accountId} file={file} rows={cardReview?.rows||[]} categories={activeCategories} residualReady={residualReady&&residualSchemaReady} authorityReady={authorityReady} onRefresh={()=>setCardStatusRefresh(n=>n+1)} onReviewId={id=>{setResidualId(id);setResidualPreview(null);setResidualConfirmed(false);}}/>}''')
# Existing request button was nested in a block only shown when not_found exists.
# Provide an independent request action for residual-only and read-only cases.
replace("        {originType==='cartao'&&accountId&&<G3LabControls", """        {originType==='cartao'&&accountId&&(!cardReady||!residualReady)&&<div className="rounded border p-2 space-y-1"><Button type="button" variant="outline" disabled={requestingAuthorization||importing} onClick={requestCardAuthorization}>Solicitar escopo G3</Button><Button type="button" variant="outline" disabled={requestingAuthorization||importing} onClick={()=>setCardStatusRefresh(n=>n+1)}>Atualizar autorização</Button>{authorizationRequest?.accountId===accountId&&<p className="break-all">Código: {authorizationRequest.requestId}</p>}</div>}
        {originType==='cartao'&&accountId&&<G3LabControls""")
if a.write:
    target=path.with_name('G3LabControls.tsx')
    if target.exists():raise SystemExit('G3: target already exists; inspect review checkout')
    shutil.copyfile(Path(__file__).with_name('06_G3LabControls.tsx'),target)
    path.write_text(s)
else:
    print(''.join(difflib.unified_diff(orig.splitlines(True),s.splitlines(True),fromfile=str(path),tofile=str(path)+' (lab)')))
