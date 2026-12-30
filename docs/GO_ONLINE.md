# Put the server online

A guide for the first setup and for later. It is written for Windows PowerShell. Do the steps in this
order. Type all commands in the top folder of the project.

What you build here:

- **Supabase** keeps the logins and the database: players, coins, matches, deals.
- **Fly.io** runs the game server, on exactly one machine in Frankfurt.

**Before the launch this is only for us and invited testers.** Prices and rewards are placeholders,
and all coins and items may be reset before the launch. Tell testers that.

## Always start with the newest version

Some of these commands change the online database, and they use the code that is in your folder. So
**before steps 3 and 6, and before "Change a setting" and "Go back one version"**, run this:

```powershell
git switch main
git pull
git status
```

The last lines must say `Your branch is up to date with 'origin/main'` and
`nothing to commit, working tree clean`. If they do not, stop and ask. With the code of an unfinished
branch, the online database can get changes that do not fit any more later.

## What must stay secret

| Secret: only in your `.env` file, at Fly.io and at GitHub | Not secret: the app has them too |
|---|---|
| The connection string, because it contains the database password | The project URL (`https://….supabase.co`) |
| The secret key (`sb_secret_…`) | The publishable key (`sb_publishable_…`) |
| The Fly.io token | The address of the server (`https://….fly.dev`) |
| Every pool file with deals (`.jsonl`) | The certificate file |

- Never paste a secret into a chat (also not with Claude), an issue, an email or a file of this repo.
  Do not make screenshots of them.
- If a secret did get out, replace it at once. See "If a secret got out" at the end.

## 1. Create the Supabase project

