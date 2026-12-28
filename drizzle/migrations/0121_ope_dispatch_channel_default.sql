-- B4: configuração prospectiva de deslocamento por conta; não escreve pedidos nem despesas.
DO $$
DECLARE seeded integer;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns WHERE table_schema='public'
      AND table_name='channel_accounts' AND column_name='dispatch_default_mode'
  ) THEN
    ALTER TABLE public.channel_accounts ADD COLUMN dispatch_default_mode text
      CONSTRAINT channel_accounts_dispatch_default_mode_check
      CHECK (dispatch_default_mode IN ('company_dropoff','carrier_pickup','unknown'));
    UPDATE public.channel_accounts SET dispatch_default_mode='company_dropoff'
      WHERE is_active AND ((id='8a8ad166-0317-4597-8be6-e43fb46b4d1b' AND name='SHOPEE VIVIANE')
        OR (id='f81cb160-badf-4382-863e-b8fd78bdfe7a' AND name='SHOPEE PRISCILA'));
    GET DIAGNOSTICS seeded = ROW_COUNT;
    IF seeded<>2 THEN RAISE EXCEPTION 'Contas Shopee confirmadas ausentes ou alteradas; nenhuma configuração aplicada'; END IF;
  END IF;
END $$;
