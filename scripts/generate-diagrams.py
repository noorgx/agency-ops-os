"""Writes docs/diagrams/architecture.drawio (9 pages). Run: python scripts/generate-diagrams.py
Export: draw.io -x -f png -p <page> -o docs/diagrams/<n>.png docs/diagrams/architecture.drawio
"""
import pathlib
from xml.sax.saxutils import escape

OUT = pathlib.Path(__file__).resolve().parent.parent / "docs" / "diagrams" / "architecture.drawio"

# One color meaning on every page
OURS = "#D9480F"      # built in this repo
SAAS = "#1C7ED6"      # outside SaaS (Airtable, Notion, Stripe, Google, Softr)
DATA = "#2B8A3E"      # data stores and queues
INFRA = "#495057"     # hosting, CI, network
GREY = "#868E96"
FILL = {OURS: "#FFF4E6", SAAS: "#E7F5FF", DATA: "#EBFBEE", INFRA: "#F1F3F5"}


class Page:
    def __init__(self, key, name, w=1500, h=900):
        self.key, self.name, self.w, self.h = key, name, w, h
        self.cells, self.n = [], 1

    def id(self):
        self.n += 1
        return f"{self.key}{self.n}"

    def add(self, style, value="", x=0, y=0, w=120, h=60, parent="1", edge=False, src=None, tgt=None, points=None):
        cid = self.id()
        a = f'id="{cid}" value="{escape(value, {chr(34): "&quot;"})}" style="{style}" parent="{parent}"'
        if edge:
            a += ' edge="1"' + (f' source="{src}"' if src else "") + (f' target="{tgt}"' if tgt else "")
            pts = ""
            if points:
                pts = '<Array as="points">' + "".join(f'<mxPoint x="{px}" y="{py}"/>' for px, py in points) + "</Array>"
            geo = f'<mxGeometry relative="1" as="geometry">{pts}</mxGeometry>'
        else:
            a += ' vertex="1"'
            geo = f'<mxGeometry x="{x}" y="{y}" width="{w}" height="{h}" as="geometry"/>'
        self.cells.append(f"<mxCell {a}>{geo}</mxCell>")
        return cid

    def title(self, text, sub=""):
        self.add("text;html=1;fontSize=20;fontStyle=1;align=left;verticalAlign=middle;", text, 40, 16, 900, 32)
        if sub:
            self.add("text;html=1;fontSize=12;fontColor=#495057;align=left;verticalAlign=middle;", sub, 40, 46, 1100, 22)

    def icon(self, shape, label, x, y, color, w=54, h=54):
        return self.add(f"shape={shape};html=1;fillColor={color};strokeColor=none;verticalLabelPosition=bottom;"
                        "verticalAlign=top;align=center;fontSize=11;whiteSpace=wrap;labelWidth=130;", label, x, y, w, h)

    def box(self, label, x, y, w, h, color, bold=False, size=12):
        return self.add(f"rounded=1;arcSize=8;html=1;whiteSpace=wrap;fillColor={FILL.get(color, '#FFFFFF')};strokeColor={color};"
                        f"strokeWidth=1.5;fontSize={size};{'fontStyle=1;' if bold else ''}", label, x, y, w, h)

    def db(self, label, x, y, w=110, h=70, color=DATA):
        return self.add(f"shape=cylinder3;boundedLbl=1;backgroundOutline=1;size=10;html=1;whiteSpace=wrap;fillColor={FILL[color]};"
                        f"strokeColor={color};strokeWidth=1.5;fontSize=11;", label, x, y, w, h)

    def queue(self, label, x, y, w=120, h=44):
        return self.add(f"shape=mxgraph.basic.layered_rect;dx=8;html=1;whiteSpace=wrap;fillColor={FILL[DATA]};strokeColor={DATA};"
                        "strokeWidth=1.5;fontSize=11;", label, x, y, w, h)

    def group(self, label, x, y, w, h, color, dashed=True):
        return self.add(f"rounded=1;arcSize=3;html=1;fillColor=none;{'dashed=1;' if dashed else ''}strokeColor={color};strokeWidth=2;"
                        f"verticalAlign=top;align=left;spacingLeft=10;spacingTop=4;fontStyle=1;fontColor={color};fontSize=12;", label, x, y, w, h)

    def person(self, label, x, y):
        return self.add("shape=umlActor;verticalLabelPosition=bottom;verticalAlign=top;html=1;outlineConnect=0;fontSize=12;"
                        "strokeColor=#343A40;fillColor=#FFFFFF;", label, x, y, 30, 56)

    def arrow(self, s, t, label="", color=GREY, dashed=False, points=None, both=False):
        return self.add(f"edgeStyle=orthogonalEdgeStyle;rounded=1;html=1;endArrow=block;endFill=1;strokeColor={color};strokeWidth=1.5;"
                        f"fontSize=10;labelBackgroundColor=#FFFFFF;{'dashed=1;' if dashed else ''}{'startArrow=block;startFill=1;' if both else ''}",
                        label, edge=True, src=s, tgt=t, points=points)

    def text(self, label, x, y, w=300, h=24, size=11, bold=False, color="#212529", align="left"):
        return self.add(f"text;html=1;whiteSpace=wrap;align={align};verticalAlign=middle;fontSize={size};fontColor={color};"
                        f"{'fontStyle=1;' if bold else ''}", label, x, y, w, h)

    def legend(self, x, y):
        self.text("Legend", x, y, 120, 20, 12, True)
        for i, (c, t) in enumerate([(OURS, "Built in this repo"), (SAAS, "Outside SaaS"), (DATA, "Data store / queue"), (INFRA, "Hosting / CI")]):
            self.add(f"rounded=1;html=1;fillColor={FILL[c]};strokeColor={c};strokeWidth=1.5;", "", x, y + 26 + i * 22, 16, 14)
            self.text(t, x + 24, y + 21 + i * 22, 170, 22, 11)

    def xml(self):
        body = '<mxCell id="0"/><mxCell id="1" parent="0"/>' + "".join(self.cells)
        return (f'<diagram id="{self.key}" name="{escape(self.name)}"><mxGraphModel dx="{self.w}" dy="{self.h}" grid="1" gridSize="10" '
                f'guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="1" pageScale="1" pageWidth="{self.w}" '
                f'pageHeight="{self.h}" math="0" shadow="0"><root>{body}</root></mxGraphModel></diagram>')


