-- Additional disposable evidence only. Real schema uses these canonical fields.
ALTER TABLE public.production_facts ADD COLUMN source text, ADD COLUMN batch_recipe_id uuid;
CREATE TABLE public.product_batch_recipes(id uuid PRIMARY KEY,output_product_id uuid,output_variant_id uuid,batch_output_unit text);
INSERT INTO public.products(id,name,unit,cost,is_active,deleted_at,is_manufactured,is_intermediate)
VALUES (b9_test_id(9000,1),'Base real','g',null,true,null,true,true),
 (b9_test_id(9000,2),'Recheio real','g',null,true,null,true,true),
 (b9_test_id(9000,3),'Sem rendimento','g',null,true,null,true,true);
INSERT INTO public.product_batch_recipes SELECT b9_test_id(9100,n),b9_test_id(9000,n),NULL,'g' FROM generate_series(1,3) n;
INSERT INTO public.inventory SELECT b9_test_id(9200,n),b9_test_id(9000,n),NULL,100,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','Fábrica' FROM generate_series(1,3) n;
-- Base: 20 purchased units × 10 / 1000 g = 0.20/g. Recheio: 100 g base / 500 g = 0.04/g.
INSERT INTO public.production_facts(id,product_id,variant_id,quantity,occurred_at,created_at,status,output_unit_snapshot,source,batch_recipe_id)
VALUES (b9_test_id(9300,1),b9_test_id(9000,1),null,1000,now()-interval '4 hours',now()-interval '4 hours','confirmed','g','intermediate_batch',b9_test_id(9100,1)),
 (b9_test_id(9300,2),b9_test_id(9000,2),null,500,now()-interval '3 hours',now()-interval '3 hours','confirmed','g','intermediate_batch',b9_test_id(9100,2));
INSERT INTO public.production_fact_consumptions
VALUES (b9_test_id(9400,1),b9_test_id(9300,1),'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null,20,20,'applied','un',now()-interval '4 hours'),
 (b9_test_id(9400,2),b9_test_id(9300,2),b9_test_id(9000,1),null,100,100,'applied','g',now()-interval '3 hours');
INSERT INTO public.inventory_movements
SELECT b9_test_id(9500,n),'intermediate_batch_fact',b9_test_id(9300,n),'in',b9_test_id(9000,n),NULL::uuid,CASE WHEN n=1 THEN 1000 ELSE 500 END,'intermediate_batch:'||b9_test_id(9300,n)||':finished:fixture',now()-interval '3 hours' FROM generate_series(1,2) n
UNION ALL SELECT b9_test_id(9600,n),'intermediate_batch_fact',b9_test_id(9300,n),'consume',CASE WHEN n=1 THEN 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'::uuid ELSE b9_test_id(9000,1) END,NULL::uuid,CASE WHEN n=1 THEN 20 ELSE 100 END,'intermediate_batch:'||b9_test_id(9300,n)||':consume:fixture',now()-interval '3 hours' FROM generate_series(1,2) n;
-- Finished variant 4 was previously pending an intermediate; reuse its existing canonical fact.
UPDATE public.production_fact_consumptions SET component_id=b9_test_id(9000,2),unit_snapshot='g' WHERE id=b9_test_id(8400,4);
UPDATE public.inventory_movements SET product_id=b9_test_id(9000,2) WHERE id=b9_test_id(8600,4);
