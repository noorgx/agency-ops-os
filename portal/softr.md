# Client portal (Softr on Airtable)

Softr reads the same Airtable base. No code; this file is the build sheet.

## Data source
- Airtable, personal access token with read access to the base only (scopes `data.records:read`, `schema.bases:read`).
- User table: **Clients**. Login field: `Email`. Sign-in: magic link (no passwords).

## User groups
| Group | Rule | Sees |
|---|---|---|
| Clients | Logged in, `Status` is Active | Own projects, invoices, reports |
| Agency | Email domain is the agency's | Everything, read only |

## Pages
| Page | Block | Source table | Filter |
|---|---|---|---|
| Home | List (cards) | Projects | `Client` contains logged-in user record |
| Project | Item details + table | Projects + Time Entries | `Project` is current record, `Billable` is checked |
| Invoices | Table | Invoices | `Client` contains logged-in user, `State` is not `creating` |
| Invoice | Item details + button | Invoices | Button opens `Hosted URL` (Stripe pay page) |
| Tasks | Kanban by `Status` | Tasks | `Project.Client` contains logged-in user |

## Rules
- Every list block uses the "logged-in user" conditional filter. Never rely on hidden pages for access.
- Block permissions set per group; the Agency group gets no edit actions.
- Hours shown as Airtable decimal hours; money from `Total` with the client currency.
- Theme: Softr "Clean" template, agency logo and one brand color. No custom CSS.