pages = []

# ---------- 1. System context ----------
p = Page("ctx", "1 System context", 1400, 760)
p.title("System context (C4 level 1)", "Who uses Agency Ops OS and which outside systems it talks to")
staff = p.person("Account manager", 100, 230)
admin = p.person("Ops admin", 655, 90)
client = p.person("Client", 1250, 320)
sys_ = p.box("<b>Agency Ops OS</b><br>Onboarding, time to invoice,<br>weekly reports, client portal", 520, 280, 300, 110, OURS, size=13)
at = p.box("<b>Airtable</b><br>clients, projects, time, invoices", 260, 560, 210, 60, SAAS)
no = p.box("<b>Notion</b><br>client workspace pages", 570, 560, 200, 60, SAAS)
st = p.box("<b>Stripe</b><br>customers, invoices, payments", 870, 560, 210, 60, SAAS)
go = p.box("<b>Google Workspace</b><br>Sheets, Gmail", 920, 140, 200, 60, SAAS)
so = p.box("<b>Softr</b><br>client portal on Airtable", 1000, 305, 170, 60, SAAS)
p.arrow(staff, sys_, "fills intake, reads reports")
p.arrow(staff, at, "logs time, edits projects", points=[(115, 590)])
p.arrow(admin, sys_, "runs, monitors (Grafana)")
p.arrow(sys_, at, "REST, 5 req/s", points=[(560, 470), (365, 470)])
p.arrow(sys_, no, "REST")
p.arrow(sys_, st, "REST + signed webhooks", both=True, points=[(780, 470), (975, 470)])
p.arrow(sys_, go, "Apps Script, Gmail", points=[(780, 170)])
p.arrow(so, at, "reads", dashed=True, points=[(1085, 680), (365, 680)])
p.arrow(client, so, "logs in (magic link)")
p.arrow(go, client, "weekly PDF report", points=[(1265, 170)])
p.legend(60, 640)
pages.append(p)

