# Fiskeapp

Fiskeapp is a web application for registering, viewing and managing fish catches on an interactive map.

The app lets users add catches with information such as location, fishers name, weight, length, bait, date, species and image. Catches are displayed as map pins and can be searched or filtered by name and year.

The project is built with Node.js, Express, leaflet, EJS, Sequelize and MySQL.

## Features

- Interactive fishing map that fills the screen, see [the design](docs/DESIGN.md)
- Register fish catches with:
  - Fishers name
  - Weight
  - Length
  - Bait
  - Date
  - Species
  - Image
  - Map coordinates
- One account for every group and vald, with verified e-mail and password reset
- Groups that only members can see, joined by invitation link
- A sign with a QR code for each vald, where anglers register catches without an account, or join without an invitation
- Days without a catch, which anglers report and the vald sees under "Sesonger"
- Sex, and wild, marked or farmed, on each catch
- Catches shared in a group or a vald, with approval where the vald wants it
- A choice between showing the exact position and hiding it
- Photos without location data, shown only to those who may see the catch
- Unsent catches kept on the phone, shown on every page and sent when there is coverage and the app is open
- Reports about catches, photos, people and how a place is run, in one queue, see [how they are handled](docs/MODERATION.md)
- Blocking, so that two people do not see each other's catches
- A season overview with number of fish, weight and releases by year and species
- Tools for the vald's admins: download the catch list for Excel, and change the name, map area, species and fishing rules
- Member, moderator, admin and owner roles, separate in each group and vald
- Admin moderation of unpublished catches
- Edit and delete catches
- Download everything about yourself, or delete your account, see [privacy](docs/PRIVACY.md)
- Search catches by name and year
- Upload images with Cloudinary
- Site-based routing for different fishing areas, for example:

```txt
/s/kvaestad
```

## Tech Stack

- Node.js
- Express
- EJS
- Sequelize
- MySQL
- bcrypt
- Multer
- Cloudinary
- Leaflet
- Leaflet MarkerCluster
- React and Vite (the new app, under `/app`)

## Installation

Clone the repository:

```bash
git clone https://github.com/offlaff/fiskeapp.git
cd fiskeapp
```

Install dependencies:

```bash
npm install
```

Create a `.env` file in the root folder:

```env
PORT=3000

DB=your_database_name
DB_USERNAME=your_database_user
DB_PASSWORD=your_database_password
DB_HOST=localhost
DB_PORT=3306

APP_URL=http://localhost:5173
INIT_SECRET=your_private_initialization_secret

ADMIN_NAME=Admin
ADMIN_EMAIL=admin@example.com
ADMIN_PASSWORD=your_admin_password

NORTHEAST_LAT=59.462346
NORTHEAST_LNG=6.40663
SOUTHWEST_LAT=59.451664
SOUTHWEST_LNG=6.360802
CENTER_LAT=59.456599116158394
CENTER_LNG=6.3862352690536195

CLOUDINARY_URL=your_cloudinary_url
```

## Database Setup

Create the tables, or bring an existing database up to date. The app no longer changes the database when it starts:

```bash
npm run db:status    # lists what is waiting, changes nothing
npm run db:migrate
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for database changes and releases, and [docs/BACKUP.md](docs/BACKUP.md) for backups.

Earlier versions added duplicate indexes on every start. List them, and remove them after taking a backup:

```bash
npm run db:duplicate-indexes
npm run db:duplicate-indexes -- --apply
```

Add a vald, and name its owner after that person has registered:

```bash
npm run vald:setup -- --slug kvaestad --name Kvæstad --river Suldalslågen
npm run vald:setup -- --slug kvaestad --owner you@example.com
```

Add the fish species every group and vald can use. A vald can choose among them and add its own under "Innstillinger":

```sql
INSERT INTO species (name, createdAt, updatedAt)
VALUES
('Laks', NOW(), NOW()),
('Fjellørret', NOW(), NOW()),
('Sjøørret', NOW(), NOW());
```

## Run the Application

Start the application:

```bash
npm start
```

The app will run on:

http://localhost:3000

The root route redirects to:

/s/kvaestad

### The new app

Accounts, groups, members and shared catches are in the React app in `frontend/`. For development, run it beside the server and open http://localhost:5173/app:

```bash
npm ci --prefix frontend
npm run dev --prefix frontend
```

`npm run build --prefix frontend` builds it, and the server then shows it at http://localhost:3000/app. Set `APP_URL` to the address you use. It is the start of the links in e-mails.

An admin at a vald prints its sign under "QR-kode". The code leads to `/v/<slug>`, which opens the vald's page.

Someone without an account can send a catch from that page (`/app/vald/<slug>/fangst`) when the vald is open to join and approves catches (`canGuestsReport` in `services/accessRules.js`). Such a catch always waits for approval. Rejecting or removing it deletes it, because nobody else has it.

Admins at a vald download the catch list under "Sesonger", and change the vald's name, map area, species and rules under "Innstillinger". The address (slug) cannot be changed there, because it is printed on signs. Downloads and changes are written to `audit_log`. The file leaves out hidden positions unless the admin asks for them.

The old pages under `/s/` still take their map area from the environment variables above, and offer their own three species.

No e-mail service is connected. Outside production, e-mails are printed in the server's terminal.

Photos go to Cloudinary. To try the app without it, set `PHOTO_DIR` to a folder on your computer. It is ignored in production.

`services/accessRules.js` lists what each role may do. Change a rule there, and nowhere else.

### Admin user

the app includes an init route that creates an admin user from the environment variables.

## Tests

The tests need their own MySQL database. They delete its tables, so its name must end in `_test`. The user must also be allowed to create databases, and `mysqldump` and `mysql` must be installed. Build the new app first (`npm run build --prefix frontend`), because the tests check that the server shows it:

```bash
TEST_DB=fiskeapp_test DB_HOST=127.0.0.1 DB_PORT=3306 DB_USERNAME=... DB_PASSWORD=... npm test
```

## Author

Olav K. Bjerga
