CREATE TABLE public.channel_accounts(id uuid PRIMARY KEY,name text NOT NULL,is_active boolean NOT NULL, metadata jsonb NOT NULL DEFAULT '{}');
INSERT INTO public.channel_accounts VALUES
 ('8a8ad166-0317-4597-8be6-e43fb46b4d1b','SHOPEE VIVIANE',true,'{"keep":1}'),
 ('f81cb160-badf-4382-863e-b8fd78bdfe7a','SHOPEE PRISCILA',true,'{}'),
 ('00000000-0000-4000-8000-000000000003','SHOPEE OUTRA',true,'{}');
CREATE TABLE public.orders(id integer, operational_destination text, operational_destination_details jsonb);
INSERT INTO public.orders VALUES (1,NULL,'{}'),(2,'retirada_fabrica','{"notes":"keep"}');
