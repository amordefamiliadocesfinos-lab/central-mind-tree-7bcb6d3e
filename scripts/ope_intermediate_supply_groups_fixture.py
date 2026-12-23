"""Compose the real 0096 guard fixture + current planner/migration, then test batch stock."""
from pathlib import Path
root=Path(__file__).resolve().parents[1]
base=(root/'supabase/tests/ope_intermediate_batch_guard.disposable.sql').read_text()
base=base.replace(r'\ir ../migrations/20261006123000_intermediate_batch_production.sql',(root/'supabase/migrations/20261006123000_intermediate_batch_production.sql').read_text()).replace(r'\ir ../../drizzle/migrations/0096_ope_can01_intermediate_batch_guard.sql',(root/'drizzle/migrations/0096_ope_can01_intermediate_batch_guard.sql').read_text())
base='BEGIN;\n'+base.replace('\nBEGIN;\n','\nCOMMIT;\nBEGIN;\n',1)
fixture=(root/'supabase/tests/ope_intermediate_supply_groups.disposable.sql').read_text()
print(fixture.replace('-- @BASE@',base).replace('-- @0096@',(root/'drizzle/migrations/0096_ope_can01_intermediate_batch_guard.sql').read_text()).replace('-- @0112@',(root/'drizzle/migrations/0112_ope_inherited_supply_groups.sql').read_text()).replace('-- @0113@',(root/'drizzle/migrations/0113_ope_intermediate_supply_groups.sql').read_text()))