# ---------- 2. Containers ----------
p = Page("con", "2 Containers", 1500, 860)
p.title("Containers (C4 level 2)", "Every arrow: protocol and port. Numbers: main path of the monthly invoice run")
p.group("Agency Ops OS (docker compose)", 280, 90, 840, 580, OURS)
n8n = p.box("<b>n8n 2.x</b><br>triggers, schedules,<br>emails, DLQ alert", 320, 140, 180, 80, OURS)
api = p.box("<b>Ops API</b><br>Node 22, Fastify 5<br>OpenAPI 3.1, RFC 9457", 600, 140, 200, 80, OURS)
qs = p.queue("pg-boss queues (+ .dlq)", 615, 270, 170, 44)
wk = p.box("<b>Ops worker x2</b><br>pg-boss handlers", 600, 360, 200, 70, OURS)
cache = p.box("<b>Read cache</b><br>LRU, TTL 60 s / 5 min<br>stampede guard", 900, 355, 190, 80, DATA)
pgdb = p.db("<b>Postgres 17</b><br>inbox, audit, pgboss", 610, 520, 180, 80)
n8ndb = p.db("<b>Postgres</b><br>n8n db", 330, 520, 160, 80)
prom = p.box("<b>Prometheus + Grafana</b><br>/metrics, alerts", 320, 340, 180, 70, INFRA)
gas = p.box("<b>Apps Script</b> web app<br>Sheets, PDF, Gmail", 1180, 145, 180, 70, SAAS)
at = p.box("<b>Airtable</b> API", 1190, 370, 160, 50, SAAS)
no = p.box("<b>Notion</b> API", 1190, 470, 160, 50, SAAS)
st = p.box("<b>Stripe</b> API", 1190, 570, 160, 50, SAAS)
so = p.box("<b>Softr</b> portal", 1190, 700, 160, 50, SAAS)
caddy = p.box("<b>Caddy</b> TLS :443", 40, 160, 150, 50, INFRA)
stripe_wh = p.box("Stripe webhooks", 40, 300, 150, 44, SAAS)
p.arrow(stripe_wh, caddy, "HTTPS", SAAS)
p.arrow(caddy, api, "", INFRA, points=[(230, 185), (230, 250), (640, 250)])
p.arrow(n8n, api, "1. POST /v1/invoice-runs<br>HTTP :8080, Bearer key", OURS)
p.arrow(api, qs, "2. send", DATA, points=[(720, 250)])
p.arrow(qs, wk, "3. fetch, retry x5", DATA)
p.arrow(wk, cache, "4. reads", DATA)
p.arrow(cache, at, "5. REST :443", SAAS)
p.arrow(wk, no, "REST :443", SAAS, points=[(860, 415), (860, 495)])
p.arrow(wk, st, "6. idempotent create :443", SAAS, points=[(840, 425), (840, 595)])
p.arrow(wk, pgdb, "inbox, audit<br>TCP :5432", DATA)
p.arrow(n8n, n8ndb, "TCP :5432", DATA, points=[(300, 200), (300, 560)])
p.arrow(prom, api, "scrape /metrics", INFRA, dashed=True, points=[(560, 375), (560, 200)])
p.arrow(n8n, gas, "POST report JSON :443", SAAS, points=[(410, 115), (1270, 115)])
p.arrow(gas, api, "GET /v1/reports/utilization (reporter key)", SAAS, dashed=True)
p.arrow(so, at, "reads", SAAS, dashed=True, points=[(1400, 725), (1400, 395)])
p.legend(40, 690)
pages.append(p)

