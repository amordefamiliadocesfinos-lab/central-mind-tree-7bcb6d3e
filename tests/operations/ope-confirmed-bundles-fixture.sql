-- Disposable schema, matching relevant columns, identity constraints and live trigger definitions.
CREATE SCHEMA drizzle;
CREATE TABLE drizzle.__drizzle_migrations(id serial PRIMARY KEY,hash text NOT NULL,created_at bigint);
CREATE TABLE public.products(id uuid PRIMARY KEY,unit text,variation_mode text,is_active boolean,deleted_at timestamptz);
CREATE TABLE public.product_variants(id uuid PRIMARY KEY,product_id uuid REFERENCES public.products(id),unit text,is_active boolean);
CREATE TABLE public.commercial_presentations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),product_id uuid REFERENCES products(id),variant_id uuid REFERENCES product_variants(id),name text,commercial_unit_label text,conversion_factor numeric CHECK(conversion_factor>0),composition_mode text CHECK(composition_mode IN('single','composite')),is_active boolean,notes text);
CREATE UNIQUE INDEX cp_identity_name ON commercial_presentations(product_id,coalesce(variant_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(btrim(name)));
CREATE TABLE public.commercial_presentation_components(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),presentation_id uuid REFERENCES commercial_presentations(id),product_id uuid REFERENCES products(id),variant_id uuid REFERENCES product_variants(id),quantity numeric CHECK(quantity>0),UNIQUE(presentation_id,product_id,variant_id));
CREATE TABLE public.marketplace_product_mappings(id uuid PRIMARY KEY,marketplace text,product_id uuid REFERENCES products(id),variant_id uuid REFERENCES product_variants(id),physical_multiplier numeric);
CREATE TABLE public.marketplace_product_mapping_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),mapping_id uuid REFERENCES marketplace_product_mappings(id),product_id uuid REFERENCES products(id),variant_id uuid REFERENCES product_variants(id),position integer,physical_multiplier numeric);
CREATE TABLE public.economic_cost_configurations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),block text CHECK(block IN('B2','B3')),product_id uuid REFERENCES products(id),variant_id uuid REFERENCES product_variants(id),commercial_presentation_id uuid REFERENCES commercial_presentations(id),code text,name text,is_active boolean,is_zero_confirmed boolean,notes text);
CREATE UNIQUE INDEX eco_scope_code ON economic_cost_configurations(block,product_id,coalesce(variant_id,'00000000-0000-0000-0000-000000000000'::uuid),coalesce(commercial_presentation_id,'00000000-0000-0000-0000-000000000000'::uuid),lower(btrim(code)));
CREATE TABLE public.economic_cost_configuration_components(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),configuration_id uuid REFERENCES economic_cost_configurations(id),component_product_id uuid REFERENCES products(id),component_variant_id uuid REFERENCES product_variants(id),quantity numeric CHECK(quantity>0),incidence text CHECK(incidence IN('I-A','I-P','I-V','I-H','I-E','I-Q')),subcategory text,notes text,sort_order integer);
CREATE OR REPLACE FUNCTION public.assert_commercial_component_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.commercial_presentations cp WHERE cp.id=NEW.presentation_id AND cp.composition_mode='composite') THEN
    RAISE EXCEPTION 'Componente nao pertence a uma apresentacao composta valida.';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.products p JOIN public.product_variants v ON v.product_id=p.id WHERE p.id=NEW.product_id AND v.id=NEW.variant_id AND p.is_active=true AND v.is_active=true) THEN
    RAISE EXCEPTION 'Componente fisico inexistente, inativo ou variante incompativel com Produto Mestre.';
  END IF;
  IF NEW.quantity IS NULL OR NEW.quantity <= 0 OR NEW.quantity <> trunc(NEW.quantity) THEN
    RAISE EXCEPTION 'Quantidade fisica do componente deve ser um inteiro positivo.';
  END IF;
  RETURN NEW;
END; $function$;
CREATE OR REPLACE FUNCTION public.assert_commercial_presentation_physical_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE v_mode text;
BEGIN
 SELECT variation_mode INTO v_mode FROM public.products WHERE id=NEW.product_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Produto nao encontrado.'; END IF;
 IF NEW.composition_mode='composite' THEN
   IF NEW.variant_id IS NOT NULL THEN RAISE EXCEPTION 'Apresentacao composta pertence ao Produto Mestre, nao a variante.'; END IF;
 ELSE
   IF v_mode='variacoes_fisicas' AND NEW.variant_id IS NULL THEN RAISE EXCEPTION 'Apresentacao simples exige variante fisica.'; END IF;
   IF v_mode<>'variacoes_fisicas' AND NEW.variant_id IS NOT NULL THEN RAISE EXCEPTION 'Produto simples nao aceita variante.'; END IF;
 END IF;
 IF NEW.variant_id IS NOT NULL AND NOT EXISTS (
 SELECT 1 FROM public.product_variants v WHERE v.id=NEW.variant_id AND v.product_id=NEW.product_id
 ) THEN RAISE EXCEPTION 'Variante nao pertence ao produto.'; END IF;
 RETURN NEW;
END $function$;
CREATE OR REPLACE FUNCTION public.assert_economic_cost_configuration_component_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.component_variant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.product_variants pv
    WHERE pv.id = NEW.component_variant_id
      AND pv.product_id = NEW.component_product_id
  ) THEN
    RAISE EXCEPTION 'A variante do componente econômico não pertence ao produto componente.';
  END IF;
  RETURN NEW;
END;
$function$;
CREATE OR REPLACE FUNCTION public.assert_economic_cost_configuration_identity()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
DECLARE
  v_product_id uuid;
  v_variant_id uuid;
