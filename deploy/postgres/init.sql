-- Separate database and user for n8n, and a read-only role for the dead-letter alert workflow.
-- Passwords are set after first boot from the secrets file (see docs/runbook.md); these are placeholders.
CREATE ROLE n8n LOGIN PASSWORD 'change-me-on-first-boot';
CREATE DATABASE n8n OWNER n8n;

CREATE ROLE ops_readonly LOGIN PASSWORD 'change-me-on-first-boot';
GRANT CONNECT ON DATABASE ops TO ops_readonly;
\connect ops
CREATE SCHEMA IF NOT EXISTS pgboss AUTHORIZATION ops;
GRANT USAGE ON SCHEMA pgboss TO ops_readonly;
ALTER DEFAULT PRIVILEGES FOR ROLE ops IN SCHEMA pgboss GRANT SELECT ON TABLES TO ops_readonly;
