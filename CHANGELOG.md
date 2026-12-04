# Changelog

Notable changes to the Threads Analytics dashboard and macOS app, newest first. The website is not included.

## 1.1.0

### New

- Year in review plays your year on Threads as a story: posts, active days and your longest streak, total views and engagement, your biggest month, top posts, current followers, posting habits and a Threads persona, ending on a summary card. Pick a layout (Classic, Minimal or Threads), a colourway and a summary card style, then save the story as a video with its own soundtrack, or the summary card as an image. Everything is recorded in your browser and nothing is uploaded. ([#80](https://github.com/ridemountainpig/threads-analytics/pull/80))
- Unreplied lists every comment still waiting for your reply across posts from the last 7, 30 or 90 days, so a new reply under an older post doesn't slip by. Sort by newest, waiting longest or most replies in the thread, and open each one on Threads to reply. It sits right after Today in the sidebar; on phones it takes the second tab and Posts moves into More. ([#76](https://github.com/ridemountainpig/threads-analytics/pull/76))

### Maintenance

- Dependency updates, including the Next.js 16.5.0 security fix. ([#81](https://github.com/ridemountainpig/threads-analytics/pull/81))

## 1.0.1

### New

- The MCP server can tell an agent how today is going, return every part of a thread, and compare one post with your other posts, using the same numbers as the Today and Posts pages. ([#66](https://github.com/ridemountainpig/threads-analytics/pull/66))

### Improved

- Best posting hours leave out posts that are still growing and only list hours that clearly beat your typical post, so there can be fewer than three, or none. Each hour shows how many posts back it, and Today says when no hour stands out yet. ([#64](https://github.com/ridemountainpig/threads-analytics/pull/64))
- When a sync was missed, the Followers card on Today says which day the change is counted from, such as "Change since Nov 1". ([#71](https://github.com/ridemountainpig/threads-analytics/pull/71))

### Fixed

- The Followers card on Today no longer shows an outdated follower count as followers lost. ([#70](https://github.com/ridemountainpig/threads-analytics/pull/70))
- The first visit to Today after a quiet stretch no longer shows replies and reply insights from hours earlier. ([#71](https://github.com/ridemountainpig/threads-analytics/pull/71))

### Maintenance

- Dependency updates, including Next.js 16.4.3. ([#67](https://github.com/ridemountainpig/threads-analytics/pull/67), [#68](https://github.com/ridemountainpig/threads-analytics/pull/68))

## 1.0.0

The Mac app and the Docker image now release together under one version.

### New

- Docker images are tagged with each release's version, such as `1.0.0`, plus `1.0` and `1` for the newest release in that line, so a deployment can pin one instead of `latest`. ([#63](https://github.com/ridemountainpig/threads-analytics/pull/63))
- Deployments running a release image show its version in the sidebar and Settings instead of a commit hash. ([#63](https://github.com/ridemountainpig/threads-analytics/pull/63))

### Maintenance

- Dependency updates, including Next.js security fixes. ([#59](https://github.com/ridemountainpig/threads-analytics/pull/59))

## 0.1.2

### New

- See the replies you wrote today on Today, including ones under other accounts' posts, with each reply's views, likes and replies. Filter by others' posts or your own. ([#60](https://github.com/ridemountainpig/threads-analytics/pull/60))
- Overall performance today splits your account's views today into the estimated share from posts and the rest, with today's post count and average views per post. ([#60](https://github.com/ridemountainpig/threads-analytics/pull/60))
- Self-host with Docker Compose: one file runs the dashboard next to PostgreSQL and keeps your data in a volume. ([#61](https://github.com/ridemountainpig/threads-analytics/pull/61))

### Improved

- Received and sent replies share one Replies card, and tapping Awaiting reply opens the received ones. ([#60](https://github.com/ridemountainpig/threads-analytics/pull/60))

### Removed

- Zeabur is no longer a deploy option, since Zeabur is pausing its service. Deploy with Railway, Vercel or Docker Compose instead. ([#61](https://github.com/ridemountainpig/threads-analytics/pull/61))

## 0.1.1

### New

- Choose Light, Dark or Auto appearance from the sidebar or in Settings. Auto follows your system setting. ([#54](https://github.com/ridemountainpig/threads-analytics/pull/54))

### Improved

- Explore heat maps with the keyboard: arrow keys move between cells, and hover, focus or tap shows the details. ([#54](https://github.com/ridemountainpig/threads-analytics/pull/54))
- Chart options such as granularity stay the way you left them. ([#54](https://github.com/ridemountainpig/threads-analytics/pull/54))
- Pages no longer jump when they finish loading, and empty pages suggest a next step, such as widening the date range or syncing. ([#54](https://github.com/ridemountainpig/threads-analytics/pull/54))

### Maintenance

- Dependency updates. ([#45](https://github.com/ridemountainpig/threads-analytics/pull/45), [#53](https://github.com/ridemountainpig/threads-analytics/pull/53))
