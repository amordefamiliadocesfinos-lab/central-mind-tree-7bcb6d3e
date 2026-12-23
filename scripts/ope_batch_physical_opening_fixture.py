"""Run real 0096/0112/0113 batch fixture, then actual existing Porto Gel helper and 0114."""
from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[1]
prior=subprocess.check_output([sys.executable,str(root/'scripts/ope_intermediate_supply_groups_fixture.py')],text=True)
fixture=(root/'supabase/tests/ope_batch_physical_opening.disposable.sql').read_text()
helper=(root/'supabase/migrations/20261021013000_portogel_auto_open_helper.sql').read_text()
migration=(root/'drizzle/migrations/0114_ope_batch_physical_opening.sql').read_text()
print(fixture.replace('-- @PRIOR@',prior).replace('-- @PORTOGEL@',helper).replace('-- @0114@',migration))
