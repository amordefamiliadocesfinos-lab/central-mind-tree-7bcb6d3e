#!/usr/bin/env python3
"""Extract unchanged validation body from the pinned 0016 in a review checkout.
Output is for disposable CI only, never a production migration."""
import argparse
from pathlib import Path
p=argparse.ArgumentParser();p.add_argument('repo',type=Path);p.add_argument('output',type=Path);a=p.parse_args()
s=(a.repo/'drizzle/migrations/0016_fin_op02_card_reviewed_residual.sql').read_text()
start='CREATE FUNCTION fin_e3_card_private.prepare_reviewed_residual('
end='END $prepare$;'
if s.count(start)!=1 or s.count(end)!=1: raise SystemExit('G3_SOURCE_CHANGED: prepare body')
body=s[s.index(start):s.index(end)+len(end)]
old=" IF current_user<>'postgres' OR session_user<>'postgres' THEN RAISE EXCEPTION 'trusted residual review required'; END IF;"
new=" IF fin_e3_card_private.g3_lab_preparation_allowed(p_id,p_authorization,p_file_name,p_file_digest,p_payload,p_expected_snapshot_hash) IS DISTINCT FROM true THEN RAISE EXCEPTION 'G3_INDEPENDENT_REVIEW_REQUIRED'; END IF;"
if body.count(old)!=1: raise SystemExit('G3_SOURCE_CHANGED: authorization guard')
body=body.replace(start,'CREATE FUNCTION fin_e3_card_private.g3_lab_prepare_exact(',1).replace(old,new,1)
a.output.write_text("-- Disposable CI only. The original prepare function is NOT changed.\nDO $$ BEGIN IF current_database()<>'fin_e3_disposable' THEN RAISE EXCEPTION 'G3_LAB_ONLY'; END IF; END $$;\n"+body+"\nREVOKE ALL ON FUNCTION fin_e3_card_private.g3_lab_prepare_exact(uuid,uuid,text,text,jsonb,text,text) FROM PUBLIC,anon,authenticated,service_role;\n")
