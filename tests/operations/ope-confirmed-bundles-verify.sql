DO $test$
BEGIN
 IF (SELECT count(*) FROM commercial_presentations)<>4 OR (SELECT count(*) FROM commercial_presentation_components)<>4 OR (SELECT count(*) FROM economic_cost_configurations)<>2 OR (SELECT count(*) FROM economic_cost_configuration_components)<>2 THEN RAISE EXCEPTION 'replay duplicated rows'; END IF;
 IF (SELECT conversion_factor FROM commercial_presentations WHERE id='d29c40bf-f93a-4d35-9788-1a24d1e73f54')<>3000 OR (SELECT conversion_factor FROM commercial_presentations WHERE id='b46b3f52-1fac-4fad-b12a-b8b798d6ff98')<>108 OR (SELECT sum(quantity) FROM commercial_presentation_components WHERE presentation_id='b46b3f52-1fac-4fad-b12a-b8b798d6ff98')<>108 OR (SELECT quantity FROM economic_cost_configuration_components WHERE configuration_id='35ff7045-ddb9-433c-a4cc-afe1e6bb84b4')<>6 THEN RAISE EXCEPTION 'bundle incidence differs'; END IF;
 IF EXISTS(SELECT 1 FROM economic_cost_configurations WHERE commercial_presentation_id='d29c40bf-f93a-4d35-9788-1a24d1e73f54') OR EXISTS(SELECT 1 FROM economic_cost_configurations WHERE block='B3') THEN RAISE EXCEPTION 'implicit Glucodry or B3 cost'; END IF;
 IF (SELECT quantity FROM economic_cost_configuration_components WHERE configuration_id='fcb2a3aa-e957-4644-9122-e9d5d9443613')<>1 THEN RAISE EXCEPTION 'base A02 changed'; END IF;
END $test$;
