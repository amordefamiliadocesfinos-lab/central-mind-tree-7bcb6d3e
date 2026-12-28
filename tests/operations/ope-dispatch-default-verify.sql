DO $$
BEGIN
  IF (SELECT count(*) FROM public.channel_accounts WHERE dispatch_default_mode='company_dropoff')<>2
    OR (SELECT metadata FROM public.channel_accounts WHERE name='SHOPEE VIVIANE')<>'{"keep":1}'::jsonb
    OR (SELECT count(*) FROM public.orders WHERE id=1 AND operational_destination IS NULL AND operational_destination_details='{}')<>1
    OR (SELECT count(*) FROM public.orders WHERE id=2 AND operational_destination='retirada_fabrica' AND operational_destination_details='{"notes":"keep"}')<>1
  THEN RAISE EXCEPTION 'Configuração indevida ou perda de histórico'; END IF;
  BEGIN
    UPDATE public.channel_accounts SET dispatch_default_mode='invalid' WHERE name='SHOPEE OUTRA';
    RAISE EXCEPTION 'Modalidade inválida aceita';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
UPDATE public.channel_accounts SET dispatch_default_mode=NULL WHERE name='SHOPEE VIVIANE';
UPDATE public.channel_accounts SET dispatch_default_mode='carrier_pickup' WHERE name='SHOPEE PRISCILA';
