# Deployment

Everything runs on Cloudflare, under one account. This branch's site deploys from
`deploy-cn` with GitHub Actions. The API still deploys from `main` when a push
touches its inputs.

## The site

A Worker with static assets (`wrangler.jsonc`: `joey-blog`, serving `./dist`),
deployed by `.github/workflows/deploy-cn.yml` from the repository root. The
workflow runs on a push to `deploy-cn` and on `workflow_dispatch`. It does not
run on a push to `main`. A manual run checks out the branch you select, and the
job deploys only when that ref is `deploy-cn`.

- build command `pnpm build`, deploy command `npx wrangler deploy --name joey-blog`;
- `CLOUDFLARE_API_TOKEN` is a repository secret. The account in the workflow is
  `d155b2ea207551a0cf60e11877e2cc8a`;
- the workflow does not set `MOMENTS_API_TOKEN`, so the build reads the committed
  `data/` backup rather than the API. It does not set `VITE_MAPBOX_TOKEN` or
  `MAPBOX_STATIC_TOKEN`; without them the map pages' placeholders are left out.
  GitHub Actions sets `CI`, which turns on the Moments' share cards;
- each run redraws the share cards. The workflow does not keep
  `node_modules/.astro/share-cards` between jobs.

A push to `deploy-cn` publishes https://blog.xiaolongge.online on the existing
`joey-blog` Worker. The workflow is not invoked by the API's `DEPLOY_HOOK_URL`.

`issues-to-posts.yml` commits generated posts with `GITHUB_TOKEN`. That push does
not start other workflows, so when a post file on `deploy-cn` changed it
dispatches this same Deploy CN workflow with `--ref deploy-cn`. The job still
deploys only that ref. Writing an issue does not deploy `main`. See
[writing.md](writing.md).

The custom domain `hyoban.cc` and the image origin `image.hyoban.cc` (the R2 bucket)
are on the same zone, which needs **Images transformations** enabled: the site asks it
for resized photos and video posters ([assets.md](assets.md)).

## The API

`apps/api`, at https://hyoban-cc-api.hyoban.workers.dev, also deployed by Workers
Builds:

- root directory `apps/api`, installing from the repository root, deploy command
  `pnpm run deploy`, which applies new D1 migrations (`migrations/`) before it deploys
  the code that needs them; the build's API token needs D1 Edit, and a failing
  migration stops the deploy;
- it builds only for pushes to `main` touching `apps/api/`, `packages/data-spec/`,
  `packages/trip-map/` or `pnpm-lock.yaml`, so keep such changes compatible with the
  app already installed on the phone;
- secrets, set with `wrangler secret put <name> --config apps/api/wrangler.jsonc`:

  | Secret               | What                                                     |
  | -------------------- | -------------------------------------------------------- |
  | `API_TOKENS`         | comma-separated bearer tokens for writes, drafts, export |
  | `DEPLOY_HOOK_URL`    | the site's deploy hook, called after a write it shows    |
  | `MAPBOX_TOKEN`       | Mapbox Directions, for the trips' drive routes           |
  | `TELEGRAM_BOT_TOKEN` | the bot that posts new Moments to the Telegram channel   |

- bindings in `apps/api/wrangler.jsonc`: D1 `DB` (`hyoban-cc`, APAC) and R2 `BUCKET`
  (`blog-images`), and a cron trigger every 15 minutes;
- vars there too: `TELEGRAM_CHAT_ID`, the channel, whose bot must be an admin allowed
  to post and delete, and `DIVISIONS_URL`, DataV's GeoAtlas, where a new place's
  province, city and district are looked up.

The Worker is minified and has observability on, so its logs are kept in the
dashboard; they stream with `npx wrangler tail hyoban-cc-api`.

## GitHub Actions

| Workflow              | When                                                            | Does                                                                                                                                 |
| --------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `verify.yml`          | push to `main`, PRs, weekly                                     | `pnpm test`, `pnpm check`, Moment audits, `pnpm build`; the Android app's unit tests and debug build                                 |
| `data-backup.yml`     | every six hours, by hand                                        | the API's export into `data/`, committed to `main` when it changed                                                                   |
| `r2-backup.yml`       | push to `main`, by hand                                         | a snapshot of the R2 bucket, in Git LFS on the `r2-backup` branch                                                                    |
| `deploy-cn.yml`       | push to `deploy-cn`, by hand                                    | build the site and deploy the `joey-blog` Worker; any other ref is skipped                                                           |
| `issues-to-posts.yml` | the owner's issues, comments, and workflow edits on `deploy-cn` | write labeled issues into `src/content/posts/` on the checked-out branch, then dispatch Deploy CN when a post on `deploy-cn` changed |

`verify.yml` audits every Moment on a push, only the changed Moments' alt text on a
PR, and on its weekly run also checks every referenced R2 object (`moments:audit
--remote`). The workflows run Node 24; the repository pins no Node version, so Workers
Builds uses its own default.

`r2-backup.yml` checks out the existing `r2-backup` branch and commits to it, so that
branch has to exist, and the snapshot counts against the repository's Git LFS storage.

Repository secrets: `CLOUDFLARE_API_TOKEN` for `deploy-cn.yml`, `MOMENTS_API_TOKEN`
(one of the API's `API_TOKENS`) for the data backup, and `R2_ACCESS_KEY_ID` /
`R2_SECRET_ACCESS_KEY` for the R2 backup. `deploy-cn.yml` does not receive
`MOMENTS_API_TOKEN`.

## Recovering from a bad write

The data backup in `data/`, the R2 snapshot on the `r2-backup` branch and D1's 30 days
of Time Travel are the way back. `vp run data:import --remote` restores `data/` over
the deployed database ([data.md](data.md)).

## Setting it up from nothing

`deploy-cn.yml` publishes this branch's site from the committed backup. It does not
set `MOMENTS_API_TOKEN` and it does not use a Workers Builds deploy hook. The API
below is a separate Worker and still deploys from `main`.

1. In the account `src/data/asset-config.json` names, create the R2 bucket
   `blog-images` and connect `image.hyoban.cc` to it.
2. `wrangler d1 create hyoban-cc --location apac`, and put the new id in
   `apps/api/wrangler.jsonc`.
3. Create the Telegram bot and make it an admin of the channel.
4. Set the API's secrets, all but `DEPLOY_HOOK_URL`, connect `apps/api` to Workers
   Builds as above and push to `main`.
5. Restore the records with `vp run data:import --remote` ([data.md](data.md)).
6. Set the `CLOUDFLARE_API_TOKEN` repository secret and push to `deploy-cn`. That
   runs `.github/workflows/deploy-cn.yml` and deploys the existing `joey-blog`
   Worker. Do not add a Workers Builds project named `hyoban-cc`.
7. A manual deploy is `workflow_dispatch` on `deploy-cn.yml`, with the branch set
   to `deploy-cn`. GitHub lists that action from the default branch, so the same
   file is on `main`; its triggers still do not deploy `main`.
8. In GitHub, set the other repository secrets above and create the `r2-backup` branch.

## The Android app

Not deployed anywhere: build the release APK with `./gradlew :app:assembleRelease` in
`apps/android` and install it on the phone with `adb install -r`
([its README](../apps/android/README.md)). Its API token is set on its settings page.
