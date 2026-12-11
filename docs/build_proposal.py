"""Generate the StudioFlow proposal with ReportLab and DejaVu Sans fonts."""
from pathlib import Path
from xml.sax.saxutils import escape

from reportlab.lib.colors import HexColor, white
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parent
FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
for name, filename in [("Sans", "DejaVuSans.ttf"), ("SansBold", "DejaVuSans-Bold.ttf")]:
    pdfmetrics.registerFont(TTFont(name, str(FONT_DIR / filename)))

WIDTH, HEIGHT = A4
MARGIN = 45
CONTENT = WIDTH - 2 * MARGIN
INK = HexColor("#18203A")
MUTED = HexColor("#4E5873")
ACCENT = HexColor("#5039C8")
PALE = HexColor("#EFEBFF")
RULE = HexColor("#DBDFEC")
PAPER = HexColor("#F7F8FC")
TEAL = HexColor("#146145")
c = canvas.Canvas(str(ROOT / "studioflow-proposal.pdf"), pagesize=A4, pageCompression=1)
c.setTitle("StudioFlow · Intelligent Project Management & Delivery")
c.setAuthor("LeowBrandon")
c.setCreator("StudioFlow proposal generator")
c.setSubject("KABEL Creative Services project proposal and prototype")
y = HEIGHT - MARGIN
page = 0


def paragraph(text, x, top, width, size=10, leading=15, color=MUTED, bold=False):
    style = ParagraphStyle("p", fontName="SansBold" if bold else "Sans",
                           fontSize=size, leading=leading, textColor=color, splitLongWords=1)
    element = Paragraph(text, style)
    _, height = element.wrap(width, 1000)
    element.drawOn(c, x, top - height)
    return top - height


def text(value, gap=10):
    global y
    y = paragraph(value, MARGIN, y, CONTENT) - gap


def label(value, color=ACCENT):
    global y
    y = paragraph(value, MARGIN, y, CONTENT, 9, 13, color, True) - 8


def heading(value):
    global y
    y = paragraph(value, MARGIN, y, CONTENT, 13, 18, INK, True) - 6


def callout(title, value):
    global y
    bottom = y - 68
    c.setFillColor(PALE)
    c.roundRect(MARGIN, bottom, CONTENT, 68, 9, fill=1, stroke=0)
    top = paragraph(title, MARGIN + 13, y - 10, CONTENT - 26, 10, 13, ACCENT, True)
    paragraph(value, MARGIN + 13, top - 4, CONTENT - 26, 9, 13, INK)
    y = bottom - 17


def table(headers, rows, widths):
    global y
    for index, row in enumerate([headers, *rows]):
        blocks = []
        bg = ACCENT if index == 0 else PAPER if index % 2 else white
        for col, (value, width) in enumerate(zip(row, widths)):
            style = ParagraphStyle(
                "cell", fontName="SansBold" if not index or not col else "Sans",
                fontSize=9, leading=13, textColor=white if not index else INK if not col else MUTED
            )
            block = Paragraph(escape(value), style)
            _, height = block.wrap(width - 16, 1000)
            blocks.append((block, height))
        row_height = max(height for _, height in blocks) + 15
        c.setFillColor(bg)
        c.rect(MARGIN, y - row_height, CONTENT, row_height, fill=1, stroke=0)
        x = MARGIN
        for (block, height), width in zip(blocks, widths):
            block.drawOn(c, x + 8, y - 7 - height)
            x += width
        y -= row_height
    y -= 15


def start(section, title, intro):
    global page, y
    page += 1
    y = HEIGHT - 48
    label(section)
    y = paragraph(title, MARGIN, y, CONTENT, 27, 32, INK, True) - 13
    text(intro, 17)


def finish():
    if y < 56:
        raise RuntimeError(f"Page {page} content reached the footer: {y:.1f} pt")
    c.setStrokeColor(RULE)
    c.line(MARGIN, 41, WIDTH - MARGIN, 41)
    c.setFont("Sans", 8)
    c.setFillColor(MUTED)
    c.drawString(MARGIN, 26, "STUDIOFLOW  /  KABEL CREATIVE SERVICES PROPOSAL")
    c.drawRightString(WIDTH - MARGIN, 26, f"{page:02d}")
    c.showPage()


