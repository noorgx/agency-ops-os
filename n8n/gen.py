"""Writes the n8n workflow JSON files. Edit here, run `python n8n/gen.py`, commit both."""
import json, pathlib, uuid

OUT = pathlib.Path(__file__).parent / "workflows"
API = "={{ $env.OPS_API_URL }}"
OPS_AUTH = {"httpHeaderAuth": {"id": "ops-api-key", "name": "Ops API key (automation)"}}

def node(name, type_, version, params, pos, creds=None, **extra):
    n = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, name)), "name": name, "type": type_, "typeVersion": version,
         "position": list(pos), "parameters": params}
    if creds: n["credentials"] = creds
    n.update(extra)
    return n

def http(name, method, path, pos, body=None, **extra):
    p = {"method": method, "url": API + path if path.startswith("/") else path,
         "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
         "options": {"timeout": 10000}}
    if body is not None:
        p.update({"sendBody": True, "specifyBody": "json", "jsonBody": body})
    return node(name, "n8n-nodes-base.httpRequest", 4.2, p, pos, OPS_AUTH,
                retryOnFail=True, maxTries=3, waitBetweenTries=2000, **extra)

def link(*names):
    c = {}
    for a, b in zip(names, names[1:]):
        c.setdefault(a, {"main": [[]]})["main"][0].append({"node": b, "type": "main", "index": 0})
    return c

def wf(file, name, nodes, connections, tags):
    data = {"name": name, "nodes": nodes, "connections": connections, "active": False,
            "settings": {"executionOrder": "v1", "timezone": "UTC", "errorWorkflow": ""},
            "tags": [{"name": t} for t in tags], "pinData": {}, "id": str(uuid.uuid5(uuid.NAMESPACE_URL, file))[:16]}
    (OUT / file).write_text(json.dumps(data, indent=2) + "\n", encoding="utf-8")

# 1. Onboarding: form -> API -> wait for job -> welcome email
form_fields = [
    {"fieldLabel": "Company name", "requiredField": True},
    {"fieldLabel": "Contact name", "requiredField": True},
    {"fieldLabel": "Email", "fieldType": "email", "requiredField": True},
    {"fieldLabel": "Currency", "fieldType": "dropdown", "fieldOptions": {"values": [{"option": "USD"}, {"option": "EUR"}, {"option": "GBP"}]}, "requiredField": True},
    {"fieldLabel": "Hourly rate", "fieldType": "number", "requiredField": True},
    {"fieldLabel": "Projects (one per line, name | budget hours)", "fieldType": "textarea", "requiredField": True},
]
to_intake = r"""const f = $input.first().json;
const projects = String(f['Projects (one per line, name | budget hours)'])
  .split('\n').map((l) => l.trim()).filter(Boolean)
  .map((l) => { const [name, hours] = l.split('|').map((s) => s.trim()); return hours ? { name, budgetHours: Number(hours) } : { name }; });
return [{ json: {
  companyName: f['Company name'], contactName: f['Contact name'], email: f['Email'],
  currency: f['Currency'], hourlyRate: Number(f['Hourly rate']), projects,
} }];"""
wf("01-client-onboarding.json", "Client onboarding", [
    node("Intake form", "n8n-nodes-base.formTrigger", 2.2, {"formTitle": "Start a project with us", "formFields": {"values": form_fields},
         "options": {"respondWithOptions": {"values": {"formSubmittedText": "Thanks. Your welcome email is on its way."}}}}, (0, 0), webhookId="client-intake"),
    node("Map to intake DTO", "n8n-nodes-base.code", 2, {"jsCode": to_intake}, (220, 0)),
    http("POST /v1/onboarding", "POST", "/v1/onboarding", (440, 0), body="={{ JSON.stringify($json) }}"),
    node("Wait 20s", "n8n-nodes-base.wait", 1.1, {"amount": 20}, (660, 0), webhookId="onboarding-wait"),
    http("GET job status", "GET", "={{ $env.OPS_API_URL }}/v1/jobs/onboarding.run/{{ $('POST /v1/onboarding').item.json.jobId }}", (880, 0)),
    node("Completed?", "n8n-nodes-base.if", 2.2, {"conditions": {"options": {"caseSensitive": True, "typeValidation": "strict"}, "combinator": "and",
         "conditions": [{"leftValue": "={{ $json.state }}", "rightValue": "completed", "operator": {"type": "string", "operation": "equals"}}]}}, (1100, 0)),
    node("Welcome email", "n8n-nodes-base.gmail", 2.1, {"sendTo": "={{ $('Map to intake DTO').item.json.email }}",
         "subject": "Welcome aboard, {{ $('Map to intake DTO').item.json.contactName }}",
         "emailType": "text", "message": "Your workspace is ready. We will book the kickoff call this week."}, (1320, -100),
         {"gmailOAuth2": {"id": "gmail", "name": "Gmail (agency)"}}),
    node("Retry later", "n8n-nodes-base.wait", 1.1, {"amount": 60}, (1320, 100), webhookId="onboarding-retry"),
], {**link("Intake form", "Map to intake DTO", "POST /v1/onboarding", "Wait 20s", "GET job status", "Completed?"),
    "Completed?": {"main": [[{"node": "Welcome email", "type": "main", "index": 0}], [{"node": "Retry later", "type": "main", "index": 0}]]},
    "Retry later": {"main": [[{"node": "GET job status", "type": "main", "index": 0}]]}}, ["onboarding"])