1. Sign up on [supabase.com](https://supabase.com) and create a new project.
2. As the region, choose **Central EU (Frankfurt)**. It cannot be changed later.
3. Let Supabase generate the database password and copy it. **Use only letters and digits.** If it has
   other characters, generate another one, because they cause trouble in the connection string.
4. Wait until the project is ready.

### Turn on guests

Open [Authentication > Sign In / Providers](https://supabase.com/dashboard/project/_/auth/providers)
and turn on **anonymous sign-ins**. Save.

### Check the signing keys

The server can only check logins that are signed with a modern key.

1. Find the project URL (step 2 below says where). Open this address in your browser, with your own
   project in it: `https://YOUR-PROJECT.supabase.co/auth/v1/.well-known/jwks.json`
2. You should see text with `"alg":"ES256"` or `"alg":"RS256"`. Then everything is fine.
3. If you only see `{"keys":[]}`, open
   [the page with the JWT signing keys](https://supabase.com/dashboard/project/_/settings/jwt). Click
   **Migrate JWT secret**, then **Rotate keys**. Open the address again. It can take about 20 minutes
   until the new key shows up.

## 2. Collect the settings in one file

The file `packages\db\.env` stays on your computer. Git ignores it.

1. Create it and open it in Notepad:

   ```powershell
   Copy-Item packages\db\.env.example packages\db\.env
   notepad packages\db\.env
   ```

   If you already have that file, do not run the first line. Only add what is missing.

2. Fill in the four values. Write each one directly after the `=`, without spaces or quotes.

   | Name | Where to find it in Supabase |
   |---|---|
   | `DATABASE_URL` | Click **Connect** at the top, choose **Session pooler** and copy the connection string. It must contain `:5432`, not `:6543`. Replace `[YOUR-PASSWORD]`, with its brackets, by the database password. |
   | `DATABASE_CA_CERT` | See the next point. |
   | `SUPABASE_URL` | In the same **Connect** window, or under **Integrations > Data API**. It looks like `https://….supabase.co`. |
   | `SUPABASE_SECRET_KEY` | [Settings > API Keys](https://supabase.com/dashboard/project/_/settings/api-keys). Take the **secret** key, which starts with `sb_secret_`. |

3. The certificate makes sure that the server really talks to your database. Open
   [the database settings](https://supabase.com/dashboard/project/_/database/settings), find **SSL
   Configuration** and click **Download certificate**. Then run this, with the name of the file that
   you downloaded:

   ```powershell
   [Convert]::ToBase64String([IO.File]::ReadAllBytes("$HOME\Downloads\prod-ca-2021.crt")) | Set-Clipboard
   ```

   You see nothing, but the text is now in your clipboard. Paste it after `DATABASE_CA_CERT=`. It is
   one very long line.

4. Save the file and close Notepad.

On the same page as the certificate you can also turn on **Enforce SSL on incoming connections**. Our
server always encrypts, so turn it on.

## 3. Test the settings and prepare the database

First get the newest version, see "Always start with the newest version" above. Then:

```powershell
pnpm install
node --env-file=packages/db/.env apps/server/src/release.ts
```

This checks all settings and creates or updates the tables. You should see:

```
The settings are complete, and the database is up to date.
```

Otherwise it says what is wrong. It never shows a value, so you can pass on the message:

| Message | What to do |
|---|---|
| A list of settings | Correct those lines in `packages\db\.env`. |
| `28P01` | The database password is wrong. |
| `ENOTFOUND`, `ECONNREFUSED` or `CONNECT_TIMEOUT` | The host in `DATABASE_URL` is wrong, your internet is down, or the project is paused. |
| `SELF_SIGNED_CERT_IN_CHAIN` or `UNABLE_TO_VERIFY_LEAF_SIGNATURE` | `DATABASE_CA_CERT` is not the certificate of this project. |
| `A migration was skipped, …` | Somebody updated this database from an unfinished branch. Stop here and ask. |
| `XX000` | Mostly a wrong user name. Copy the connection string again. |

## 4. Load the deals

You need a pool file. If you have none, this creates one. It takes a while, and you can stop it and
start it again:

```powershell
pnpm --filter @solitaire-clash/solver generate-pool --count 50000
```

The file is `packages\solver\pools\draw-1.jsonl`. **It is secret:** whoever has it can see the hidden
cards of every match. Keep a copy in a safe place, you need it again in step 7. Do not use the small
file `dev-draw-1.jsonl`, which is only for tests.

```powershell
pnpm --filter @solitaire-clash/server import-deals packages/solver/pools/draw-1.jsonl
```

You should see `Added 50000 new deals. 0 were already there.` You can run it again without harm.

## 5. Set up Fly.io

1. Sign up on [fly.io](https://fly.io) and add a payment method.
2. Install the command line tool. Close PowerShell afterwards and open it again.

   ```powershell
   powershell -Command "iwr https://fly.io/install.ps1 -useb | iex"
   ```

3. Log in. A browser window opens.

   ```powershell
   fly auth login
   ```

4. Choose a name for the server. It must be unique at Fly.io, uses only small letters, digits and `-`,
   and becomes part of the public address. Then create the app:

   ```powershell
   $app = "your-own-name"
   fly apps create $app
   ```

   **PowerShell forgets `$app` when you close it.** Type the first line again in every new window.

5. Send the settings to Fly.io. This reads them from the file, so they do not end up in the history of
   PowerShell:

   ```powershell
   cmd /c "fly secrets import --stage --app $app < packages\db\.env"
   fly secrets list --app $app
   ```

   The list shows the four names, never the values.

## 6. The first deploy

Get the newest version first, see "Always start with the newest version".

```powershell
fly deploy . --config apps/server/fly.toml --app $app --ha=false
```

Do not forget `--ha=false`. Without it Fly.io creates two machines, but the matches live in the memory
of one. The command takes some minutes: it builds the server, updates the database and then starts.

Check it:

```powershell
fly status --app $app
Invoke-RestMethod "https://$app.fly.dev/health"
```

You should see **exactly one machine** with the state `started`, and `ok`.

- **Two machines?** `fly scale count 1 --app $app`
- **The address is not found?** Wait some minutes. Then look at `fly ips list --app $app`. If the list
  is empty, run `fly ips allocate-v4 --shared --app $app` and `fly ips allocate-v6 --app $app`.
- **Anything else?** See "Read the logs" below.

## 7. Play a test match

This plays whole matches over the internet and checks every answer. It uses four real guests and
deletes them afterwards. The key here is the **publishable** one, which is not secret.

```powershell
$env:SUPABASE_URL = "https://YOUR-PROJECT.supabase.co"
$env:SUPABASE_PUBLISHABLE_KEY = "sb_publishable_..."
$env:CHECK_POOL_FILE = "packages/solver/pools/draw-1.jsonl"
pnpm server:check "https://$app.fly.dev"
pnpm server:check "https://$app.fly.dev" timeLimit
pnpm server:check "https://$app.fly.dev" bestOf3
```

Each one should end with `All checks passed.` Supabase allows only a limited number of new guests per
hour (30 from the same internet connection, unless you change it), and each check needs four. If one
fails in the middle, some guests can stay behind. They do no harm.

Afterwards, so that these do not disturb other tests:

```powershell
Remove-Item Env:SUPABASE_URL, Env:SUPABASE_PUBLISHABLE_KEY, Env:CHECK_POOL_FILE
```

Two more things need the app with its real login:

- Collect some coins, run `fly apps restart $app`, and look whether the coins are still there.
- Finish a match between two phones on **mobile data**, not on Wi-Fi.

Give the project URL, the publishable key and the server's address to whoever builds the app. Nothing
else.

## 8. Turn on the automatic deploy

From then on, every merge into `main` that changes the server puts it online, after all checks have
passed. A change to the app alone does not restart the server.

1. Create a token that can only deploy this one app. The command puts it into your clipboard and does
   not show it. The token is valid for a year; then you need a new one.

   ```powershell
   fly tokens create deploy --app $app --name github --expiry 8760h | Set-Clipboard
   ```

2. On GitHub, open the repo, then **Settings > Environments > New environment**. Name it `production`.
3. Under **Deployment branches and tags**, choose **Selected branches and tags** and add the branch
   `main`. Then nothing else can get the token.
4. Under **Environment secrets**, add `FLY_API_TOKEN` and paste the token. Then remove it from your
   clipboard. If Windows keeps a clipboard history (press the Windows key and V), clear it there too.
   Do the same after copying the database password or the secret key.

   ```powershell
   Set-Clipboard "empty"
   ```

5. Open **Settings > Secrets and variables > Actions**, choose **Variables** (not Secrets) and add
   these two under "Repository variables":

   | Name | Value |
   |---|---|
   | `FLY_APP` | The name of your app |
   | `DEPLOY_SERVER` | `true` |

6. The next merge into `main` deploys once in any case, because GitHub does not know about your deploy
   by hand. Look at it under **Actions**. The step "Deploy the server" must be green.

To turn it off, set `DEPLOY_SERVER` to `false`.

If the step is red and says `main has a newer commit`, nothing is wrong: the run of that newer commit
puts everything online. For any other error, look at the log, and do not only click "Re-run".

**Every deploy ends the running matches without a result.** Nobody loses anything, but it is annoying.
So merge changes to the server when nobody plays.

## Read the logs

```powershell
fly logs --app $app
```

This goes on until you press Ctrl+C. Good lines are `Game server listening on port 2567` at the start
and `The server has stopped.` at the end. The logs contain no passwords, seeds or tokens. They can
contain the ids of players and matches, so do not post them in public.

| Line | What it means |
|---|---|
| `Refusing to start. …` | The line says why. Fly.io tries again some times. Correct it as in step 3, then send the settings again. |
| `The database has no deals, …` | Step 4 is missing. No restart needed afterwards. |
| `The database cannot be reached yet. Trying again` | A short outage. If it stays, look at the Supabase dashboard. |
| `A valid login was refused, because the database has no such user` | `DATABASE_URL` belongs to another Supabase project than `SUPABASE_URL`. It also comes, rarely, when somebody has just deleted their account. |
| `Could not load the signing keys` | Supabase did not answer. Check `SUPABASE_URL`. |
| `Stopping took too long, …` | The server could not save everything within 25 seconds. The last matches may be missing. |

If nobody can log in although nothing is in the logs, check the signing keys (step 1).

If nobody plays for about a week, Supabase pauses a project on its free plan. Then open the Supabase
dashboard and restore it.

## Change a setting

1. Get the newest version of the code, see "Always start with the newest version".
2. Change the setting in `packages\db\.env`.
3. Run step 3 of this guide again. It must say that the settings are complete.
4. Send the settings to Fly.io. This restarts the server and ends running matches:

   ```powershell
   cmd /c "fly secrets import --app $app < packages\db\.env"
   ```

## Go back one version

If a new version is broken:

1. Set `DEPLOY_SERVER` to `false` on GitHub (step 8). Otherwise the next merge brings it back.
2. Get the newest version of the code, see "Always start with the newest version".
3. List the versions. The newest is at the top, and its image (`registry.fly.io/…`) is the broken one.
   Go down to the first line with the status `complete` and a **different** image. Copy that image.
   The line right below the newest can have the broken image too, because changing a setting also makes
   a new line.

   ```powershell
   fly releases --image --app $app
   ```

4. Put that one online:

   ```powershell
   fly deploy . --config apps/server/fly.toml --app $app --ha=false --image registry.fly.io/THE-IMAGE
   ```

5. When the repair is ready, **first** set `DEPLOY_SERVER` back to `true` and **then** merge it. The
   other way round it would not go online. Look under **Actions** whether it worked.

**This changes the server, not the database.** Changes to the tables stay, and nothing is lost. The
version before works with the newer tables, because every migration is written that way (see
`packages/db/README.md`). Going back **more than one** version is not safe without asking first.
Never delete tables or edit them by hand to "undo" a migration.

If the update of the database itself fails, the deploy stops and the old version simply goes on. You
do not need to go back.

## Costs

Look at the current prices before you start, and again after the first week:

- Fly.io: [fly.io/docs/about/pricing](https://fly.io/docs/about/pricing/). We use one
  `shared-cpu-1x` machine with 512 MB that runs all the time, and some traffic.
- Supabase: [supabase.com/pricing](https://supabase.com/pricing). Also look there whether your plan
  includes backups. Without backups, a deleted database is gone.

## If a secret got out

| What | What to do |
|---|---|
| Database password | [Database settings](https://supabase.com/dashboard/project/_/database/settings) > reset the password. Then "Change a setting". |
| `sb_secret_…` | Create a new secret key in [Settings > API Keys](https://supabase.com/dashboard/project/_/settings/api-keys). "Change a setting", then delete the old key. |
| Fly.io token | `fly tokens list --app $app`, then `fly tokens revoke` with its id. Then step 8, points 1 and 4. |
| Pool file | The deals in it are no longer fair. Do not start ranked matches with them. Ask for new deals. |

## Checked and not checked

Written on 30 December 2026. These facts come from the official documentation or, where it was silent,
from the source code of `flyctl` and Supabase Auth: the connection strings and what supports IPv4, the
certificate, the limits for guests, the pausing, the signing keys, the release command, `--ha`, the
`secrets`, `tokens` and `releases` commands, and the environments of GitHub.

Nobody has done these steps yet. In particular, these are **not** checked:

- the exact words and places of buttons at Supabase, GitHub and Fly.io, which change often
- the name of the certificate file
- whether Fly.io runs the update of the database again when you go back one version. It does no harm
- what Supabase's pooler answers to a wrong user name (`XX000` is a guess)
- whether Fly.io gives a new app its public addresses by itself on the first deploy