page += 1
c.setFillColor(INK)
c.rect(0, 369, WIDTH, HEIGHT - 369, fill=1, stroke=0)
c.setFillColor(ACCENT)
c.roundRect(MARGIN, HEIGHT - 100, 40, 40, 10, fill=1, stroke=0)
c.setFont("SansBold", 23)
c.setFillColor(white)
c.drawCentredString(MARGIN + 20, HEIGHT - 88, "S")
y = HEIGHT - 129
y = paragraph("KABEL DXP  /  CREATIVE SERVICES", MARGIN, y, CONTENT, 10, 13, HexColor("#C8BCFF"), True) - 19
y = paragraph("StudioFlow", MARGIN, y, CONTENT, 49, 53, white, True) - 15
y = paragraph("Intelligent Project<br/>Management &amp; Delivery", MARGIN, y, CONTENT, 25, 31, white, True) - 19
y = paragraph("A delivery workspace for an independent creative studio managing several client commitments at once.",
              MARGIN, y, CONTENT - 55, 13, 20, HexColor("#D8DDF3")) - 29
paragraph("PROPOSAL + WORKING PROTOTYPE  /  11 DECEMBER 2026", MARGIN, y, CONTENT, 9, 14, white, True)
y = 332
heading("Protect client dates by managing handovers")
text("StudioFlow links every promised handover to the person waiting for it and the milestone it can move. A PM can triage the portfolio, trace a delay, compare a recovery date, assign follow-up, record agreement and verify delivery in one workflow.")
heading("Pilot recommendation")
text("Run a ten-week pilot across three live projects using the prototype’s handover workflow as the starting point. Measure earlier intervention and stronger delivery follow-through before expanding to the rest of the studio.")
heading("Prototype and source")
text('<link href="https://github.com/LeowBrandon/Creative-Services---Intelligent-Project-Management-Delivery" color="#5039C8">Open the GitHub repository</link>. Run locally with Node.js 22 or newer and npm. The default AI agent works offline with sample projects.')
finish()

start("01  /  BRIEF &amp; EVALUATION", "The handover is the decision point",
      "The KABEL brief describes an independent studio in Indonesia doing branding, packaging, websites and digital experiences. The PM must keep several promised delivery dates feasible while coordinating people who share both work and time.")
heading("What breaks in the current workflow")
text("A commitment sits in a chat, a task or someone’s memory. The PM chases updates and manually reasons about downstream work. An incoming owner may learn about a slip when their work should already start. That delays recovery and increases the chance the client hears about the impact after the promised date.")
table(["Approach", "Strength", "Trade-off in this studio"], [
    ("Spreadsheet and chat", "Lowest setup cost and familiar updates.", "Impact is inferred manually; confirmations and closure are scattered."),
    ("Conventional task board", "Good visibility into tasks, roles and status.", "Needs explicit dependencies, date forecasts and a recovery workflow to answer this brief."),
    ("StudioFlow pilot", "Makes handover dependencies and recovery decisions visible across projects.", "Depends on accurate dates, named recipients and PM adoption.")
], [125, 156, CONTENT - 281])
heading("Recommended operating rhythm")
text("At intake, name the PM, promised client date, handover owner and recipient. During a brief daily review, start with projected misses and overdue handovers. Record an agreed recovery date and verify the actual transfer with the recipient. Use team workload only as a planning signal.")
callout("Feasibility judgment", "The sample workflow is technically viable in a small pilot. The critical discovery question is whether teams can record a short, reliable set of commitments during existing project check-ins.")
heading("Scope and evidence")
text("Requirements are drawn from the KABEL listing screenshot provided by the requester. Workflow design, sample projects, targets and effort figures are proposal assumptions. No studio interviews, production data or impact measurements were available.")
finish()

start("02  /  PROPOSED WORKFLOW", "From commitment to verification",
      "The portfolio, project detail, follow-up queue and activity log share the same project records. Each handover names an outgoing owner, an incoming recipient, the agreed date, prerequisites and evidence.")
table(["PM question", "StudioFlow interaction", "Completion evidence"], [
    ("What did people commit to?", "Open the project and compare agreed handover dates with their forecast dates.", "Owner, recipient, dates and predecessor list."),
    ("Who should I follow up with today?", "Run agent triage. Prioritize projected client misses and overdue handovers.", "Project IDs, risk signals and affected people."),
    ("Which projects need intervention?", "Review the portfolio’s at-risk client dates, missed handovers and workload.", "Current forecast, promised date and remaining buffer."),
    ("What will a missed handover move?", "Trace the chain and simulate a proposed date before recording a change.", "Before/after dates for affected handovers; client impact."),
    ("What can protect delivery?", "Compare earlier transfer and current dates. Confirm downstream team and vendor availability.", "Recovery scenario and a named accountable owner."),
    ("Did we follow through?", "Approve an agent draft, record agreement, complete the action and verify receipt.", "Action state, documented agreement and delivery evidence.")
], [138, 202, CONTENT - 340])
heading("Where people make the decision")
text("The agent drafts an internal action. The PM approves or dismisses it. The PM records actual agreement from the sender, recipient and affected owners. Delivery is verified with a confirmation or artifact reference. The original client promise remains the comparison baseline throughout.")
callout("A running prototype", "The current demo includes five fictional projects and eleven handovers across brand identity, packaging, e-commerce, social content and landing-page delivery.")
finish()

