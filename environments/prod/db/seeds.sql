-- Startdata. Atlas applicerar bara schema.sql (DDL) - INSERT-raderna körs av
-- db-seeds-jobben (prod) och av dev-postgresens initdb. Idempotent.

INSERT INTO sports (name, slug) VALUES
    ('Padel', 'padel'),
    ('Tennis', 'tennis')
ON CONFLICT (slug) DO NOTHING;

INSERT INTO cashcard_config (phone_number, check_command, shortcode)
SELECT '+46 769 734 169', 'SALDO', '3535'
WHERE NOT EXISTS (SELECT 1 FROM cashcard_config);

INSERT INTO app_settings (key, value, description)
SELECT 'sms_gateway_url', '', 'SMS Gateway base URL (e.g., https://sms.example.com)'
WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'sms_gateway_url');

INSERT INTO app_settings (key, value, description)
SELECT 'sms_gateway_username', '', 'SMS Gateway API username'
WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'sms_gateway_username');

INSERT INTO app_settings (key, value, description)
SELECT 'sms_gateway_password', '', 'SMS Gateway API password'
WHERE NOT EXISTS (SELECT 1 FROM app_settings WHERE key = 'sms_gateway_password');
