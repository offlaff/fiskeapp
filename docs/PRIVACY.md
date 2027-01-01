# Privacy: the notice, downloads and deleted accounts

The notice for users is `/app/personvern`, in `frontend/src/features/account/PrivacyPage.tsx`. Change it together with anything here that changes what is stored, who sees it or how long it is kept.

## Before the notice is used

The notice is a draft and says so until every value in `FACTS`, at the top of that file, is filled in: who is responsible, a contact address, where the database is, transfers out of the EEA and the minimum age. The repository is public, so use an address meant for the public.

Have someone who knows the rules check these. They are assumptions, not legal advice:

- The legal basis: an agreement for the account and catches, legitimate interest for the log and the vald's catch list.
- Whether a vald is responsible for its own catch list, alone or together with the site.
- Data processing agreements with the hosting, database, photo and future e-mail services.
- What a vald must keep for official catch reports, and for how long.
- How long reports are kept. Nothing removes old ones today, and the text in them can name people.
- How long `audit_log` is kept. Nothing removes old rows today.

## What a download holds

"Last ned dataene dine" makes a zip file: `konto.json` with everything about the person, `fangster.csv` for Excel, and the photos. It never tells who else did something, that somebody has reported the person, or that somebody has blocked them. It is built in `services/accountExportService.js`. Add new tables with personal data there.

## What a deletion does

`services/accountDeletionService.js`, in one transaction:

| Data | What happens |
|---|---|
| Account, memberships, logins, e-mail links | Deleted |
| Catches in groups, and catches a vald has not approved | Deleted |
| Approved catches in a vald | Kept without the account, name, photo, bait text, messages about approval or hiding, and hidden position. A position that was shown stays |
| Days without a catch | Kept in the vald without the account and name |
| Groups where nobody else is a member | Deleted |
| `audit_log` | Kept, without the link to the person. One row, `account.deleted`, holds the number the account had |
| Reports the person sent, or that are about them | Kept, without the link to the person. What someone wrote stays |
| Blocks, in both directions | Deleted |
| Photos | Put in `photo_removals`, and removed from storage right after. What fails is tried again at the next deletion and the next start |

`VALD_KEEPS_CATCHES` at the top of the file decides whether a vald keeps anything.

Someone who is the last with their role in a vald, or in a group with other members, must hand it over first. A catch that another person has registered with this person's name is not found automatically. Handle that by hand when they ask.

## What is sent without an account

A catch from the sign at a vald has no `userId`, but a `submissionId`. Nobody can prove that it is theirs, so a request to correct or delete one is handled by the vald. Rejecting or removing it deletes the catch and the photo for good. The same goes for a day without a catch (`empty_days`), which the vald deletes under "Sesonger". An approved catch stays, with the name, until somebody does.

Nothing says how long these are kept. Decide that together with what a vald must keep for official reports.

## Someone who cannot log in

Check that the person owns the address first, for example by answering to it. Then:

```bash
npm run account:delete -- --email person@example.com          # shows the plan
npm run account:delete -- --email person@example.com --apply
```

## Photos that must be removed by hand

The oldest photos are files in `public/images`, in the source code. The app cannot remove those. They stay in `photo_removals`, and the server log mentions them at every start:

```sql
SELECT source, createdAt FROM photo_removals;
```

Remove the file from the repository and then the row. The repository is public and keeps old versions, so the file also has to be removed from the Git history.

## After restoring a backup

A backup brings deleted accounts back. Delete them again before people use the site. List them from the old database, for deletions made after the backup was taken:

```sql
SELECT details->>'$.userId' AS id, createdAt FROM audit_log
WHERE action = 'account.deleted' AND createdAt > '<time of the backup>';
```

Run `npm run account:delete -- --id <id> --apply` against the restored database for each. If the old database is lost, this list is lost with it.