start("03  /  WORKED CASE", "A three-day slip with a recovery path",
      "This example uses a fixed illustrative demo day of 11 December 2026. The app seeds equivalent relative dates on a fresh run. The carton dieline is already late. Jordan cannot finish print artwork before receiving it, and the client sign-off follows.")
table(["Handover", "Accountability", "Agreed", "Forecast", "Recovery"], [
    ("H-201  Carton dieline", "Aisha → Jordan", "10 Dec", "14 Dec", "11 Dec"),
    ("H-202  Print artwork", "Jordan → Aisha", "13 Dec", "16 Dec", "13 Dec"),
    ("H-203  Proof sign-off", "Aisha → Client", "15 Dec", "18 Dec", "15 Dec")
], [146, 112, 71, 73, CONTENT - 402])
callout("Forecast against the client promise", "Current outcome: 18 December, three calendar days late. If the dieline is available on 11 December, the forecast returns to 15 December with zero buffer.")
heading("Response options for the PM")
text("1. Ask Aisha and Jordan whether approved dimensions can be transferred today and confirm the proof slot with production. The simulator quantifies the date benefit. Zero buffer makes the proof-slot check essential.")
text("2. If a same-day transfer is infeasible, assess whether Jordan can start safe, reversible work while waiting, or whether another designer can absorb unrelated commitments. The PM validates print constraints and available people before trading time or scope.")
text("3. If recovery still misses the promise, escalate that day with the earliest credible date and a clear client decision. A revised internal handover is recorded separately from any approved change to the client commitment.")
heading("What the prototype records during the demo")
text("The agent drafts the follow-up for Aisha. The PM approves it, records the people consulted and marks the follow-up done. Jordan’s confirmation verifies the dieline transfer. Artwork and proof remain pending until their own recipients confirm delivery.")
finish()

start("04  /  TECHNICAL DESIGN", "How the agent and forecast work",
      "StudioFlow is a small browser application backed by a Node.js server and a locally persisted workspace. The server validates inputs, calculates schedules and applies approved changes.")
table(["Component", "What is implemented"], [
    ("Agent planner", "A small Naive Bayes intent classifier routes free-text requests to five playbooks. An optional OpenAI Responses adapter plans from the question and active project IDs/titles."),
    ("Read and draft tools", "Risk triage, portfolio summary, workload analysis, dependency tracing and a follow-up draft. Responses cite project IDs, handover IDs, dates or owner hours."),
    ("Forecast engine", "Traverses dependencies using the latest prerequisite finish plus elapsed calendar-day duration. Also respects the recorded date, a forecast estimate and today. Actual delivery replaces the estimate."),
    ("Controlled writes", "The server checks draft status, expected handover revision, agreement confirmation and predecessor delivery. Changes persist locally with an activity entry."),
    ("Privacy & access", "Offline is the default. Hosted mode sends the prompt and active project IDs/titles; state files and keys stay server-side. The demo has one PM and binds to loopback by default.")
], [134, CONTENT - 134])
heading("Forecast interpretation")
text("Client forecast is the latest client-facing handover. Buffer equals client promise minus forecast. Negative buffer signals an expected miss. A missed open handover can also warrant intervention before the client date moves. The prototype uses calendar days and does not compute an optimal resource schedule.")
heading("Constraints and production controls")
text("The demo has seeded intake only, one shared local workspace, no integrations and no independent signatures from recipients. A pilot requires authentication, project access controls, notifications, client-data handling rules, durable storage and a working-day calendar. Dates and hours remain reviewable assumptions.")
finish()

start("05  /  PROTOTYPE", "What was built and tested",
      "The first screen shows the portfolio queue, the packaging risk, studio workload and the delivery agent. The project view reveals the dependency chain and the effect of a candidate recovery date.")
