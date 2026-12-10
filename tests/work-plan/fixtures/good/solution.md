# Solution: team members page

## Today
Teams have a page with a header (`web/src/routes/team.tsx`) backed by `GET /teams/:id`; members aren't listed anywhere.

## Approaches
### Option 1 · Members endpoint and a members page (chosen)
A new members endpoint in the api, and a members page in web built from a list section and an invite modal.

### Option 2 · Members embedded in the team response
Extend `GET /teams/:id` with its members; no new endpoint, but every team request carries the list.

## Target
- **K1** Members endpoint — api, `api/members/` — serves R1
- **K2** Members list section — web, `web/src/members/List/` — renders R2
- **K3** Invite modal — web, `web/src/members/Invite/` — sends R3
- **K4** Members page — web, `web/src/routes/members.tsx` — assembles K2 and K3

## Architecture decisions
- **A1** A separate members endpoint, not an extension of the team response — team requests stay small; costs one more request on the page.

## Fit with the architecture
Follows the api's one-resource-per-folder layout.
