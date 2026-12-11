# StudioFlow

**StudioFlow helps a creative-studio project manager see when a missed handover threatens a client date, decide what to do, and verify that the work was delivered.**

This is a working prototype and proposal for KABEL DXP’s [Intelligent Project Management & Delivery](https://dxp.kabel.my/candidate/projects/6670304a-893b-4353-b98d-efbb7786fe7a?from=browse) challenge. The listing describes an independent creative, branding, design and development studio in Indonesia. Its PM coordinates several clients and shared contributors, often discovering a missed handover after someone downstream has already lost time.

- [Read the complete proposal (PDF)](docs/studioflow-proposal.pdf)
- [Run the prototype](#run-the-prototype)
- [Walk through the packaging recovery](#walk-through-the-packaging-recovery)
- [Understand the AI agent](#how-the-ai-agent-works)
- [Read the MIT License](LICENSE)

![StudioFlow portfolio showing client delivery risk, projects, workload, and the delivery agent](docs/assets/dashboard.png)

## What the proposal covers

The eight-page proposal evaluates the studio’s current workflow, compares spreadsheets and conventional task boards with a dependency-first approach, and defines a ten-week pilot. It includes the traceability matrix, a worked packaging case, the agent and scheduling design, verified prototype capabilities, staffing assumptions, pilot targets and risks. Findings about the challenge come from the KABEL listing screenshot supplied for this project. The studio itself has provided no interviews or measured baseline for this proposal.

The pilot starts with three live projects. It would measure early risk detection, delivery-evidence coverage, whether clients get work on time, the PM’s follow-up effort and the accuracy of risk flags. The listing gives an estimated start of **1 January 2027** and a **ten-week** duration. The proposed staffing and performance targets are planning assumptions.

## Run the prototype

**Requirements:** Node.js 22 or newer, npm and a modern browser. The default agent and server require no third-party packages, account or API key.

```bash
npm ci
npm test
npm start
```

Open [http://127.0.0.1:3000](http://127.0.0.1:3000). The server binds to loopback by default. `PORT` changes the port and `HOST` changes the bind address. The demo has no login and is intended for a local or access-controlled workspace.

| Setting | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | Server bind address |
| `PORT` | `3000` | HTTP port |
| `STUDIOFLOW_STATE` | `.data/state.json` in the repository | Location of the local workspace state |
| `OPENAI_API_KEY` | unset | Enables the optional hosted planner |
| `OPENAI_MODEL` | `gpt-4.1-mini` | Model used by the optional hosted planner |

A new state path starts with the sample portfolio. The first successful write persists it, and subsequent launches reload it. To start a separate demo without deleting earlier work, use a fresh state path.

```bash
STUDIOFLOW_STATE=.data/rehearsal.json npm start
```

In PowerShell, use `$env:STUDIOFLOW_STATE = ".data/rehearsal.json"` before `npm start`. Stop an existing instance first or use a different port. Each state file is designed for one server process.

## Sample projects and commitments

| ID | Project | Stage | Example dependencies |
| --- | --- | --- | --- |
| SF-101 | Form & Field brand identity refresh | In review | Identity review package → approved brand toolkit |
| SF-102 | Northstar Coffee retail packaging launch | In production | Approved carton dieline → print-ready artwork → proof sign-off |
| SF-103 | Good Habit e-commerce website | In production | Responsive designs → staging build → QA and launch package |
| SF-104 | Lumen Studio social content kit | Intake | Signed brief → reusable template kit |
| SF-105 | Common Ground event landing page | Delivered | Verified live page handover |

Four fictional team members share this portfolio. The project overview shows the client date, owner, stage and planning hours. Each handover names its outgoing owner, incoming recipient, agreed date, predecessors, duration after predecessors, forecast and any verification evidence. Workload compares the active project hours assigned to a project owner with that person’s weekly planning capacity. It is a directional indicator because hours are recorded at project-owner level.

## How the challenge maps to the prototype

| KABEL asks the PM to… | Where to do it |
| --- | --- |
| Track each person’s commitment and who is waiting | Open a project’s **Commitments and handovers**. Each entry shows who owes what to whom, which predecessors are pending and what date was agreed. |
| Decide whom to follow up with today | Run **Triage risks** or ask a question using the project ID. The agent cites the relevant records. |
| Find projects that need intervention | Review the portfolio metrics, top risk, **Flagged** filter and workload panel. |
| Understand how a slip affects the project | Use **Trace packaging impact** for the dependency chain and **Simulate a date** to compare downstream handovers and the client forecast. |
| Find a way to protect the client date | Simulate an earlier transfer, check the remaining buffer and ask the affected team whether that recovery is feasible. |
| Assign the next action, agree a revised handover and check delivery | Approve a draft in **Follow-ups**, record agreement on the handover, complete the follow-up with a note and verify actual receipt. Review the timeline in **Activity**. |

## Walk through the packaging recovery

Use fresh demo state and start on the portfolio. Dates in the fixture are relative to its first run, so the display labels may differ from the fixed December example in the PDF.

1. Select **Triage risks**. The agent prioritizes **SF-102** because **H-201**, the dieline, was due yesterday and is forecast for three days from today. Its successor artwork needs two calendar days and proof sign-off needs another two. The client promise is four days from today; the baseline forecast is seven days from today.
2. Select **Trace packaging impact**. See that Aisha owes the approved dieline to Jordan, Jordan owes print-ready artwork to Aisha, and final proof goes to the client. Aisha and Maya also show overload in the team workload view.
3. Open **Retail packaging launch**, choose **Simulate a date** on **Approved carton dieline**, and use today. A same-day transfer moves the client forecast back to the promise, with **zero days of buffer**. Try tomorrow to see the one-day miss. Simulation leaves the original dates intact.
4. Select **Draft a follow-up** and open **Review pending draft**. Check the proposed owner and details. **Approve and assign** adds the task to Aisha’s queue. **Dismiss** closes the draft if the action is unwarranted.
5. Return to the dieline and choose **Record agreement**. Enter the revised date and name the people who confirmed it. A sample note is “Aisha and Jordan agreed on same-day transfer; production confirmed the proof slot.” The prototype captures the PM’s attestation.
6. Complete the follow-up in **Follow-ups**. When the dieline actually arrives, use **Verify delivery** to record Jordan’s confirmation. The delivery gate blocks verification of downstream work until predecessors are verified.
7. Review **Activity**. You can see the draft, approval, agreement, completion and verified delivery. Refresh or restart with the same state path to see that the records persist.

## How the AI agent works

The offline agent accepts short natural-language questions. A small multinomial Naive Bayes classifier uses labelled examples to route each question to one of five playbooks. The selected playbook reads the current workspace and builds a result from the existing schedule or workload records.

| Ask the agent | Playbook outcome |
| --- | --- |
| “What needs attention today?” | Rank projects with a missed handover or projected client slip first, followed by other risk signals. |
| “Who is waiting on SF-102?” | Trace the affected people and downstream handovers. Compare the current forecast with a same-day recovery scenario. |
| “Draft a follow-up task for SF-102.” | Prepare a pending task linked to the project and handover, with an owner, deadline and next step. |
| “Who is over capacity?” | Compare active planned workload with the current capacity figures. |
| “Summarize portfolio status.” | Summarize active and delivered projects, with project IDs, stages and due dates. |

The local model is a narrow intent classifier. Short questions and exact project IDs work best. The agent’s proposal is a draft, and the approval endpoint checks that it is still pending before assignment. Schedule revisions and delivery confirmations require separate human input. The agent sends no emails or messages.

### Optional OpenAI planning

Set `OPENAI_API_KEY` securely in the server’s environment before starting it. `OPENAI_MODEL` can be set to another compatible model that supports structured output. The app calls the OpenAI Responses API and requests a schema-validated intent and project ID. It sends the current question and active project IDs/titles when the adapter runs. The application does not send the workspace file or agreement and delivery evidence as context. Use fictional records and omit confidential content from questions.

Model output cannot change dates or approve work. The server verifies the plan, uses the same grounded playbooks as offline mode, and falls back to the local classifier on timeout or invalid output. The browser shows which planner produced the result. The hosted adapter was tested with a simulated response. A live provider call requires a key and access to `api.openai.com`.

## Forecast and risk logic

For an open handover, take the latest of its agreed or current estimated date, today, and the latest prerequisite forecast plus its duration. When that handover is verified, use its actual delivery date. Client forecast is the latest client-facing handover. Buffer is the difference between the client promise and this forecast. Negative buffer indicates a predicted miss. An overdue open handover can trigger an intervention even when client buffer remains.

Simulation substitutes a candidate date for one open handover and recomputes dependencies in memory. Revisions persist an agreement note and previous date, then recompute the forecast using the new date. The original client promise remains the baseline. This deterministic, calendar-day model does not schedule people, holidays or print capacity. Treat the recovery scenario as a testable option to discuss with the team before commitment.

## Repository and validation

```text
server.js                        Local HTTP server, API and state persistence
src/demo.js                      Sample projects and handover data
src/schedule.js                  Dependency forecasts and downstream reachability
src/agent.js                     Local classifier, agent playbooks and hosted adapter
public/                          Browser client
test/studioflow.test.js          Forecast, agent and guarded API tests
docs/studioflow-proposal.pdf     Eight-page KABEL proposal
docs/build_proposal.py           Reproducible proposal source
docs/assets/dashboard.png        Screenshot of the running prototype
LICENSE                          MIT License
```

Run `npm test` to exercise the five automated tests. They cover scenario propagation, multiple predecessors and cycles, local agent intents, structured hosted-plan validation with a test double, and recovery through approval, agreement, delivery evidence and reopening the workspace. The browser flow was also exercised in Chromium, including the scenario, approval, action completion and delivery verification, with a mobile overflow check at 390 px.

To regenerate the PDF, use Python 3 with ReportLab and DejaVu Sans fonts installed at the path declared in the build script, then run `python3 docs/build_proposal.py`. The application and its tests need neither Python nor ReportLab.

## Pilot boundaries

This is a single-PM, local demonstration with fictional records and seeded intake. There is no SSO, external alerting, upload storage, independent sign-off by multiple recipients, or live calendar sync. In a pilot, add authentication, permission rules, intake and editing, audited notification delivery, a working-day calendar, durable shared storage and explicit handling of client data. Validate agreement and workload accuracy with the people doing the work.

## KABEL submission and pitch outline

The listing shows **Sunday, 13 December 2026** as the proposal deadline. It asks for a PDF up to **10 MB** and a separate **3–5 minute pitch video** up to **200 MB**. The PDF in this repository is below the limit. Use this four-minute outline for the pitch:

| Time | On screen and narration |
| --- | --- |
| 0:00–0:45 | Open the portfolio. Explain how missed handovers can stay invisible until the next person starts. |
| 0:45–1:35 | Run the agent’s risk triage and trace the packaging case. Point out the current client date and projected slip. |
| 1:35–2:20 | Simulate a same-day dieline transfer. Call out the zero buffer and explain that feasibility depends on people and the print slot. |
| 2:20–3:20 | Draft and approve the follow-up, record agreement, verify receipt and open the audit trail. |
| 3:20–4:00 | Summarize the ten-week pilot, its success measures and the production capabilities still to build. |

## License

StudioFlow is released under the [MIT License](LICENSE).