# 2. Monthly invoicing
prev_month = r"""const now = new Date();
const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));
const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0));
const iso = (d) => d.toISOString().slice(0, 10);
return [{ json: { periodStart: iso(start), periodEnd: iso(end) } }];"""
wf("02-monthly-invoicing.json", "Monthly invoicing", [
    node("1st of month 06:00 UTC", "n8n-nodes-base.scheduleTrigger", 1.2, {"rule": {"interval": [{"field": "cronExpression", "expression": "0 6 1 * *"}]}}, (0, 0)),
    node("Previous month", "n8n-nodes-base.code", 2, {"jsCode": prev_month}, (220, 0)),
    http("POST /v1/invoice-runs", "POST", "/v1/invoice-runs", (440, 0), body="={{ JSON.stringify($json) }}"),
], link("1st of month 06:00 UTC", "Previous month", "POST /v1/invoice-runs"), ["invoicing"])

# 3. Weekly client reports
last_monday = r"""const d = new Date();
d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) - 7);
return $input.all().map((i) => ({ json: { ...i.json, weekStart: d.toISOString().slice(0, 10) } }));"""
wf("03-weekly-client-reports.json", "Weekly client reports", [
    node("Monday 07:00 UTC", "n8n-nodes-base.scheduleTrigger", 1.2, {"rule": {"interval": [{"field": "cronExpression", "expression": "0 7 * * 1"}]}}, (0, 0)),
    node("Active clients", "n8n-nodes-base.airtable", 2.1, {"operation": "search", "base": {"__rl": True, "mode": "id", "value": "={{ $env.AIRTABLE_BASE_ID }}"},
         "table": {"__rl": True, "mode": "name", "value": "Clients"}, "filterByFormula": "{Status} = 'Active'", "options": {}}, (220, 0),
         {"airtableTokenApi": {"id": "airtable", "name": "Airtable PAT"}}),
    node("Last week", "n8n-nodes-base.code", 2, {"jsCode": last_monday}, (440, 0)),
    node("One client at a time", "n8n-nodes-base.splitInBatches", 3, {"batchSize": 1, "options": {}}, (660, 0)),
    http("GET weekly report", "GET", "={{ $env.OPS_API_URL }}/v1/reports/weekly?clientId={{ $json.id }}&weekStart={{ $json.weekStart }}", (880, 0)),
    node("Apps Script: sheet + PDF + email", "n8n-nodes-base.httpRequest", 4.2, {"method": "POST", "url": "={{ $env.APPS_SCRIPT_URL }}",
         "sendBody": True, "specifyBody": "json",
         "jsonBody": "={{ JSON.stringify({ token: $env.APPS_SCRIPT_TOKEN, sendTo: $('One client at a time').item.json.Email, report: $json }) }}",
         "options": {"timeout": 60000, "redirect": {"redirect": {"followRedirects": True}}}}, (1100, 0), retryOnFail=True, maxTries=3, waitBetweenTries=5000),
], {**link("Monday 07:00 UTC", "Active clients", "Last week", "One client at a time"),
    "One client at a time": {"main": [[], [{"node": "GET weekly report", "type": "main", "index": 0}]]},
    **link("GET weekly report", "Apps Script: sheet + PDF + email"),
    "Apps Script: sheet + PDF + email": {"main": [[{"node": "One client at a time", "type": "main", "index": 0}]]}}, ["reports"])

# 4. Dead-letter alert
dlq_sql = ("SELECT name, count(*)::int AS jobs FROM pgboss.job WHERE name LIKE '%.dlq' "
           "AND created_on > now() - interval '1 hour' GROUP BY name")
wf("04-dead-letter-alert.json", "Dead-letter alert", [
    node("Every hour", "n8n-nodes-base.scheduleTrigger", 1.2, {"rule": {"interval": [{"field": "hours", "hoursInterval": 1}]}}, (0, 0)),
    node("New dead letters", "n8n-nodes-base.postgres", 2.5, {"operation": "executeQuery", "query": dlq_sql, "options": {}}, (220, 0),
         {"postgres": {"id": "ops-db-readonly", "name": "Ops DB (read only)"}}, alwaysOutputData=False),
    node("Email ops", "n8n-nodes-base.gmail", 2.1, {"sendTo": "={{ $env.OPS_ALERT_EMAIL }}", "subject": "Dead-letter queue: {{ $json.name }} has {{ $json.jobs }} new jobs",
         "emailType": "text", "message": "Open the runbook: docs/runbook.md#dead-letter-queue"}, (440, 0),
         {"gmailOAuth2": {"id": "gmail", "name": "Gmail (agency)"}}),
], link("Every hour", "New dead letters", "Email ops"), ["ops"])
print("wrote", sorted(p.name for p in OUT.glob("*.json")))