BEGIN
  IF NEW.variant_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.product_variants pv
    WHERE pv.id = NEW.variant_id AND pv.product_id = NEW.product_id
  ) THEN
    RAISE EXCEPTION 'A variante da configuração econômica não pertence ao produto.';
  END IF;

  IF NEW.commercial_presentation_id IS NOT NULL THEN
    SELECT cp.product_id, cp.variant_id
      INTO v_product_id, v_variant_id
    FROM public.commercial_presentations cp
    WHERE cp.id = NEW.commercial_presentation_id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Apresentação comercial não encontrada.';
    END IF;

    IF v_product_id <> NEW.product_id OR v_variant_id IS DISTINCT FROM NEW.variant_id THEN
      RAISE EXCEPTION 'Configuração econômica e apresentação comercial devem compartilhar a mesma identidade física.';
    END IF;
  END IF;

  IF NEW.block = 'B3' AND NEW.commercial_presentation_id IS NOT NULL THEN
    RAISE EXCEPTION 'B3 é configuração de fulfillment do pedido e não deve ser filha de apresentação comercial.';
  END IF;

  RETURN NEW;
END;
$function$;
CREATE TRIGGER commercial_component_identity_guard BEFORE INSERT OR UPDATE ON commercial_presentation_components FOR EACH ROW EXECUTE FUNCTION assert_commercial_component_identity();
CREATE TRIGGER commercial_presentations_physical_identity BEFORE INSERT OR UPDATE OF product_id,variant_id ON commercial_presentations FOR EACH ROW EXECUTE FUNCTION assert_commercial_presentation_physical_identity();
CREATE TRIGGER economic_cost_configuration_component_identity BEFORE INSERT OR UPDATE OF component_product_id,component_variant_id ON economic_cost_configuration_components FOR EACH ROW EXECUTE FUNCTION assert_economic_cost_configuration_component_identity();
CREATE TRIGGER economic_cost_configuration_identity BEFORE INSERT OR UPDATE OF block,product_id,variant_id,commercial_presentation_id ON economic_cost_configurations FOR EACH ROW EXECUTE FUNCTION assert_economic_cost_configuration_identity();
INSERT INTO products VALUES ('92088a70-8cc0-40ef-a39d-564603df6866','g','sem_variacao',true,NULL),('62cf9f63-be04-4261-ad11-569028dd1125','un','variacoes_fisicas',true,NULL),('0e1e0847-27c0-44b7-be72-1b4e031306bf','un','variacoes_fisicas',true,NULL);
INSERT INTO product_variants VALUES ('d89e1dba-ca80-4136-b9f3-225fb80b6dfb','62cf9f63-be04-4261-ad11-569028dd1125','un',true),('e4d756c8-f324-4ac0-b9ff-6adae24f5310','62cf9f63-be04-4261-ad11-569028dd1125','un',true),('267a1567-491a-444e-a8bb-1cd9b7463544','0e1e0847-27c0-44b7-be72-1b4e031306bf','un',true);
INSERT INTO commercial_presentations VALUES ('12aae767-df81-4f41-b39d-078424fade04','92088a70-8cc0-40ef-a39d-564603df6866',NULL,'kg','kg',1000,'single',true,NULL),('1e82fe51-2aba-44e4-911a-7030f8a79671','62cf9f63-be04-4261-ad11-569028dd1125',NULL,'Bandeja 18 — 9BRANCO + 9PRETO','bandeja',18,'composite',true,NULL);
INSERT INTO commercial_presentation_components(presentation_id,product_id,variant_id,quantity) VALUES ('1e82fe51-2aba-44e4-911a-7030f8a79671','62cf9f63-be04-4261-ad11-569028dd1125','d89e1dba-ca80-4136-b9f3-225fb80b6dfb',9),('1e82fe51-2aba-44e4-911a-7030f8a79671','62cf9f63-be04-4261-ad11-569028dd1125','e4d756c8-f324-4ac0-b9ff-6adae24f5310',9);
INSERT INTO marketplace_product_mappings VALUES ('6b03462f-f0c3-486e-b278-55a47d77ce76','shopee','92088a70-8cc0-40ef-a39d-564603df6866',NULL,3000),('726eb5c6-2e12-45fa-a9ec-a0fff1338882','shopee','62cf9f63-be04-4261-ad11-569028dd1125','d89e1dba-ca80-4136-b9f3-225fb80b6dfb',54);
INSERT INTO marketplace_product_mapping_items(mapping_id,product_id,variant_id,position,physical_multiplier) VALUES ('726eb5c6-2e12-45fa-a9ec-a0fff1338882','62cf9f63-be04-4261-ad11-569028dd1125','d89e1dba-ca80-4136-b9f3-225fb80b6dfb',0,54),('726eb5c6-2e12-45fa-a9ec-a0fff1338882','62cf9f63-be04-4261-ad11-569028dd1125','e4d756c8-f324-4ac0-b9ff-6adae24f5310',1,54);
INSERT INTO economic_cost_configurations VALUES ('fcb2a3aa-e957-4644-9122-e9d5d9443613','B2','62cf9f63-be04-4261-ad11-569028dd1125',NULL,'1e82fe51-2aba-44e4-911a-7030f8a79671','B2-MATRIZ-V11-A02','base',true,false,NULL);
INSERT INTO economic_cost_configuration_components(configuration_id,component_product_id,component_variant_id,quantity,incidence,subcategory,sort_order) VALUES ('fcb2a3aa-e957-4644-9122-e9d5d9443613','0e1e0847-27c0-44b7-be72-1b4e031306bf','267a1567-491a-444e-a8bb-1cd9b7463544',1,'I-A','B2.ROTULO',1);
