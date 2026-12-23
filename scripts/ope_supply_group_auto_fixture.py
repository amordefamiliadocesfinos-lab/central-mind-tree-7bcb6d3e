"""Apply the real canonical BASE and 0110 fixture before exercising automatic supply groups."""
from pathlib import Path
import subprocess
import sys
root = Path(__file__).resolve().parents[1]
base = subprocess.check_output([sys.executable, str(root/'scripts/ope_biscuit_auto_open_fixture.py')],text=True)
marker = '\nBEGIN;\nDO $test$'
assert base.count(marker)==1
fixture = (root/'supabase/tests/ope_supply_group_auto_consumption.disposable.sql').read_text()
migration = (root/'drizzle/migrations/0111_ope_supply_group_auto_consumption.sql').read_text()
config=(root/'docs/operations/bom-flexivel/CONFIGURAR_DOCE_LEITE_AUREA_IVOTI.sql').read_text()
print('BEGIN;\n'+base.split(marker)[0]+'\n'+fixture.replace('-- @MIGRATION@',migration).replace('-- @CONFIG@',config))
