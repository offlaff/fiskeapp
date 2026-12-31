# Reports, hiding and blocking

Anyone who is logged in can report a catch, its photo, the person who registered it, another member of a group, or how a group or a vald is run. All reports end up in one queue, at `/app/saker`.

## Choose who handles reports

```bash
npm run reports:handlers                                  # shows who, and what nobody can see
npm run reports:handlers -- --add someone@example.com
npm run reports:handlers -- --remove someone@example.com
```

A role in a group or a vald gives no access to the queue. A handler does not see a report about themselves or their own catch, or a complaint about a place where they are moderator, admin or owner. **Choose at least two people who do not run the same place.** Otherwise a complaint can wait where nobody sees it. The first command says so when it happens, and the app does not.

Handlers get an e-mail about each new report once an e-mail service is connected. Until then the number on "Meg" in the menu is the only sign.

## What a handler can do

| Decision | What happens |
|---|---|
| Ingen tiltak | Nothing changes |
| Skjul bildet | Only the owner sees the photo. A new photo in its place is shown |
| Skjul fangsten | Only the owner sees the catch, with the reason. Changing it does not bring it back. It is left out of lists, totals, downloads and the old pages |
| Steng kontoen | The person is logged out and cannot log in. Their catches stay unless they are hidden too |
| Fulgt opp utenom appen | For complaints that were settled by talking to someone |

Hiding and closing can be undone under "Avsluttet". Every decision is written to `audit_log`.

The queue never shows who reported, or where a catch was taken. The name is stored in `reports.reporterId`. A photo is not shown until the handler asks for it. If something looks like a serious crime, do not save or forward it. Contact the police.

A hidden photo from before photos were made private can still be opened by someone who has its direct address. Remove it from the photo service too.

## Blocking

Two people stop seeing each other's catches in the app. The one who is blocked is not told. It does not affect:

- those who approve or remove catches in the place, who still see everything there
- totals, which name nobody
- the public pages of a vald, which work without logging in

## Not built yet

Appeals, reports without an account, and a separate queue for each group.