# ---------- 3. Deployment ----------
p = Page("dep", "3 Deployment", 1500, 860)
p.title("Cloud / deployment", "Hetzner Cloud, one VM, Terraform in deploy/terraform. About 5 EUR a month plus SaaS plans")
p.group("GitHub", 40, 100, 280, 300, INFRA)
gh = p.icon("mxgraph.azure.github_code", "Private repo", 80, 150, INFRA)
ci = p.icon("mxgraph.azure.automation", "Actions: lint, tests,<br>Testcontainers, n8n import,<br>Trivy, terraform validate", 200, 150, INFRA)
tf = p.icon("mxgraph.azure.code_file", "terraform apply", 80, 290, INFRA)
p.group("Hetzner Cloud, nbg1", 380, 100, 760, 620, INFRA)
fw = p.box("<b>Firewall</b><br>443, 80 from anywhere<br>22 from admin /32 only", 410, 150, 190, 70, INFRA)
p.group("VM cx22: 2 vCPU, 4 GB, Ubuntu 24.04, backups on", 420, 260, 690, 430, INFRA, dashed=False)
cad = p.box("Caddy :443<br>auto TLS", 450, 310, 130, 50, INFRA)
apic = p.box("api :8080", 640, 300, 120, 40, OURS)
wk1 = p.box("worker", 640, 360, 120, 34, OURS)
wk2 = p.box("worker", 640, 404, 120, 34, OURS)
n8nc = p.box("n8n :5678", 450, 420, 130, 40, OURS)
pgc = p.db("postgres :5432<br>(localhost only)", 820, 330, 130, 80)
vol = p.icon("mxgraph.azure.storage", "Volume 20 GB", 990, 340, DATA)
promc = p.box("prometheus :9090", 640, 500, 140, 36, INFRA)
graf = p.box("grafana :3000<br>(SSH tunnel)", 820, 500, 130, 44, INFRA)
p.text("All ports bind to 127.0.0.1 except Caddy. Postgres never leaves the VM.", 450, 640, 600, 30, 11)
saas = p.box("Airtable, Notion, Stripe,<br>Google, Softr", 1210, 380, 200, 60, SAAS)
user = p.icon("mxgraph.azure.user", "Staff, clients,<br>Stripe webhooks", 1240, 170, GREY, 40, 46)
p.arrow(gh, ci, "push / PR", INFRA)
p.arrow(tf, fw, "creates", INFRA, points=[(108, 440), (360, 440), (360, 185)])
p.arrow(user, fw, "HTTPS", GREY, points=[(1260, 130), (505, 130)])
p.arrow(fw, cad, "", INFRA)
p.arrow(cad, apic, "", INFRA)
p.arrow(cad, n8nc, "", INFRA)
p.arrow(apic, pgc, "", DATA)
p.arrow(wk1, pgc, "", DATA)
p.arrow(pgc, vol, "", DATA)
p.arrow(promc, apic, "scrape", INFRA, dashed=True, points=[(620, 518), (620, 320)])
p.arrow(graf, promc, "", INFRA)
p.arrow(wk2, saas, "HTTPS out", SAAS, points=[(800, 421), (800, 600), (1310, 600)])
p.legend(40, 720)
pages.append(p)

# ---------- 4. Data flow ----------
p = Page("flow", "4 Data flow", 1500, 820)
p.title("Data flow", "Three flows: invoicing (orange), payment webhook (blue), weekly report (green)")
at = p.db("<b>Airtable</b><br>Time Entries, Projects,<br>Clients, Invoices", 120, 330, 170, 100, SAAS)
cache = p.box("<b>Read cache</b><br>clients, projects, team: 60 s<br>reports: 5 min, ETag", 400, 330, 200, 80, DATA)
q = p.queue("invoice.client", 700, 160, 150, 44)
q2 = p.queue("stripe.event", 700, 520, 150, 44)
dlq = p.queue("*.dlq (after 5 tries)", 960, 400, 170, 44)
wk = p.box("<b>Worker</b>", 700, 330, 150, 60, OURS)
st = p.box("<b>Stripe</b>", 1200, 160, 140, 50, SAAS)
inbox = p.db("inbox_events<br>(source, event_id) PK", 1180, 500, 170, 80)
api = p.box("<b>Ops API</b>", 960, 520, 150, 50, OURS)
n8n = p.box("<b>n8n</b> schedules", 420, 160, 170, 50, OURS)
gas = p.box("<b>Apps Script</b><br>sheet tab, PDF", 420, 620, 170, 60, SAAS)
mail = p.icon("mxgraph.azure.cloud", "Gmail to client", 700, 630, SAAS, 60, 40)
p.arrow(n8n, q, "1. monthly run, one job per client", OURS)
p.arrow(q, wk, "2", OURS)
p.arrow(wk, cache, "3. read entries + projects", OURS)
p.arrow(cache, at, "miss: paged REST", OURS)
p.arrow(wk, st, "4. invoice + items<br>Idempotency-Key", OURS, points=[(900, 345), (900, 250), (1270, 250)])
p.arrow(wk, at, "5. link entries, state draft", OURS, points=[(775, 460), (205, 460)])
p.arrow(wk, dlq, "fail x5", "#C92A2A", dashed=True, points=[(820, 422)])
p.arrow(st, api, "a. invoice.paid (signed)", SAAS, points=[(1270, 470), (1035, 470)])
p.arrow(api, inbox, "b. insert once", SAAS)
p.arrow(api, q2, "c. enqueue if new", SAAS)
p.arrow(q2, wk, "d", SAAS, points=[(740, 470), (740, 390)])
p.arrow(n8n, cache, "i. weekly: GET report", DATA, dashed=True, points=[(505, 280), (470, 280)])
p.arrow(cache, gas, "ii. report JSON via n8n", DATA, points=[(500, 560)])
p.arrow(gas, mail, "iii. PDF", DATA)
p.legend(1180, 640)
pages.append(p)

