# Upgrading

Run these in the folder Harmony was installed in, on the server.

1. **Read "Upgrading" for the new version** in the [changelog](../CHANGELOG.md).
2. **Save the database.**

   ```sh
   scripts/backup.sh
   ```

   Harmony keeps running. The backup lands in `backups/`, readable only by you. It holds every
   message, person and setting, so treat it like the server itself. Uploaded files are not changed
   by an upgrade; `scripts/backup.sh --files` saves them too. Copy backups to another machine if
   they should survive a broken disk.

3. **Get the new version and start it.** Note where you are now, in case you want to go back:

   ```sh
   git rev-parse --short HEAD
   git pull
   scripts/deploy.sh
   ```

   This builds the new version, updates the database and restarts Harmony. Open browser tabs
   reconnect by themselves.

4. **Check it.** `docker compose ps` lists every service as healthy. Then open Harmony and send a
   message.

## Going back

The database can only move forward, so an older version needs the backup from before the upgrade.
Everything written after that backup is lost; `restore.sh` asks first, and saves the current
database before it changes anything.

```sh
scripts/restore.sh backups/harmony-<date>.dump
git checkout <the version from step 3>
scripts/deploy.sh
```

`git checkout <version>` puts the files back to that version without deleting the newer one;
`git checkout main` returns to it.

Never run `docker compose down -v`: it deletes the database and the uploaded files.