shot = ImageReader(str(ROOT / "assets" / "dashboard.png"))
image_width, image_height = shot.getSize()
display_height = CONTENT * image_height / image_width
c.drawImage(shot, MARGIN, y - display_height, CONTENT, display_height, mask="auto")
c.setStrokeColor(RULE)
c.rect(MARGIN, y - display_height, CONTENT, display_height, stroke=1, fill=0)
y -= display_height + 13
heading("Verification completed")
text("Five automated tests exercise dependency propagation and cycle detection, local agent intents, hosted response validation with a test double, and the end-to-end API recovery flow through a restart.")
text("A Chromium desktop walkthrough exercised the agent, what-if simulation, approval, action completion, revised agreement, verification and activity history. The 390 px mobile layout was also checked for horizontal overflow.")
heading("Evaluation limit")
text("The hosted provider was tested with a simulated response; live inference requires an OpenAI API key and network access. All results here are based on sample records.")
finish()

start("06  /  IMPLEMENTATION PLAN", "Ten weeks from pilot design to handoff",
      "The listing gives an estimated start of Friday, 1 January 2027 and a ten-week duration. Week ranges are relative to kickoff and should be confirmed with the studio.")
table(["When", "Work", "Exit evidence"], [
    ("Weeks 1–2", "Interview PM and creative/production leads; observe the daily review; map handovers and capture baselines.", "Three pilot projects, owners, dependency maps, data rules and metric definitions approved."),
    ("Weeks 3–4", "Add intake, role-based access, working calendars and durable workspace storage; import handover commitments.", "PM creates real projects; sender and recipient can access relevant work."),
    ("Weeks 5–6", "Pilot triage and simulation; calibrate alerts; add opt-in internal notifications and capture agreement evidence.", "PM can spot and investigate meaningful risks without duplicate chasing."),
    ("Weeks 7–8", "Run live operating reviews; compare forecasts with actual dates; test retries, permissions and rollback.", "Weekly dashboard and reviewed intervention decisions for three pilot projects."),
    ("Weeks 9–10", "Evaluate outcome targets, address data gaps, document operation and hand over ownership.", "Readout, operating guide, accountable maintainer and go/no-go decision.")
], [90, 220, CONTENT - 310])
heading("People and effort assumptions")
text("Plan for one delivery owner (about 20% allocation) and one builder (about 60% allocation) across ten five-day weeks, or roughly 40 person-days before stakeholder review. Plan weekly input from a PM, a creative lead and a production/development representative. Confirm vendor, hosting and inference costs during discovery; offline use has no per-call model cost.")
heading("Handoff and fallback")
text("Export schedule, commitments and activity during the pilot. If forecasts or access controls fail acceptance, revert to the studio’s existing tracker and keep only the documented handover practice while the issue is addressed.")
finish()

start("07  /  MEASUREMENT &amp; SUBMISSION", "How the pilot earns expansion",
      "Capture a two-week baseline from comparable projects where feasible. Record both the denominator and the underlying dates. Review these trial targets with the studio before kickoff.")
table(["Measure", "Calculation", "Proposed pilot signal"], [
    ("Early detection", "Median calendar days between the first risk flag and the relevant client promise.", "At least two days of lead time."),
    ("Verified handovers", "Handovers with evidence divided by all handovers recorded as delivered.", "At least 90% evidence coverage."),
    ("On-time client delivery", "Client handovers on or before the original promise divided by delivered client handovers.", "At least 90%, reported with the sample size."),
    ("PM follow-up effort", "Minutes per day spent collecting status and clarifying handovers.", "At least 25% less than baseline."),
    ("Forecast quality", "Count of material delay flags confirmed by the PM; review false alerts and misses.", "Every flagged client slip triaged by next workday.")
], [127, 227, CONTENT - 354])
heading("Key risks and controls")
text("Stale commitments: assign ownership and review them daily. False precision: show assumptions and recalibrate against actual transfer dates. Sensitive materials: use titles and internal references, keep hosted mode opt-in and apply access controls before live use. Low adoption: begin with three projects and use the existing daily review.")
heading("Submission requirements")
text("The KABEL listing shows Sunday, 13 December 2026 as the deadline. The portal calls for a proposal PDF up to 10 MB and a separate 3–5 minute pitch video up to 200 MB. This PDF and the prototype are GitHub deliverables; the README includes a timed pitch outline.")
text('<link href="https://dxp.kabel.my/candidate/projects/6670304a-893b-4353-b98d-efbb7786fe7a?from=browse" color="#5039C8">Source: KABEL DXP · Intelligent Project Management &amp; Delivery</link>.')
finish()

c.save()
