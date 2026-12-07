# Schedule Assistant class reminders

The homeserver reads the latest public timetable and ISA Updates feed. Each device can opt in to class starts, class endings, school announcements, and ISA Updates. Class starts and endings have separate lead times, both defaulting to five minutes. Existing subscriptions keep their class-start alerts. The service uses Belize school time and treats combined periods as one lesson. If the timetable source is unreachable, it waits for a fresh check before sending.

Run from the checkout on the homeserver with Node 24 and pnpm. Use a persistent directory for the key file and database. The private VAPID key stays on the homeserver. Keep it across deployments so existing subscriptions remain valid.

```sh
pnpm --dir reminders --ignore-workspace install --frozen-lockfile
install -d -m 700 "$HOME/.local/share/isa-reminders"
(
  umask 077
  set -C
  cd reminders
  node --input-type=module -e 'import {generateVAPIDKeys} from "web-push"; process.stdout.write(JSON.stringify(generateVAPIDKeys()))' > "$HOME/.local/share/isa-reminders/keys.json"
)
```

Run `node reminders/server.mjs` in a persistent systemd service with `Restart=on-failure` and these environment settings.

| Variable | Value |
| --- | --- |
| `ISA_PUSH_ORIGINS` | Production Schedule Assistant origin, without the project path. For a separate preview, add its origin separated by a comma. |
| `ISA_PUSH_KEYS` | Absolute path to the generated key file |
| `ISA_PUSH_DB` | Absolute path to `reminders.sqlite` in the persistent directory |
| `ISA_PUSH_PORT` | Loopback port, default `47826` |
| `ISA_PUSH_PATH` | Backend request path, default `/schedule-reminders` |
| `ISA_PUSH_CONTACT` | Optional HTTPS site URL or mailto contact for Web Push |

Use an unused route on the homeserver’s public HTTPS proxy or Tailscale Funnel and forward that route to the loopback port. If the proxy strips the route, set `ISA_PUSH_PATH=/`. Check the public route with a GET containing the exact app origin in its `Origin` header. It should return the public key and the matching `Access-Control-Allow-Origin` header. Set the GitHub Actions repository variable `VITE_REMINDERS_URL` to the full HTTPS route and build Pages. A local build can read the same value from its environment.

On each phone, open the installed app, choose alert types in **Settings → Notifications**, and grant notifications. Close the app before a known class and verify that each enabled alert arrives at its chosen lead time. Tap it to confirm it opens Schedule or ISA Updates. Turn off notifications in Settings and confirm that the device is removed.