# ---------- 5. Sequence ----------
p = Page("seq", "5 Sequence: invoice run", 1500, 980)
p.title("Sequence: monthly invoice run, with failure path", "Stripe reply lost on the first try; retry finds the invoice by key; repeated failure goes to the DLQ")
names = [("n8n", OURS), ("Ops API", OURS), ("pg-boss", DATA), ("Worker", OURS), ("Airtable", SAAS), ("Stripe", SAAS)]
for i, (n, c) in enumerate(names):
    p.add(f"shape=umlLifeline;perimeter=lifelinePerimeter;whiteSpace=wrap;html=1;container=1;collapsible=0;recursiveResize=0;"
          f"outlineConnect=0;size=40;fillColor={FILL[c]};strokeColor={c};fontStyle=1;fontSize=12;", n, 70 + i * 230, 80, 150, 860)


def m(a, b, y, label, ret=False, color="#212529"):
    xa, xb = 145 + a * 230, 145 + b * 230
    style = ("html=1;verticalAlign=bottom;endArrow=open;dashed=1;fontSize=11;strokeColor=#868E96;" if ret
             else f"html=1;verticalAlign=bottom;endArrow=block;endFill=1;fontSize=11;strokeWidth=1.2;strokeColor={color};")
    if a == b:
        p.cells.append(f'<mxCell id="{p.id()}" value="{escape(label)}" style="{style}curved=0;rounded=0;" edge="1" parent="1">'
                       f'<mxGeometry relative="1" as="geometry"><mxPoint x="{xa}" y="{y}" as="sourcePoint"/>'
                       f'<mxPoint x="{xa}" y="{y + 18}" as="targetPoint"/><Array as="points"><mxPoint x="{xa + 40}" y="{y}"/>'
                       f'<mxPoint x="{xa + 40}" y="{y + 18}"/></Array></mxGeometry></mxCell>')
        return
    p.cells.append(f'<mxCell id="{p.id()}" value="{escape(label)}" style="{style}" edge="1" parent="1"><mxGeometry relative="1" as="geometry">'
                   f'<mxPoint x="{xa}" y="{y}" as="sourcePoint"/><mxPoint x="{xb}" y="{y}" as="targetPoint"/></mxGeometry></mxCell>')


m(0, 1, 150, "1. POST /v1/invoice-runs {period}")
m(1, 4, 180, "2. list active clients (cached)")
m(1, 2, 210, "3. send invoice.client x N, singletonKey = invoice key")
m(1, 0, 240, "202 {queued, skipped}", ret=True)
m(2, 3, 280, "4. job")
m(3, 4, 310, "5. find invoice by key: none; read entries (paged)")
m(3, 4, 340, "6. create row, state creating")
m(3, 5, 370, "7. search metadata.invoice_key: none")
m(3, 5, 400, "8. create invoice, Idempotency-Key = key")
p.add("shape=umlFrame;whiteSpace=wrap;html=1;width=110;height=24;strokeColor=#C92A2A;fontStyle=1;fontColor=#C92A2A;", "failure path", 60, 420, 1400, 250)
m(5, 3, 450, "timeout after 10 s (invoice was made)", ret=True)
m(3, 2, 480, "9. throw: job to retry, backoff 5 s x 2^n + jitter", color="#C92A2A")
m(2, 3, 520, "10. retry")
m(3, 4, 550, "11. row exists, state creating: continue")
m(3, 5, 580, "12. search metadata.invoice_key: found in_123")
p.text("No second invoice: the key finds it (or Stripe replays the first reply within 24 h)", 760, 600, 600, 24, 11, color="#C92A2A")
p.text("After 5 failed tries: job moves to invoice.client.dlq, n8n hourly alert emails ops", 760, 630, 600, 24, 11, color="#C92A2A")
m(3, 4, 700, "13. link entries to invoice (10 per PATCH, 5 req/s)")
m(3, 4, 730, "14. state draft, Stripe id, total")
m(3, 3, 760, "15. audit_log insert")
m(3, 2, 800, "16. complete job")
pages.append(p)

