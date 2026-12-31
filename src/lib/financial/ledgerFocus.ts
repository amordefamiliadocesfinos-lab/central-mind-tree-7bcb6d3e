export type LedgerFocus = { contact: string; linked: boolean };
export const allContacts: LedgerFocus = { contact: '', linked: false };
type Entry = {
  type: string;
  contact_id?: string | null;
  contact?: { id: string; name: string } | null;
  order_id?: string | null;
  purchase_order_id?: string | null;
};

const contactKey = (entry: Entry) => entry.contact_id || entry.contact?.id || 'unassigned';
export function focusEntries<T extends Entry>(entries: T[], focus: LedgerFocus) {
  if (!focus.linked && !focus.contact) return entries;
  return entries.filter(entry =>
    (!focus.contact || contactKey(entry) === focus.contact) &&
    (!focus.linked || (entry.type === 'pagar' ? entry.purchase_order_id : entry.order_id)));
}

export function contactChoices(entries: Entry[]) {
  const names = new Map<string, string>();
  for (const entry of entries) {
    const id = contactKey(entry);
    const label = entry.contact?.name?.trim();
    if (!names.has(id) || label) names.set(id, label || '');
  }
  const duplicates = new Set<string>();
  const seen = new Set<string>();
  for (const name of names.values()) {
    if (seen.has(name)) duplicates.add(name);
    seen.add(name);
  }
  return Array.from(names, ([id, name]) => ({
    id, label: id === 'unassigned' ? 'Sem vínculo com contato'
      : !name ? 'Contato · ' + id.slice(-8)
      : duplicates.has(name) ? name + ' · ' + id.slice(-8) : name,
  })).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}
