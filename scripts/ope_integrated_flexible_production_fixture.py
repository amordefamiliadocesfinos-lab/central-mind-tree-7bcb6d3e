"""Test the integrated writer using the actual prior production and group fixtures."""
from pathlib import Path
import subprocess,sys
root=Path(__file__).resolve().parents[1]
prior=subprocess.check_output([sys.executable,str(root/'scripts/ope_supply_group_auto_fixture.py')],text=True)
m=lambda name:(root/'drizzle/migrations'/name).read_text()
g=m('0113_ope_intermediate_supply_groups.sql').split('--> statement-breakpoint')
b=m('0115_ope_batch_litre_mass_conversion.sql').split('--> statement-breakpoint')
allocator='\n'.join(g[1:5])
normalization='\n'.join(x for x in b if x.strip().startswith(('CREATE FUNCTION public.batch_recipe_litre_conversion','CREATE FUNCTION public.batch_recipe_stock_qty','REVOKE ALL ON FUNCTION public.batch_recipe_','CREATE OR REPLACE FUNCTION public.resolve_batch_group_materials')))
fixture=(root/'supabase/tests/ope_integrated_flexible_production.disposable.sql').read_text().replace('-- @GROUP_VIEW@',m('0112_ope_inherited_supply_groups.sql')).replace('-- @ALLOCATOR@',allocator).replace('-- @BATCH_NORMALIZATION@',normalization).replace('-- @0140@',m('0140_ope_integrated_flexible_production.sql'))
print(prior+'\n'+fixture)
