"""Assemble disposable fixture from actual canonical production writer bodies."""
from pathlib import Path
import re
root = Path(__file__).resolve().parents[1]
historical = (root / 'supabase/migrations/20261023014500_trufa_pack_et1_canonical_entrypoints.sql').read_text()
flexible = (root / 'drizzle/migrations/0107_ope_production_actual_composition.sql').read_text()
def extract(source, name):
    pattern = re.escape('CREATE OR REPLACE FUNCTION public.' + name + '(') + r'.*?\$function\$\s*;'
    # Match the opening AS $function$ (no semicolon) through the closing delimiter.
    matches = re.findall(pattern, source, re.S)
    if len(matches) != 1:
        raise ValueError(f'Expected exactly one canonical writer {name}, got {len(matches)}')
    return matches[0]
writers = '\n'.join([extract(historical, 'register_production_fact'), extract(historical, 'reconcile_production_fact_materials'), extract(flexible, 'register_production_fact_flexible')])
fixture = (root / 'supabase/tests/ope_biscuit_auto_open.disposable.sql').read_text()
migration = (root / 'drizzle/migrations/0110_ope_biscuit_auto_open.sql').read_text()
print(fixture.replace('-- @CANONICAL_WRITERS@',writers).replace('-- @MIGRATION@',migration))