# ---------- 6. Use case ----------
p = Page("uc", "6 Use cases", 1400, 820)
p.title("Use cases", "Actors and what each can do")
p.group("Agency Ops OS", 380, 80, 620, 700, OURS, dashed=False)
uc = lambda t, x, y: p.add("ellipse;whiteSpace=wrap;html=1;fillColor=#FFF4E6;strokeColor=#D9480F;fontSize=11;", t, x, y, 220, 50)
am = p.person("Account manager", 140, 160)
ad = p.person("Ops admin", 140, 520)
cl = p.person("Client", 1180, 200)
sc = p.person("Scheduler (n8n)", 1180, 470)
stp = p.person("Stripe", 1180, 650)
u = {k: uc(t, x, y) for k, t, x, y in [
    ("intake", "Onboard a client", 420, 110), ("time", "Log time (Airtable)", 420, 190),
    ("report", "Send weekly report", 720, 430), ("util", "See team utilization", 420, 270),
    ("inv", "Run monthly invoicing", 720, 510), ("portal", "View projects and invoices", 720, 110),
    ("pay", "Pay invoice (Stripe page)", 720, 190), ("wh", "Record payment status", 720, 650),
    ("dlq", "Handle dead letters", 420, 560), ("mon", "Watch dashboards and alerts", 420, 640),
    ("schema", "Apply Airtable schema", 420, 480), ("keys", "Rotate API keys", 420, 400)]}
line = lambda src, tgt: p.add("endArrow=none;html=1;strokeColor=#868E96;strokeWidth=1.2;", "", edge=True, src=src, tgt=tgt)
for k in ("intake", "time", "util"):
    line(am, u[k])
for k in ("dlq", "mon", "schema", "keys"):
    line(ad, u[k])
for k in ("portal", "pay"):
    line(cl, u[k])
for k in ("report", "inv"):
    line(sc, u[k])
line(stp, u["wh"])
pages.append(p)

# ---------- 7. Modules / classes ----------
p = Page("mod", "7 Modules and classes", 1500, 900)
p.title("Modules and classes (C4 level 4)", "Hexagonal: domain has no framework imports (ESLint rule); use cases depend on ports; adapters implement them")


def cls(title, members, x, y, color, w=230):
    h = 30 + 18 * len(members)
    c = p.add(f"swimlane;fontStyle=1;childLayout=stackLayout;horizontal=1;startSize=26;fillColor={FILL[color]};strokeColor={color};"
              "horizontalStack=0;resizeParent=1;collapsible=0;html=1;fontSize=12;", title, x, y, w, h)
    p.add("text;html=1;align=left;verticalAlign=top;spacingLeft=6;fontSize=10;whiteSpace=wrap;", "<br>".join(members), 0, 26, w, h - 26, parent=c)
    return c


