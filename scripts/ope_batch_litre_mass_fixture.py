"""Execute the real prior disposable scenarios and new density migration."""
from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[1]
prior=subprocess.check_output([sys.executable,str(root/'scripts/ope_batch_physical_opening_fixture.py')],text=True)
migration=(root/'drizzle/migrations/0115_ope_batch_litre_mass_conversion.sql').read_text()
fixture=(root/'supabase/tests/ope_batch_litre_mass.disposable.sql').read_text()
print(fixture.replace('-- @PRIOR@',prior).replace('-- @0115@',migration))
