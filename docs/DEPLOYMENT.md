# Deployment

Responsible: the site owner.

| | Local tests | Staging | Production |
|---|---|---|---|
| Fly app | none | `fiskeapp-staging` | `fiskeapp` |
| Settings file | none | `fly.staging.toml` | `fly.toml` |
| Database | name ends in `_test`, deleted by the tests | name contains `staging` | its own |
| Data | made up | made up | real |
| Updated by | `npm test` | every push to `main` | the "Run workflow" button |

Never copy real data or production secrets to staging. The app refuses to start on staging if the database name does not contain `staging`, and staging pages ask search engines to stay away.

## Release a change

1. Open a pull request. The tests run by themselves.
2. Merge to `main`. The tests run again, and staging is updated and checked.
3. Try the change on staging.
4. If the change includes a new file in `migrations/`, [take a backup](BACKUP.md).
5. In GitHub, open **Actions**, **Deploy**, **Run workflow**. The tests and staging run once more, then production is updated and checked.

A failing test stops both sites from being updated. A failing migration or health check stops that site's update, and the old version stays live.

## Database changes

Add a file to `migrations/` with the next number, such as `0010-reports.js`:

```js
module.exports = {
  async up(connection) {
    await connection.query("ALTER TABLE ...");
  },
};
```

- `connection` is a mysql2 promise connection. Update the Sequelize model in the same change. A test compares the two.
- Fly runs the migration while the old version is still serving visitors, so the old version must work with the new tables. Add first, and remove the old column in a later release.
- MySQL cannot undo a half-finished table change. Keep each file to one small step.
- Never edit a file that has run in production. Add a new one.

`npm run db:status` lists what is waiting, and changes nothing. The first migration, `0001-baseline.js`, creates the tables in an empty database. In a database that already has them, it only checks that nothing is missing.

## Go back to an earlier version

```bash
fly releases --app fiskeapp --image
fly deploy --app fiskeapp --image <earlier image>
```

**Never go back to a version from before migrations were introduced.** Those versions change the tables at every start, and remove columns they do not know.

Going back does not undo migrations. If data was damaged, follow "Recover the live site" in [BACKUP.md](BACKUP.md).

## First production deploy with migrations

Fly's own GitHub connection has also deployed every push to `main`, separately from GitHub Actions. While it is on, a push reaches production without passing the tests.

1. Turn off automatic deployment for `fiskeapp` in the Fly dashboard, before anything is merged to `main`.
2. Take a backup and test the restore.
3. Run `npm run db:status` with the production settings, or on a restored copy. It should list `0001` to `0009` as waiting, and no error.
4. Practise the move on a copy of the backup: `npm run db:practice -- ../fiskeapp-backups/<folder> fiskeapp_practice`. See "Practise the move" below. It must end with "No problems found", and someone must have gone through the list under "To look at". Keep the `SOUTHWEST_*` and `NORTHEAST_*` settings in place, because `0008` copies the map area from them.
5. Set the address used in e-mail links: `fly secrets set --app fiskeapp --stage APP_URL=https://dertokan.no`.
   It is also the address in the QR codes on the signs at the valds. **Decide it before any sign is printed.** After that, keep the domain, the `/v/` addresses and each vald's slug working for as long as the signs are up. If the domain changes, let the old one redirect to the new one.
6. Merge, and press "Run workflow".
7. Name the owner of each vald, with the production settings: `npm run vald:setup -- --slug kvaestad --owner ...`. Existing admins stay admins, but only an owner can choose new ones.
8. Make the accounts from before valds existed ordinary members of Kvæstad: `npm run vald:setup -- --slug kvaestad --add-old-accounts`. It prints how many it added. Accounts made in the new app are not included, and running it again adds nobody. Add `kvaestad` at the end of the `db:practice` command in step 4 to practise this too.

What this release changes:

- `0001` adds the table `schema_migrations`. `0002` adds two columns to `users`. `0003` adds the tables for groups, members, invitations and sessions. `0004` copies valds and their users into them. Nothing is removed.
- `0005` adds settings for approval, public catches and map area to each group and vald. `0006` adds the tables for shared catches and photos. `0007` adds two columns to `pins`. `0008` turns approval and public catches on for every vald, and copies each vald's catches into the new table. The catches themselves are not changed.
- New photos are stored in Cloudinary so that only the server can fetch them. Older photos keep the public address they have.
- **The version running before this release must be one that does not change tables at start.** Older ones remove the new columns.
- Everyone must log in again.
- `JWT_SECRET` is no longer used. Keep it until you are sure you will not go back.
- Going back works, but the earlier version does not see groups, and changes to roles made there are not copied to the new tables. It does not show new photos, catches in groups or catches with a hidden position. Catches added there are copied when the newer version starts using them again, but approvals and removals made there are not.

**E-mail is not connected yet.** Until a service is chosen and added in `services/mailer.js`, nobody in production can verify an address or reset a password. People can register, log in and join any open vald and one group, but not create groups or be given a higher role.

### Practise the move

`npm run db:practice` needs a MySQL server on your own computer, with the `DB_*` settings pointing at it, and the `mysql` program from [BACKUP.md](BACKUP.md). It refuses any other server. It then:

1. Restores the backup to a new database whose name ends in `_practice`. The backup and other databases are not changed.
2. Runs the migrations, and the copying in `0004` and `0008` once more, which must add nothing.
3. Copies the older photos from the backup to a folder, the way the protected storage keeps them. Nothing is sent to Cloudinary.
4. Compares every old row and value, each person's role, and each catch's vald, approval and position.
5. Asks the app what a visitor and every user sees, and compares it with what the old pages showed them. It also checks that every username and e-mail address still finds its own account at login.

The report has numbers and ids, no names or positions. Things that need a person's decision are listed under "To look at". Afterwards, delete the database and the photo folder it names.

In the real move, `scripts/move-photos.js` is not connected to Cloudinary yet, so older photos keep their public address. Decide first who should see them.

## Set up staging

This costs money at Fly, and possibly at the database host.

1. Create a database called `fiskeapp_staging`, with its own user that cannot reach the production database.
2. Create a separate, free Cloudinary account or product environment.
3. Create the app and its secrets. Use new values, not production's:

   ```bash
   fly apps create fiskeapp-staging
   fly secrets set --app fiskeapp-staging --stage \
     DB=fiskeapp_staging DB_HOST=... DB_PORT=... DB_USERNAME=... DB_PASSWORD=... \
     APP_URL=https://fiskeapp-staging.fly.dev CLOUDINARY_URL=... \
     CENTER_LAT=... CENTER_LNG=... NORTHEAST_LAT=... NORTHEAST_LNG=... \
     SOUTHWEST_LAT=... SOUTHWEST_LNG=...
   fly deploy --config fly.staging.toml
   ```

4. Fill it with made-up valds, users and catches. With the staging settings on your computer, run `SEED_PASSWORD=... npm run db:seed`. The users are `kvaestad-admin`, `kvaestad-user`, `testvald-admin` and `testvald-user`.
5. In GitHub, under **Settings**, **Secrets and variables**, **Actions**, add the secret `FLY_STAGING_API_TOKEN` from `fly tokens create deploy --app fiskeapp-staging`, and the variable `STAGING_URL` with `https://fiskeapp-staging.fly.dev`.

Until `STAGING_URL` is set, the staging step is skipped and production depends on the tests alone.