dom = p.group("domain/ (pure)", 40, 90, 520, 380, OURS)
d1 = cls("invoicing", ["invoiceKey(clientId, period)", "buildInvoiceDraft(client, period, entries)", "InvoiceDraft, InvoiceLine"], 60, 130, OURS)
d2 = cls("invoice-state", ["transition(state, event)", "eventFromStripe(type)", "creating | draft | open | paid | void"], 310, 130, OURS)
d3 = cls("money / time", ["amountForMinutes(rate, min)", "roundMinutes(min, inc, mode)", "integers only, no floats"], 60, 290, OURS)
d4 = cls("reporting / onboarding", ["buildWeeklyReport(...)", "buildUtilization(...)", "normalizeIntake(intake)"], 310, 290, OURS)
p.group("app/ (use cases + ports)", 620, 90, 840, 380, OURS)
a1 = cls("use cases", ["onboardClient (saga)", "startInvoiceRun, invoiceClient", "acceptStripeEvent, applyStripeEvent", "weeklyReport, utilization"], 640, 130, OURS, 250)
portg = p.group("ports (interfaces)", 920, 110, 520, 260, OURS)
for i, name in enumerate(["ClientsRepo", "ProjectsRepo", "TimeEntriesRepo", "InvoicesRepo", "BillingPort", "WorkspacePort", "Inbox / AuditLog", "JobQueue"]):
    p.add("rounded=0;html=1;whiteSpace=wrap;fillColor=#FFFFFF;strokeColor=#D9480F;dashed=1;fontSize=11;",
          f"«interface»<br><b>{name}</b>", 940 + (i // 4) * 250, 140 + (i % 4) * 56, 220, 46)
p.arrow(a1, dom, "uses (pure functions)", GREY, points=[(700, 420)])
p.arrow(a1, portg, "depends on", GREY)
adg = p.group("adapters/ (implement the ports)", 40, 520, 1100, 330, DATA)
ad = [("AirtableClients, Projects, Team,<br>TimeEntries, Invoices<br><i>ClientsRepo ... InvoicesRepo</i>", 60, 570),
      ("AirtableClient<br>throttle 5/s, retry, breaker,<br>bulkhead (fast 503)", 60, 700),
      ("StripeBilling<br>idempotency keys<br><i>BillingPort</i>", 360, 570), ("NotionWorkspace<br>data_source_id<br><i>WorkspacePort</i>", 360, 700),
      ("PgInbox, PgAuditLog<br>migrate()<br><i>Inbox / AuditLog</i>", 640, 570), ("BossQueue + work()<br>retry, DLQ, poison<br><i>JobQueue</i>", 640, 700),
      ("ReadCache, CachedTimeEntries<br>LRU + fetchMethod", 900, 570)]
for label, x, y in ad:
    p.box(label, x, y, 220, 70, DATA, size=11)
p.add("endArrow=block;endFill=0;dashed=1;html=1;strokeColor=#2B8A3E;strokeWidth=2;edgeStyle=orthogonalEdgeStyle;fontSize=11;labelBackgroundColor=#FFFFFF;",
      "implements", edge=True, src=adg, tgt=portg, points=[(1180, 520), (1180, 400)])
p.group("http/", 1180, 520, 280, 330, INFRA)
p.box("buildServer()<br>auth roles, rate limit,<br>problem+json, ETag", 1200, 570, 240, 70, INFRA, size=11)
p.box("dto.ts (zod)<br>= openapi.yaml", 1200, 670, 240, 50, INFRA, size=11)
p.box("container.ts<br>composition root (DI)", 1200, 750, 240, 50, INFRA, size=11)
pages.append(p)

# ---------- 8. ERD ----------
p = Page("erd", "8 ERD", 1500, 900)
p.title("ERD", "Airtable base (schema/airtable-base.json) and Postgres tables (migrations/)")


def table(title, fields, x, y, color, w=250):
    rh = 22
    t = p.add(f"shape=table;startSize=28;container=1;collapsible=0;childLayout=tableLayout;fixedRows=1;rowLines=1;fontStyle=1;align=center;"
              f"resizeLast=1;html=1;strokeColor={color};fillColor={color};fontColor=#FFFFFF;fontSize=12;", title, x, y, w, 28 + rh * len(fields))
    for i, (k, v) in enumerate(fields):
        r = p.add("shape=tableRow;horizontal=0;startSize=0;swimlaneHead=0;swimlaneBody=0;fillColor=#FFFFFF;collapsible=0;dropTarget=0;"
                  "points=[[0,0.5],[1,0.5]];portConstraint=eastwest;top=0;left=0;right=0;bottom=0;html=1;", "", 0, 28 + i * rh, w, rh, parent=t)
        p.add("shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;align=left;spacingLeft=6;html=1;fontSize=10;",
              k, 0, 0, w * 0.52, rh, parent=r)
        p.add("shape=partialRectangle;connectable=0;fillColor=none;top=0;left=0;bottom=0;right=0;align=left;spacingLeft=6;html=1;fontSize=10;fontColor=#868E96;",
              v, w * 0.52, 0, w * 0.48, rh, parent=r)
    return t


p.group("Airtable base", 30, 80, 1060, 790, SAAS)
cl = table("Clients", [("id", "PK rec..."), ("Name", "text"), ("Email", "email, unique by rule"), ("Currency", "ISO 4217"),
                       ("Hourly Rate", "number"), ("Status", "select"), ("Stripe Customer ID", "text"), ("Notion Page", "url")], 60, 130, SAAS)
pr = table("Projects", [("id", "PK"), ("Name", "text"), ("Client", "FK link"), ("Budget Hours", "number"), ("Hourly Rate", "override"), ("Status", "select")], 420, 130, SAAS)
tm = table("Team", [("id", "PK"), ("Name", "text"), ("Email", "email"), ("Weekly Capacity Hours", "number")], 800, 130, SAAS, 260)
te = table("Time Entries", [("id", "PK"), ("Project", "FK link"), ("Person", "FK link"), ("Date", "date"), ("Hours", "number"),
                            ("Billable", "checkbox"), ("Invoice", "FK link, set = billed")], 420, 420, SAAS)
iv = table("Invoices", [("id", "PK"), ("Invoice Key", "unique by rule"), ("Client", "FK link"), ("Period Start / End", "date"),
                        ("State", "select"), ("Total", "number"), ("Stripe Invoice ID", "text"), ("Hosted URL", "url")], 60, 480, SAAS)
tk = table("Tasks", [("id", "PK"), ("Name", "text"), ("Project", "FK link"), ("Assignee", "FK link"), ("Due", "date"), ("Status", "select")], 800, 420, SAAS, 260)
er = "edgeStyle=entityRelationEdgeStyle;html=1;strokeColor=#495057;strokeWidth=1.2;fontSize=10;"
p.add(er + "startArrow=ERmandOne;endArrow=ERzeroToMany;", "", edge=True, src=cl, tgt=pr)
p.add(er + "startArrow=ERmandOne;endArrow=ERzeroToMany;", "", edge=True, src=pr, tgt=te)
p.add(er + "startArrow=ERzeroToOne;endArrow=ERzeroToMany;", "", edge=True, src=tm, tgt=te)
p.add(er + "startArrow=ERmandOne;endArrow=ERzeroToMany;", "", edge=True, src=cl, tgt=iv)
p.add(er + "startArrow=ERzeroToOne;endArrow=ERzeroToMany;", "", edge=True, src=iv, tgt=te)
p.add(er + "startArrow=ERmandOne;endArrow=ERzeroToMany;", "", edge=True, src=pr, tgt=tk)
p.group("Postgres (ops db)", 1120, 80, 350, 790, DATA)
table("inbox_events", [("source", "PK part"), ("event_id", "PK part"), ("received_at", "timestamptz, index")], 1150, 130, DATA, 290)
table("audit_log", [("id", "PK identity"), ("at", "timestamptz"), ("actor", "text"), ("action", "text"), ("entity, entity_id", "index"), ("data", "jsonb")], 1150, 300, DATA, 290)
table("schema_migrations", [("name", "PK"), ("applied_at", "timestamptz")], 1150, 520, DATA, 290)
table("pgboss.job (library)", [("id", "uuid"), ("name", "queue"), ("singleton_key", "unique per policy"), ("state", "created..failed"), ("retry_count", "int")], 1150, 640, DATA, 290)
pages.append(p)

# ---------- 9. State machine ----------
p = Page("st", "9 Invoice states", 1300, 700)
p.title("State machine: invoice", "src/domain/invoice-state.ts. A repeated event on the same state is a no-op (webhooks repeat)")
S = lambda t, x, y, final=False: p.add(f"rounded=1;arcSize=40;html=1;whiteSpace=wrap;fillColor={'#F1F3F5' if final else '#FFF4E6'};"
                                       f"strokeColor={'#495057' if final else '#D9480F'};strokeWidth={3 if final else 1.5};fontSize=12;fontStyle=1;", t, x, y, 140, 50)
start = p.add("ellipse;html=1;fillColor=#212529;strokeColor=none;", "", 60, 290, 24, 24)
cr = S("creating", 140, 277)
dr = S("draft", 380, 277)
op = S("open", 620, 277)
pd = S("paid", 900, 160, True)
vd = S("void", 900, 400, True)
uc_ = S("uncollectible", 620, 480)
t = lambda a, b, l, pts=None: p.arrow(a, b, l, "#495057", points=pts)
t(start, cr, "")
t(cr, dr, "created<br>(Stripe id saved)")
t(dr, op, "invoice.finalized")
t(op, pd, "invoice.paid", [(830, 290), (830, 198)])
t(dr, pd, "invoice.paid", [(450, 172), (880, 172)])
t(op, vd, "invoice.voided", [(830, 312), (830, 418)])
t(dr, vd, "invoice.voided", [(450, 425)])
t(op, uc_, "marked_uncollectible")
t(uc_, pd, "invoice.paid", [(1090, 505), (1090, 185)])
t(uc_, vd, "invoice.voided", [(970, 480)])
p.text("Not allowed (422 / logged): any move out of paid or void.", 140, 600, 600, 24, 11)
pages.append(p)

OUT.parent.mkdir(parents=True, exist_ok=True)
OUT.write_text('<mxfile host="drawio" type="device">' + "".join(pg.xml() for pg in pages) + "</mxfile>", encoding="utf-8")
print("wrote", OUT, len(pages), "pages")
