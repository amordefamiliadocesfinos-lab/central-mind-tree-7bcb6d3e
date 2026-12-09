-- FIN-OP03: third-party freight is not an installment of the goods supplier.
-- Preserve the existing financial entry, purchase header and receipt.
ALTER TABLE public.financial_entries
 ADD COLUMN external_freight_purchase_order_id uuid
 REFERENCES public.purchase_orders(id) ON DELETE RESTRICT;
--> statement-breakpoint
ALTER TABLE public.financial_entries
 ADD CONSTRAINT financial_entries_external_freight_exclusive_check
 CHECK (external_freight_purchase_order_id IS NULL OR
   (type = 'pagar' AND purchase_order_id IS NULL
    AND purchase_installment_number IS NULL AND order_id IS NULL AND value > 0));
--> statement-breakpoint
CREATE INDEX financial_entries_external_freight_purchase_idx
 ON public.financial_entries(external_freight_purchase_order_id)
 WHERE external_freight_purchase_order_id IS NOT NULL;
--> statement-breakpoint
COMMENT ON COLUMN public.financial_entries.external_freight_purchase_order_id IS
 'Independent freight payable for a purchase; never a supplier installment, never a second obligation. Values remain in financial_entries.';
