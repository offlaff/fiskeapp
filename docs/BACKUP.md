# Backup and restore

Responsible: the site owner. Take a backup before every production deploy that changes the database, and at least once a week.

A backup holds names, e-mail addresses, password hashes and exact positions. Keep it on an encrypted disk, with one copy somewhere other than the computer that made it. Never put it in Git or a shared folder. Delete backups older than three months.

## What you need once

The MySQL command line programs, version 8. On a Mac:

```bash
brew install mysql-client@8.4
export PATH="$(brew --prefix mysql-client@8.4)/bin:$PATH"
```

MySQL Workbench for Mac normally includes both programs. To use those instead, check that the files exist and set their paths in `.env`:

```bash
MYSQLDUMP=/Applications/MySQLWorkbench.app/Contents/MacOS/mysqldump
MYSQL_CLIENT=/Applications/MySQLWorkbench.app/Contents/MacOS/mysql
```

Your computer must be able to reach the production database, with `DB`, `DB_HOST`, `DB_PORT`, `DB_USERNAME` and `DB_PASSWORD` set in `.env`. Those are the same settings the app uses.

## Take a backup

```bash
npm run db:backup
```

This only reads from the database. It saves a new folder in `fiskeapp-backups`, next to the project folder:

| File | Contents |
|---|---|
| `database.sql.gz` | Every table |
| `photos/` | Every catch photo that is on Cloudinary, also the protected ones |
| `backup.json` | Time, number of rows, checksum, and which photo belongs to which address |

Photos added in the new app can only be fetched with the site's own Cloudinary key, so set `CLOUDINARY_URL` in `.env` to the production value first.

The command lists photos it could not save and ends with an error, but the database is still saved. To try again for only the missing photos, run `npm run db:photos -- ../fiskeapp-backups/<folder>`. Older photos with a path such as `/images/…` are in `public/images` in the project. A folder without `backup.json` is unfinished, so delete it.

### With MySQL Workbench instead

If your computer cannot run the command against production, use Workbench:

1. Connect to production and open **Server > Data Export**. Choose the app's schema, **Dump Structure and Data** and **Export to Self-Contained File**. Leave **Include Create Schema** off, and save the file outside the project folder.
2. In **Advanced Options**, set `set-gtid-purged` to `OFF`.
3. On your **local** connection, create an empty schema such as `fiskeapp_restore`, and import the file into it with **Server > Data Import**.
4. Compare the number of rows in each table with production.
5. Point the `DB_*` settings at the local copy and run `npm run db:backup`. That saves the photos, which the export does not include.

If the import stops with error 3546 on `SET @@GLOBAL.GTID_PURGED`, step 2 was missed. Export again, or delete that whole statement, up to its semicolon, from a copy of the file. It is not part of your data. Drop the half-imported schema and create it again before you retry.

## Test a restore

Do this after the first backup, and then every three months. Use a MySQL server on your own computer, never the production server.

1. Create an empty database, for example `CREATE DATABASE fiskeapp_restore;`.
2. Point the `DB_*` settings at your own server for this one command:

   ```bash
   DB=unused DB_HOST=127.0.0.1 DB_PORT=3306 DB_USERNAME=root DB_PASSWORD=... \
     npm run db:restore -- ../fiskeapp-backups/<folder> fiskeapp_restore
   ```

3. The command compares the number of rows in every table with the backup, and fails if they differ.
4. Start the app with `DB=fiskeapp_restore` and the same server settings. Open the map, a catch and the login page.
5. Note the date in the table below, and delete the test database.

## Recover the live site

The restore command never overwrites a database. Recover to a new one and switch over:

1. Create a new, empty database on the production server.
2. Run `npm run db:restore -- <backup folder> <new database>`.
3. Point the site at it: `fly secrets set DB=<new database> --app fiskeapp`. The app restarts.
4. Delete the accounts again that were deleted after the backup, see [PRIVACY.md](PRIVACY.md#after-restoring-a-backup).
5. Run `npm run test:smoke -- https://fiskeapp.fly.dev`, and check a few catches by hand.
6. Keep the old database until you are sure nothing is missing. Everything saved after the backup exists only there.

If photos are gone from Cloudinary, upload the files in `photos/` again and update `pins.image`. `backup.json` shows which file belongs to which address. There is no command for this yet.

## Restore tests

| Date | Backup | Result |
|---|---|---|
| | | |
