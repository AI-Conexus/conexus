-- The approved snapshot of the Hub database: owners, grants, default privileges, database settings
-- (pg_dump --create --schema-only) and every role (pg_dumpall --roles-only --no-role-passwords).
-- catalog.test.ts replaces the test database, owner and superuser names by hub_database, test_owner
-- and test_superuser, and leaves out the two roles of the test harness. Comment lines and blank lines
-- are ignored in the comparison.
ALTER DATABASE hub_database OWNER TO test_owner;
ALTER SCHEMA apps OWNER TO test_owner;
ALTER SCHEMA auth OWNER TO test_owner;
ALTER SCHEMA builder OWNER TO test_owner;
ALTER SCHEMA connectors OWNER TO test_owner;
ALTER SCHEMA copies OWNER TO test_owner;
ALTER SCHEMA data OWNER TO test_owner;
ALTER SCHEMA drizzle OWNER TO test_owner;
ALTER SCHEMA hub OWNER TO test_owner;
ALTER SCHEMA lake OWNER TO test_owner;
ALTER SCHEMA notifications OWNER TO test_owner;
ALTER SCHEMA ontology OWNER TO test_owner;
ALTER SCHEMA operations OWNER TO test_owner;
ALTER SCHEMA projects OWNER TO test_owner;
ALTER SCHEMA requests OWNER TO test_owner;
ALTER SCHEMA treatment OWNER TO test_owner;
-- Step 5, provisional until the founder's word (firstmate, 2026-10-17): the operator's administrator
-- check, one SECURITY DEFINER function owned by a role that cannot log in and reads only the
-- administrators' rows; only hub_operator executes it.
-- Step 9, founder 2026-10-18 ("Tudo A"): the companies that have an app, for the repair at start, one
-- SECURITY DEFINER function owned by a role that cannot log in and reads one column of the apps;
-- only hub_runtime executes it.
ALTER FUNCTION apps.companies_with_apps() OWNER TO hub_app_companies;
ALTER FUNCTION auth.is_installation_administrator(person text) OWNER TO hub_administrators;
-- Step 11, founder 2026-10-19 ("2. a", Grant A): a model account's sealed credential, and the
-- companies that hold one, two SECURITY DEFINER functions owned by a role that cannot log in and
-- reads five columns of the accounts; hub_company executes the first, hub_runtime the second.
ALTER FUNCTION builder.companies_with_agents() OWNER TO hub_agent_companies;
ALTER FUNCTION builder.companies_with_seals() OWNER TO hub_model_seals;
ALTER FUNCTION builder.sealed_of(account uuid) OWNER TO hub_model_seals;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
ALTER FUNCTION connectors.companies_with_seals() OWNER TO hub_connection_seals;
-- The lake copy, part 1 (D11, founder 2026-11-24, asked "Pode dar a palavra?", answered "Sim"): a link for another person to fill a connection's credential, found by one function owned by a role that cannot log in; only hub_runtime executes it.
ALTER FUNCTION connectors.link_of(secret_hash text) OWNER TO hub_links;
ALTER FUNCTION connectors.sealed_of(connection uuid) OWNER TO hub_connection_seals;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
ALTER FUNCTION projects.apps_of_person(person text) OWNER TO hub_app_people;
-- Step 8, founder 2026-10-17 ("Grant A"): a host's Project and company, one SECURITY DEFINER function
-- owned by a role that cannot log in and reads three columns of the Projects; only hub_runtime
-- executes it.
ALTER FUNCTION projects.project_of_host(label text) OWNER TO hub_hosts;
ALTER TABLE apps.app OWNER TO test_owner;
ALTER TABLE apps.app_session OWNER TO test_owner;
ALTER TABLE apps.app_version OWNER TO test_owner;
ALTER TABLE apps.blob OWNER TO test_owner;
ALTER TABLE apps.check_session OWNER TO test_owner;
ALTER TABLE apps.handoff OWNER TO test_owner;
ALTER TABLE apps.version_file OWNER TO test_owner;
ALTER TABLE auth.account OWNER TO test_owner;
ALTER TABLE auth.company OWNER TO test_owner;
ALTER TABLE auth.invitation OWNER TO test_owner;
ALTER TABLE auth.member OWNER TO test_owner;
ALTER TABLE auth.organization_role OWNER TO test_owner;
ALTER TABLE auth.rate_limit OWNER TO test_owner;
ALTER TABLE auth.session OWNER TO test_owner;
ALTER TABLE auth."user" OWNER TO test_owner;
ALTER TABLE auth.verification OWNER TO test_owner;
ALTER TABLE builder.agent OWNER TO test_owner;
ALTER TABLE builder.agent_conversation OWNER TO test_owner;
ALTER TABLE builder.agent_tool OWNER TO test_owner;
ALTER TABLE builder.agent_version OWNER TO test_owner;
ALTER TABLE builder.agent_version_tool OWNER TO test_owner;
ALTER TABLE builder.assistant_conversation OWNER TO test_owner;
ALTER TABLE builder.company_account_kind OWNER TO test_owner;
ALTER TABLE builder.company_model OWNER TO test_owner;
ALTER TABLE builder.company_model_fallback OWNER TO test_owner;
ALTER TABLE builder.company_network_domain OWNER TO test_owner;
ALTER TABLE builder.company_network_open OWNER TO test_owner;
ALTER TABLE builder.conversation OWNER TO test_owner;
ALTER TABLE builder.conversation_network_domain OWNER TO test_owner;
ALTER TABLE builder.model_account OWNER TO test_owner;
ALTER TABLE builder.model_account_assignee OWNER TO test_owner;
ALTER TABLE builder.model_account_sign_in OWNER TO test_owner;
ALTER TABLE builder.observational_memory_models OWNER TO test_owner;
ALTER TABLE builder.person_model_default OWNER TO test_owner;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
ALTER TABLE builder.tool OWNER TO test_owner;
ALTER TABLE builder.tool_version OWNER TO test_owner;
ALTER TABLE connectors.connection OWNER TO test_owner;
ALTER TABLE connectors.connection_link OWNER TO test_owner;
ALTER TABLE connectors.connection_sign_in OWNER TO test_owner;
ALTER TABLE connectors.connector_write OWNER TO test_owner;
ALTER TABLE connectors.project_connection OWNER TO test_owner;
ALTER TABLE copies.lake_copy OWNER TO test_owner;
ALTER TABLE copies.lake_run OWNER TO test_owner;
ALTER TABLE copies.lake_table OWNER TO test_owner;
ALTER TABLE copies.lake_table_run OWNER TO test_owner;
ALTER TABLE data.data_read OWNER TO test_owner;
ALTER TABLE drizzle.__drizzle_migrations OWNER TO test_owner;
ALTER SEQUENCE drizzle.__drizzle_migrations_id_seq OWNER TO test_owner;
ALTER TABLE hub.starts OWNER TO test_owner;
ALTER TABLE lake.company_lake OWNER TO test_owner;
ALTER TABLE notifications.alert_recipient OWNER TO test_owner;
ALTER TABLE notifications.notification OWNER TO test_owner;
ALTER TABLE notifications.request_notice OWNER TO test_owner;
ALTER TABLE ontology.code_version OWNER TO test_owner;
ALTER VIEW ontology.code OWNER TO test_owner;
ALTER TABLE ontology.concept_version OWNER TO test_owner;
ALTER VIEW ontology.concept OWNER TO test_owner;
ALTER TABLE ontology.field_version OWNER TO test_owner;
ALTER VIEW ontology.field OWNER TO test_owner;
ALTER TABLE ontology.inventory_end OWNER TO test_owner;
ALTER TABLE ontology.inventory_entry OWNER TO test_owner;
ALTER TABLE ontology.inventory_run OWNER TO test_owner;
ALTER TABLE ontology.proof_run OWNER TO test_owner;
ALTER TABLE ontology.proposal OWNER TO test_owner;
ALTER TABLE ontology.proposal_item OWNER TO test_owner;
ALTER TABLE ontology.relation_version OWNER TO test_owner;
ALTER VIEW ontology.relation OWNER TO test_owner;
ALTER TABLE ontology.revision OWNER TO test_owner;
ALTER TABLE ontology.source_version OWNER TO test_owner;
ALTER VIEW ontology.source OWNER TO test_owner;
ALTER TABLE operations.client OWNER TO test_owner;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
ALTER TABLE projects.app_access OWNER TO test_owner;
ALTER TABLE projects.app_invitation OWNER TO test_owner;
ALTER TABLE projects.company_database OWNER TO test_owner;
ALTER TABLE projects.conversation OWNER TO test_owner;
ALTER TABLE projects.project OWNER TO test_owner;
ALTER TABLE requests.request OWNER TO test_owner;
ALTER TABLE treatment.model OWNER TO test_owner;
ALTER TABLE treatment.model_run OWNER TO test_owner;
ALTER TABLE treatment.run OWNER TO test_owner;
ALTER TABLE treatment.version OWNER TO test_owner;
-- Step 12, founder 2026-10-19 ("1. A", decision 0010): the Hub's database lets in its own logins only,
-- so Mastra's login is refused at the door.
REVOKE CONNECT,TEMPORARY ON DATABASE hub_database FROM PUBLIC;
GRANT TEMPORARY ON DATABASE hub_database TO PUBLIC;
GRANT CONNECT ON DATABASE hub_database TO hub_runtime;
GRANT USAGE ON SCHEMA apps TO hub_runtime;
GRANT USAGE ON SCHEMA apps TO hub_company;
GRANT USAGE ON SCHEMA apps TO hub_operator;
GRANT USAGE ON SCHEMA apps TO hub_app_companies;
GRANT USAGE ON SCHEMA auth TO hub_runtime;
-- Step 5 (decision 0039): the four scopes a Hub transaction enters, each with the verbs its routes'
-- commands use; UPDATE on one column where a command only locks a row. Founder's word pending on
-- this list (D11).
GRANT USAGE ON SCHEMA auth TO hub_company;
GRANT USAGE ON SCHEMA auth TO hub_person;
GRANT USAGE ON SCHEMA auth TO hub_invitation;
GRANT USAGE ON SCHEMA auth TO hub_operator;
GRANT USAGE ON SCHEMA auth TO hub_administrators;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT USAGE ON SCHEMA auth TO hub_app_people;
GRANT USAGE ON SCHEMA builder TO hub_company;
GRANT USAGE ON SCHEMA builder TO hub_operator;
GRANT USAGE ON SCHEMA builder TO hub_model_seals;
GRANT USAGE ON SCHEMA builder TO hub_runtime;
GRANT USAGE ON SCHEMA builder TO hub_agent_companies;
GRANT USAGE ON SCHEMA connectors TO hub_company;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
GRANT USAGE ON SCHEMA connectors TO hub_connection_seals;
GRANT USAGE ON SCHEMA connectors TO hub_runtime;
GRANT USAGE ON SCHEMA connectors TO hub_links;
GRANT USAGE ON SCHEMA copies TO hub_company;
GRANT USAGE ON SCHEMA data TO hub_company;
GRANT USAGE ON SCHEMA drizzle TO hub_runtime;
GRANT USAGE ON SCHEMA hub TO hub_runtime;
-- The company's lake (data D11, founder 2026-11-22, "2. A", decision G): the Central's login reads,
-- creates, changes the state of and deletes a lake's row; a company's login sees none.
GRANT USAGE ON SCHEMA lake TO hub_operator;
GRANT USAGE ON SCHEMA lake TO hub_company;
GRANT USAGE ON SCHEMA notifications TO hub_company;
GRANT USAGE ON SCHEMA ontology TO hub_company;
GRANT USAGE ON SCHEMA operations TO hub_runtime;
GRANT USAGE ON SCHEMA operations TO hub_operator;
GRANT USAGE ON SCHEMA projects TO hub_company;
GRANT USAGE ON SCHEMA projects TO hub_operator;
GRANT USAGE ON SCHEMA projects TO hub_hosts;
GRANT USAGE ON SCHEMA projects TO hub_runtime;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT USAGE ON SCHEMA projects TO hub_invitation;
GRANT USAGE ON SCHEMA projects TO hub_app_people;
-- Step 24.3.4, U2, the founder's word on the card (D11, "2. Aprovo"): a company's routes read, create and
-- change the state of a request to publish, and read, create and mark read what a request tells; both
-- leave by cascade, never by the Hub.
GRANT USAGE ON SCHEMA requests TO hub_company;
-- The treatment of the lake, T1 (D11, founder 2026-11-26, asked "O senhor aprova essas duas permissões, no PR próprio?", answered "2. Aprovo"): the permissions of the new treatment tables.
GRANT USAGE ON SCHEMA treatment TO hub_company;
GRANT USAGE ON SCHEMA treatment TO hub_operator;
REVOKE ALL ON FUNCTION apps.companies_with_apps() FROM PUBLIC;
GRANT ALL ON FUNCTION apps.companies_with_apps() TO hub_runtime;
REVOKE ALL ON FUNCTION auth.is_installation_administrator(person text) FROM PUBLIC;
GRANT ALL ON FUNCTION auth.is_installation_administrator(person text) TO hub_operator;
REVOKE ALL ON FUNCTION builder.companies_with_agents() FROM PUBLIC;
GRANT ALL ON FUNCTION builder.companies_with_agents() TO hub_runtime;
REVOKE ALL ON FUNCTION builder.companies_with_seals() FROM PUBLIC;
GRANT ALL ON FUNCTION builder.companies_with_seals() TO hub_runtime;
REVOKE ALL ON FUNCTION builder.sealed_of(account uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION builder.sealed_of(account uuid) TO hub_company;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
REVOKE ALL ON FUNCTION connectors.companies_with_seals() FROM PUBLIC;
GRANT ALL ON FUNCTION connectors.companies_with_seals() TO hub_runtime;
REVOKE ALL ON FUNCTION connectors.link_of(secret_hash text) FROM PUBLIC;
GRANT ALL ON FUNCTION connectors.link_of(secret_hash text) TO hub_runtime;
REVOKE ALL ON FUNCTION connectors.sealed_of(connection uuid) FROM PUBLIC;
GRANT ALL ON FUNCTION connectors.sealed_of(connection uuid) TO hub_company;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
REVOKE ALL ON FUNCTION projects.apps_of_person(person text) FROM PUBLIC;
GRANT ALL ON FUNCTION projects.apps_of_person(person text) TO hub_runtime;
REVOKE ALL ON FUNCTION projects.project_of_host(label text) FROM PUBLIC;
GRANT ALL ON FUNCTION projects.project_of_host(label text) TO hub_runtime;
-- Step 9, founder 2026-10-18 ("Tudo A"): a company's routes send, list, put back and delete its apps'
-- versions; the Central, deleting a company, reads and deletes them. The Hub's login reaches none.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE apps.app TO hub_company;
GRANT SELECT,DELETE ON TABLE apps.app TO hub_operator;
GRANT SELECT(company_id) ON TABLE apps.app TO hub_app_companies;
-- Step 8, founder 2026-10-17 ("Grant A"): the Hub's login writes and redeems app handoffs and
-- sessions, with no scope, as it does the Hub's sessions; it never changes one.
GRANT SELECT,INSERT,DELETE ON TABLE apps.app_session TO hub_runtime;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE apps.app_version TO hub_company;
GRANT SELECT,DELETE ON TABLE apps.app_version TO hub_operator;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE apps.blob TO hub_company;
GRANT SELECT,DELETE ON TABLE apps.blob TO hub_operator;
-- Step A1 (D11, founder 2026-11-23, "2. A"): the Hub's login writes and redeems
-- a conference's session, with no scope, as it does an app session; it never changes one.
GRANT SELECT,INSERT,DELETE ON TABLE apps.check_session TO hub_runtime;
GRANT SELECT,INSERT,DELETE ON TABLE apps.handoff TO hub_runtime;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE apps.version_file TO hub_company;
GRANT SELECT,DELETE ON TABLE apps.version_file TO hub_operator;
-- Step 3, founder 2026-10-14 ("0 Aprovo"): the Hub never deletes a person or a stored password.
-- Card auth-do-zero, U2 (founder 2026-11-29): the nine library tables have no row policy and the login holds select,
-- insert, update and delete on them, for the library's own handler; it checks membership in each endpoint.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.account TO hub_runtime;
GRANT SELECT,INSERT ON TABLE auth.account TO hub_invitation;
-- Step 4, founder 2026-10-15 (decision 8, "Aprovo"): the Hub never deletes a company, a member or an
-- invitation.
-- Step 5, second phase (U7): the Hub's login keeps no grant on a company's tables; each scope's role
-- reaches them. Founder's word pending on this list (D11).
GRANT SELECT ON TABLE auth.company TO hub_company;
GRANT SELECT ON TABLE auth.company TO hub_person;
GRANT SELECT ON TABLE auth.company TO hub_invitation;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.company TO hub_operator;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.company TO hub_runtime;
GRANT SELECT(id) ON TABLE auth.company TO hub_app_people;
GRANT SELECT(name) ON TABLE auth.company TO hub_app_people;
GRANT UPDATE(created_at) ON TABLE auth.company TO hub_company;
GRANT UPDATE(created_at) ON TABLE auth.company TO hub_invitation;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT(deleting_since) ON TABLE auth.company TO hub_app_people;
-- Step 8, founder 2026-10-17 ("Grant A"): a company's routes record its nickname.
GRANT UPDATE(nickname) ON TABLE auth.company TO hub_company;
GRANT SELECT,INSERT,UPDATE ON TABLE auth.invitation TO hub_company;
GRANT SELECT ON TABLE auth.invitation TO hub_person;
GRANT SELECT,UPDATE ON TABLE auth.invitation TO hub_invitation;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.invitation TO hub_operator;
-- Step 6, founder 2026-10-17 ("Aprovo"): a company's routes delete a member and change its role, and
-- the invitation link deletes the invited person's sessions.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.invitation TO hub_runtime;
GRANT SELECT,DELETE ON TABLE auth.member TO hub_company;
GRANT SELECT ON TABLE auth.member TO hub_person;
GRANT SELECT,INSERT ON TABLE auth.member TO hub_invitation;
GRANT SELECT,DELETE ON TABLE auth.member TO hub_operator;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.member TO hub_runtime;
GRANT UPDATE(role) ON TABLE auth.member TO hub_company;
GRANT UPDATE(created_at) ON TABLE auth.member TO hub_company;
-- Alinhamento do Assistente, U8, founder 2026-11-11 ("Decisões: A - A"): a company's routes write a
-- member's job title and department, the person's own and, for an administrator, another member's.
GRANT UPDATE(job_title) ON TABLE auth.member TO hub_company;
GRANT UPDATE(department) ON TABLE auth.member TO hub_company;
-- Step Papéis da empresa, U1, founder 2026-11-06 ("Aprovo tudo"): a company's routes read, create,
-- change and delete the roles of their company, and the Central seeds a new company's two editable roles.
GRANT SELECT,INSERT,DELETE ON TABLE auth.organization_role TO hub_company;
GRANT INSERT ON TABLE auth.organization_role TO hub_operator;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.organization_role TO hub_runtime;
GRANT UPDATE(permission) ON TABLE auth.organization_role TO hub_company;
GRANT UPDATE(updated_at) ON TABLE auth.organization_role TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.rate_limit TO hub_runtime;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.session TO hub_runtime;
GRANT SELECT ON TABLE auth.session TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.session TO hub_invitation;
GRANT UPDATE(updated_at) ON TABLE auth.session TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth."user" TO hub_runtime;
GRANT SELECT ON TABLE auth."user" TO hub_company;
GRANT SELECT ON TABLE auth."user" TO hub_person;
GRANT SELECT,INSERT ON TABLE auth."user" TO hub_invitation;
GRANT SELECT ON TABLE auth."user" TO hub_operator;
GRANT SELECT(id) ON TABLE auth."user" TO hub_administrators;
GRANT UPDATE(name) ON TABLE auth."user" TO hub_invitation;
GRANT UPDATE(email_verified) ON TABLE auth."user" TO hub_invitation;
GRANT UPDATE(updated_at) ON TABLE auth."user" TO hub_company;
GRANT UPDATE(updated_at) ON TABLE auth."user" TO hub_invitation;
GRANT UPDATE(updated_at) ON TABLE auth."user" TO hub_operator;
GRANT SELECT(role) ON TABLE auth."user" TO hub_administrators;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE auth.verification TO hub_runtime;
GRANT SELECT,INSERT,DELETE ON TABLE auth.verification TO hub_invitation;
-- Step 11, founder 2026-10-19 ("2. a", Grant A): a company's routes link, read, order, change, give
-- and remove its model accounts and set its default model, and never read `sealed`; the Central
-- chooses the company's sign-in kinds.
-- Step 24.1, U2, founder 2026-11-01 ("Aprovo as permissoes do b1"): the Assistant's routes keep a
-- conversation's chosen connections and its turn reads them; the row leaves by cascade, never by
-- the Hub.
-- The network step, G1 (data D11; founder, 2026-11-25, the card's decision B: "B.a"): the company's
-- routes and a conversation's tool keep the company's list; the tool and the conversation's
-- deletion keep the conversation's.
-- The network step, G1b (data D11; founder, 2026-11-26, the card's decision E: "A"): the
-- company's routes keep the row that turns the whole internet on, and the machines' lists read it.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE builder.agent TO hub_company;
GRANT SELECT(company_id) ON TABLE builder.agent TO hub_agent_companies;
GRANT SELECT(active_version) ON TABLE builder.agent TO hub_agent_companies;
GRANT SELECT,INSERT ON TABLE builder.agent_conversation TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE builder.agent_tool TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.agent_version TO hub_company;
GRANT UPDATE(published_by) ON TABLE builder.agent_version TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.agent_version_tool TO hub_company;
GRANT SELECT,INSERT ON TABLE builder.assistant_conversation TO hub_company;
GRANT UPDATE(connections) ON TABLE builder.assistant_conversation TO hub_company;
GRANT SELECT ON TABLE builder.company_account_kind TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.company_account_kind TO hub_operator;
GRANT SELECT,INSERT ON TABLE builder.company_model TO hub_company;
GRANT UPDATE(model) ON TABLE builder.company_model TO hub_company;
GRANT UPDATE(effort) ON TABLE builder.company_model TO hub_company;
-- Step 12, founder 2026-10-19 ("1. A"): a company's routes index their own conversations and their
-- messages' keys, and read and write the automatic switch; the queue marks an account limited and
-- holds a token's refresh. The Hub's login reaches none of them.
GRANT SELECT,INSERT ON TABLE builder.company_model_fallback TO hub_company;
GRANT UPDATE(enabled) ON TABLE builder.company_model_fallback TO hub_company;
GRANT UPDATE(chain) ON TABLE builder.company_model_fallback TO hub_company;
GRANT UPDATE(revision) ON TABLE builder.company_model_fallback TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.company_network_domain TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.company_network_open TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.conversation TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.conversation_network_domain TO hub_company;
GRANT INSERT,DELETE ON TABLE builder.model_account TO hub_company;
GRANT SELECT(id) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(id) ON TABLE builder.model_account TO hub_model_seals;
GRANT SELECT(company_id) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(company_id) ON TABLE builder.model_account TO hub_model_seals;
GRANT SELECT(person_id) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(person_id) ON TABLE builder.model_account TO hub_model_seals;
GRANT SELECT(kind) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(provider) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(label),UPDATE(label) ON TABLE builder.model_account TO hub_company;
GRANT SELECT("position"),UPDATE("position") ON TABLE builder.model_account TO hub_company;
GRANT SELECT(state),UPDATE(state) ON TABLE builder.model_account TO hub_company;
GRANT UPDATE(sealed) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(sealed) ON TABLE builder.model_account TO hub_model_seals;
GRANT SELECT(key_id),UPDATE(key_id) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(key_id) ON TABLE builder.model_account TO hub_model_seals;
GRANT SELECT(hint) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(linked_by) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(linked_at) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(revision),UPDATE(revision) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(attempt_key) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(limited_until),UPDATE(limited_until) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(refresh_until),UPDATE(refresh_until) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(served_models),UPDATE(served_models) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(served_at),UPDATE(served_at) ON TABLE builder.model_account TO hub_company;
GRANT SELECT(limit_reason),UPDATE(limit_reason) ON TABLE builder.model_account TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.model_account_assignee TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.model_account_sign_in TO hub_company;
GRANT SELECT(company_id) ON TABLE builder.model_account_sign_in TO hub_model_seals;
GRANT UPDATE(poll_at) ON TABLE builder.model_account_sign_in TO hub_company;
-- Step 14.2, founder 2026-10-23 ("1. Aprovo", D11): a company's people read the Observer and
-- Reflector choice; an owner or an administrator saves it.
GRANT SELECT,INSERT ON TABLE builder.observational_memory_models TO hub_company;
GRANT UPDATE(observer) ON TABLE builder.observational_memory_models TO hub_company;
GRANT UPDATE(reflector) ON TABLE builder.observational_memory_models TO hub_company;
-- Step 14, founder 2026-10-21 ("SIM", the card): a company's routes record the libraries a Projeto's
-- owner allowed, at an exact version, and read them for each check.
-- Step 12.3, founder 2026-10-20 ("Tudo A", P1, P4): a person reads, writes and clears their own
-- default model and level; the company's default carries a level an owner or an administrator sets.
GRANT SELECT,INSERT,DELETE ON TABLE builder.person_model_default TO hub_company;
GRANT UPDATE(model) ON TABLE builder.person_model_default TO hub_company;
GRANT UPDATE(effort) ON TABLE builder.person_model_default TO hub_company;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE builder.tool TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE builder.tool_version TO hub_company;
GRANT UPDATE(created_by) ON TABLE builder.tool_version TO hub_company;
GRANT INSERT,DELETE ON TABLE connectors.connection TO hub_company;
GRANT SELECT(id) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(id) ON TABLE connectors.connection TO hub_connection_seals;
GRANT SELECT(company_id) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(company_id) ON TABLE connectors.connection TO hub_connection_seals;
GRANT SELECT(connector_id) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(name) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(connector_version) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(state),UPDATE(state) ON TABLE connectors.connection TO hub_company;
GRANT UPDATE(sealed) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(sealed) ON TABLE connectors.connection TO hub_connection_seals;
GRANT SELECT(key_id),UPDATE(key_id) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(key_id) ON TABLE connectors.connection TO hub_connection_seals;
GRANT SELECT(linked_by),UPDATE(linked_by) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(linked_at),UPDATE(linked_at) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(tested_at),UPDATE(tested_at) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(tested_by),UPDATE(tested_by) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(last_test),UPDATE(last_test) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(attempt_key) ON TABLE connectors.connection TO hub_company;
-- Step 19.1 (D11, founder 2026-10-29, "Aprovado 19.1"): a company's routes start, read and spend an
-- OAuth authorization, and read and renew a connection's account and refresh lease.
GRANT SELECT(revision),UPDATE(revision) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(refresh_until),UPDATE(refresh_until) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(account_ref),UPDATE(account_ref) ON TABLE connectors.connection TO hub_company;
GRANT SELECT(account_label),UPDATE(account_label) ON TABLE connectors.connection TO hub_company;
-- Step 20 (D11, founder 2026-10-30, "1 aprovo"): a company's routes grant a Projeto a connection and
-- take it back, and read and change a connection's notes.
GRANT SELECT(notes),UPDATE(notes) ON TABLE connectors.connection TO hub_company;
-- The lake copy, part 1 (D11, founder 2026-11-24, asked "Pode dar a palavra?", answered "Sim"): a company's routes make, read and spend their links, and never read the digest of a secret; hub_links reads the columns link_of returns and filters by.
GRANT INSERT,DELETE ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(id) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(id) ON TABLE connectors.connection_link TO hub_links;
GRANT SELECT(company_id) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(company_id) ON TABLE connectors.connection_link TO hub_links;
GRANT SELECT(connector_id) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(name) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(secret_hash) ON TABLE connectors.connection_link TO hub_links;
GRANT SELECT(asked) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(sealed) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(key_id) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(created_by) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(created_by) ON TABLE connectors.connection_link TO hub_links;
GRANT SELECT(expires_at) ON TABLE connectors.connection_link TO hub_company;
GRANT SELECT(expires_at) ON TABLE connectors.connection_link TO hub_links;
GRANT SELECT,INSERT,DELETE ON TABLE connectors.connection_sign_in TO hub_company;
-- Step 24.5, U1, the founder's word on the card (D11, page approval "Sim"): a company's routes read and
-- record each write an agent sends to an outside system, and finish its record with the state and the
-- answer, never any other column; the Hub never deletes one.
GRANT SELECT,INSERT ON TABLE connectors.connector_write TO hub_company;
GRANT UPDATE(state) ON TABLE connectors.connector_write TO hub_company;
GRANT UPDATE(answer) ON TABLE connectors.connector_write TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE connectors.project_connection TO hub_company;
-- The lake copy, part 1 (D11, founder 2026-11-24, asked "Pode dar a palavra?", answered "Sim"): a company's routes keep the four tables of its copies.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE copies.lake_copy TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE copies.lake_run TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE copies.lake_table TO hub_company;
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE copies.lake_table_run TO hub_company;
-- A governança mínima, grupo 3, founder 2026-11-15 ("P2 Okay"), in the pull request of its own (data D11; E4a): a
-- company's routes record each read of the company's data and list them; the Hub never changes or deletes one.
GRANT SELECT,INSERT ON TABLE data.data_read TO hub_company;
GRANT SELECT ON TABLE drizzle.__drizzle_migrations TO hub_runtime;
GRANT SELECT,INSERT ON TABLE hub.starts TO hub_runtime;
GRANT SELECT,INSERT,DELETE ON TABLE lake.company_lake TO hub_operator;
-- The lake copy, part 1 (D11, decision H, founder 2026-11-24, asked "Pode dar a palavra?", answered "Sim"): a company's login reads its own lake's row, five columns of it, and writes none.
GRANT SELECT(company_id) ON TABLE lake.company_lake TO hub_company;
GRANT UPDATE(lake_id) ON TABLE lake.company_lake TO hub_operator;
GRANT SELECT(lake_id) ON TABLE lake.company_lake TO hub_company;
GRANT UPDATE(state) ON TABLE lake.company_lake TO hub_operator;
GRANT SELECT(state) ON TABLE lake.company_lake TO hub_company;
GRANT SELECT(account) ON TABLE lake.company_lake TO hub_company;
GRANT SELECT(region) ON TABLE lake.company_lake TO hub_company;
GRANT UPDATE(template) ON TABLE lake.company_lake TO hub_operator;
-- The treatment of the lake, T1 (D11, founder 2026-11-26, asked "O senhor aprova essas duas permissões, no PR próprio?", answered "2. Aprovo"): a company's login reads the recipe of its own lake.
GRANT SELECT(template) ON TABLE lake.company_lake TO hub_company;
GRANT UPDATE(stack_id) ON TABLE lake.company_lake TO hub_operator;
GRANT UPDATE(since) ON TABLE lake.company_lake TO hub_operator;
GRANT UPDATE(failure) ON TABLE lake.company_lake TO hub_operator;
-- A pergunta respondida com a origem, U10, founder 2026-11-15 ("A1", the seven in a pull request of their own; data D11): a
-- company's routes read, add and remove the e-mails a failure alert reaches.
GRANT SELECT,INSERT,DELETE ON TABLE notifications.alert_recipient TO hub_company;
-- Step 24.2, U2, the founder's word on the card (D11, docs/approvals.md): an automation's run tells its
-- owner, so a company's routes write a notification, list the person's own and mark them read; the row
-- leaves by cascade, never by the Hub.
GRANT SELECT,INSERT ON TABLE notifications.notification TO hub_company;
GRANT UPDATE(read_at) ON TABLE notifications.notification TO hub_company;
-- Step 24.3.4, U2, the founder's word on the card (D11, "2. Aprovo"): a company's routes read, create and
-- change the state of a request to publish, and read, create and mark read what a request tells; both
-- leave by cascade, never by the Hub.
GRANT SELECT,INSERT ON TABLE notifications.request_notice TO hub_company;
GRANT UPDATE(read_at) ON TABLE notifications.request_notice TO hub_company;
-- A Ontologia da empresa, U1, with the founder's word in the pull request of its own (data D11; P1,
-- 2026-11-12, in the card of the step): a company's routes read and write the inventory, the proofs,
-- the proposals and their items, the revisions and the versions of the concepts, fields, codes,
-- relations and sources, and read the five views of what is current. A revision, a proof and a
-- version are never changed or deleted; of a proposal only its state changes, and of an item only
-- its decision, its reason, who decided and when. The inventory is replaced by run, so its three
-- tables also delete. Everything else leaves by the cascade from the company.
GRANT SELECT,INSERT ON TABLE ontology.code_version TO hub_company;
GRANT SELECT ON TABLE ontology.code TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.concept_version TO hub_company;
GRANT SELECT ON TABLE ontology.concept TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.field_version TO hub_company;
GRANT SELECT ON TABLE ontology.field TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE ontology.inventory_end TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE ontology.inventory_entry TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE ontology.inventory_run TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.proof_run TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.proposal TO hub_company;
GRANT UPDATE(state) ON TABLE ontology.proposal TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.proposal_item TO hub_company;
GRANT UPDATE(decision) ON TABLE ontology.proposal_item TO hub_company;
GRANT UPDATE(reason) ON TABLE ontology.proposal_item TO hub_company;
GRANT UPDATE(decided_by) ON TABLE ontology.proposal_item TO hub_company;
GRANT UPDATE(decided_at) ON TABLE ontology.proposal_item TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.relation_version TO hub_company;
GRANT SELECT ON TABLE ontology.relation TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.revision TO hub_company;
GRANT SELECT,INSERT ON TABLE ontology.source_version TO hub_company;
GRANT SELECT ON TABLE ontology.source TO hub_company;
-- Step 4.2, founder 2026-10-16 ("Aprovo", option A): the Hub never deletes a client.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE operations.client TO hub_operator;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT,INSERT,DELETE,UPDATE ON TABLE projects.app_access TO hub_company;
GRANT SELECT,INSERT ON TABLE projects.app_access TO hub_invitation;
GRANT SELECT(project_id) ON TABLE projects.app_access TO hub_app_people;
GRANT SELECT(person_id) ON TABLE projects.app_access TO hub_app_people;
GRANT SELECT,INSERT,UPDATE ON TABLE projects.app_invitation TO hub_company;
GRANT SELECT,UPDATE ON TABLE projects.app_invitation TO hub_invitation;
-- Step 7, founder 2026-10-17 ("A"): a company's routes read, create and delete Projects, and read,
-- create and mark ready the company's database; the Central, deleting a company, reads and deletes
-- both of that company's.
GRANT SELECT,INSERT ON TABLE projects.company_database TO hub_company;
GRANT SELECT,DELETE ON TABLE projects.company_database TO hub_operator;
GRANT UPDATE(state) ON TABLE projects.company_database TO hub_company;
GRANT UPDATE(neon_project_id) ON TABLE projects.company_database TO hub_company;
GRANT UPDATE(claimed_until) ON TABLE projects.company_database TO hub_company;
-- Step 9, founder 2026-10-18 ("Tudo A"): a company's routes record its database's host, and mark a
-- Projeto being deleted, whose mark the host lookup reads.
GRANT UPDATE(host) ON TABLE projects.company_database TO hub_company;
-- U4 of the harness, founder 2026-11-29: a company's routes read, write and delete the owners of its
-- conversations.
GRANT SELECT,INSERT,DELETE ON TABLE projects.conversation TO hub_company;
GRANT SELECT,INSERT,DELETE ON TABLE projects.project TO hub_company;
GRANT SELECT,DELETE ON TABLE projects.project TO hub_operator;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT ON TABLE projects.project TO hub_invitation;
GRANT SELECT(id) ON TABLE projects.project TO hub_hosts;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT(id) ON TABLE projects.project TO hub_app_people;
GRANT SELECT(company_id) ON TABLE projects.project TO hub_hosts;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT(company_id) ON TABLE projects.project TO hub_app_people;
GRANT SELECT(name) ON TABLE projects.project TO hub_app_people;
GRANT SELECT(host_label) ON TABLE projects.project TO hub_hosts;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT(host_label) ON TABLE projects.project TO hub_app_people;
GRANT UPDATE(deleting_since) ON TABLE projects.project TO hub_company;
GRANT SELECT(deleting_since) ON TABLE projects.project TO hub_hosts;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT SELECT(deleting_since) ON TABLE projects.project TO hub_app_people;
-- Step 24.3.4, U2, the founder's word on the card (D11, "2. Aprovo"): a company's routes read, create and
-- change the state of a request to publish, and read, create and mark read what a request tells; both
-- leave by cascade, never by the Hub.
GRANT SELECT,INSERT ON TABLE requests.request TO hub_company;
GRANT UPDATE(state) ON TABLE requests.request TO hub_company;
GRANT UPDATE(decided_by) ON TABLE requests.request TO hub_company;
GRANT UPDATE(reason) ON TABLE requests.request TO hub_company;
-- The treatment of the lake, T1 (D11, founder 2026-11-26, asked "O senhor aprova essas duas permissões, no PR próprio?", answered "2. Aprovo"): the permissions of the new treatment tables.
GRANT SELECT,INSERT ON TABLE treatment.model TO hub_company;
GRANT SELECT,DELETE ON TABLE treatment.model TO hub_operator;
GRANT UPDATE(description) ON TABLE treatment.model TO hub_company;
GRANT SELECT,INSERT ON TABLE treatment.model_run TO hub_company;
GRANT SELECT,INSERT ON TABLE treatment.run TO hub_company;
GRANT SELECT,DELETE ON TABLE treatment.run TO hub_operator;
GRANT UPDATE(state) ON TABLE treatment.run TO hub_company;
GRANT UPDATE(pending) ON TABLE treatment.run TO hub_company;
GRANT UPDATE(failure) ON TABLE treatment.run TO hub_company;
GRANT UPDATE(stopped_by) ON TABLE treatment.run TO hub_company;
GRANT UPDATE(attempt) ON TABLE treatment.run TO hub_company;
GRANT UPDATE(task) ON TABLE treatment.run TO hub_company;
GRANT UPDATE(ended_at) ON TABLE treatment.run TO hub_company;
GRANT SELECT,INSERT ON TABLE treatment.version TO hub_company;
GRANT UPDATE(approved_by) ON TABLE treatment.version TO hub_company;
GRANT UPDATE(approved_at) ON TABLE treatment.version TO hub_company;
-- Step 12, founder 2026-10-19 ("1. A", decision 0010): Mastra's database, the same dump of its
-- objects, open to Mastra's login alone, which creates its tables there at start.
ALTER DATABASE mastra_database OWNER TO test_owner;
REVOKE CONNECT,TEMPORARY ON DATABASE mastra_database FROM PUBLIC;
GRANT TEMPORARY ON DATABASE mastra_database TO PUBLIC;
GRANT CREATE,CONNECT ON DATABASE mastra_database TO mastra_runtime;
CREATE ROLE hub_administrators;
ALTER ROLE hub_administrators WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_agent_companies;
ALTER ROLE hub_agent_companies WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_app_companies;
ALTER ROLE hub_app_companies WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
CREATE ROLE hub_app_people;
ALTER ROLE hub_app_people WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
-- Step 5: the scope roles cannot log in, own nothing and pass no row policy.
CREATE ROLE hub_company;
ALTER ROLE hub_company WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
CREATE ROLE hub_connection_seals;
ALTER ROLE hub_connection_seals WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_hosts;
ALTER ROLE hub_hosts WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_invitation;
ALTER ROLE hub_invitation WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_links;
ALTER ROLE hub_links WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
-- Step 11: the owner of builder.sealed_of and builder.companies_with_seals.
CREATE ROLE hub_model_seals;
ALTER ROLE hub_model_seals WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_operator;
ALTER ROLE hub_operator WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_person;
ALTER ROLE hub_person WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB NOLOGIN NOREPLICATION NOBYPASSRLS;
CREATE ROLE hub_runtime;
ALTER ROLE hub_runtime WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB LOGIN NOREPLICATION NOBYPASSRLS;
-- Step 12: Mastra's login, which enters only Mastra's database.
CREATE ROLE mastra_runtime;
ALTER ROLE mastra_runtime WITH NOSUPERUSER NOINHERIT NOCREATEROLE NOCREATEDB LOGIN NOREPLICATION NOBYPASSRLS;
ALTER ROLE hub_runtime SET statement_timeout TO '10s';
ALTER ROLE hub_runtime SET idle_in_transaction_session_timeout TO '10s';
ALTER ROLE mastra_runtime SET statement_timeout TO '10s';
ALTER ROLE mastra_runtime SET idle_in_transaction_session_timeout TO '10s';
GRANT hub_administrators TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_agent_companies TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_app_companies TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
-- Step 18 (D11, founder 2026-10-28, "aPROVO PAGINA"): who uses an app and the Projects of one person.
GRANT hub_app_people TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
-- The Hub's login switches to a scope role for one transaction and inherits nothing from it.
GRANT hub_company TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_company TO hub_runtime WITH INHERIT FALSE GRANTED BY test_owner;
-- Step 19 (D11, founder 2026-10-29, "Aprovado"): the connections of a company, the role that reads their seals and what each role may do with them.
GRANT hub_connection_seals TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_hosts TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_invitation TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_invitation TO hub_runtime WITH INHERIT FALSE GRANTED BY test_owner;
GRANT hub_links TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_model_seals TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_operator TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_operator TO hub_runtime WITH INHERIT FALSE GRANTED BY test_owner;
GRANT hub_person TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT hub_person TO hub_runtime WITH INHERIT FALSE GRANTED BY test_owner;
-- PostgreSQL grants the role that creates hub_runtime (the migration owner) the right to administer it. Neon does the same.
GRANT hub_runtime TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
GRANT mastra_runtime TO test_owner WITH ADMIN OPTION, INHERIT FALSE, SET FALSE GRANTED BY test_superuser;
