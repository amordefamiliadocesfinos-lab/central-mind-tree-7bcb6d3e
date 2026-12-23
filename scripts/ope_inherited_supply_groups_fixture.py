"""Run 0111 canonical writers and existing tests, then 0112 cross-product cases."""
from pathlib import Path
import subprocess
import sys
root=Path(__file__).resolve().parents[1]
prior=subprocess.check_output([sys.executable,str(root/'scripts/ope_supply_group_auto_fixture.py')],text=True)
fixture=(root/'supabase/tests/ope_inherited_supply_groups.disposable.sql').read_text()
migration=(root/'drizzle/migrations/0112_ope_inherited_supply_groups.sql').read_text()
config=(root/'docs/operations/bom-flexivel/CONFIGURAR_GRUPOS_LEITE_CONDENSADO_MISTURA.sql').read_text()
print(prior+'\n'+fixture.replace('-- @MIGRATION@',migration).replace('-- @CONFIG@',config))
