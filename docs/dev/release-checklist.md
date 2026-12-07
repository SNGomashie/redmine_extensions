# Release checklist

Steps for each release, in order. Run the commands inside the devcontainer.

## 1. Version

- [ ] Pick the new version (Semantic Versioning).
- [ ] Set `version` in `package.json`, then run `npm install --package-lock-only` so `package-lock.json` matches.
      The manifest takes its version from `package.json`.

## 2. Changelog

- [ ] In `CHANGELOG.md`, rename "Unreleased" to `[<version>] - <YYYY-MM-DD>` and add an empty "Unreleased" above it.
- [ ] Check that every user-facing change since the last release is listed.

## 3. Checks and package

- [ ] `tools/check.sh` is green (everything, e2e included).
- [ ] `npm run package` writes `dist/boards-for-redmine-<version>-chrome.zip` and `-firefox.zip`.

## 4. Firefox smoke test

Firefox is not covered by the automated tests. Check it by hand with the packaged zip, against the devcontainer
Redmine (`http://localhost:3020`, project `boards-demo`, user `alice` / `alice-password`).

- [ ] Load `boards-for-redmine-<version>-firefox.zip` from `about:debugging#/runtime/this-firefox` ("Load Temporary
      Add-on…").
- [ ] Options: add `http://localhost:3020`, allow access when Firefox asks. The site shows in the list.
- [ ] API key: sign in to Redmine as `alice` and open any page. The options page shows "From Redmine (alice)".
      "Test connection" says "Connected as". Copy the key from Redmine ("My account" > "API access key" > "Show"),
      then close every Redmine tab. "Forget key", paste the copied key, "Save key": it shows "Pasted". (A Redmine
      page loaded meanwhile reads the key again and shows "From Redmine".)
- [ ] Board: open `boards-demo`. The "Kanban" tab follows "Issues". The board shows columns, lanes and cards.
- [ ] Filters: pick a tracker, "Apply". Only its cards stay and the URL has `rb_tracker`. "Clear" brings all back.
- [ ] Closed issues: pick "Last 90 days", "Apply". "Closed long ago" joins "Closed recently" and the URL has
      `rb_closed=90`. "None" hides both.
- [ ] Drag: drag a card with the mouse to another column. It stays there after a reload, and the issue history has
      the change.
- [ ] Touch: in Responsive Design Mode (Ctrl+Shift+M) with touch simulation on, press and hold a card, then drag it
      to another cell. A quick swipe scrolls instead.
- [ ] Popup: rest the mouse on a card. Its details show after a moment and hide when the mouse leaves.
- [ ] Settings: "Settings" on the board, untick a status, "Save". Its column leaves the board and stays hidden after
      a reload. Tick it again.
- [ ] Column order: "Settings" on the board, move "Resolved" up once, "Save". Resolved is the second column and stays
      there after a reload. "Redmine order", "Save" puts it back.
- [ ] Closed default: "Settings" on the board, "Closed issues shown" "Last 90 days", "Save". "Closed long ago" shows
      without a reload and the filter's first option reads "Default (90 days)". Set it back to "Last 14 days".
- [ ] The browser console shows no errors from the extension.

## 5. Tag

- [ ] Open a pull request with the version bump and changelog, titled `chore: release <version>`. `main` only takes
      squash-merged pull requests with green checks.
- [ ] After the merge, update local `main` and tag the squash-merge commit:
      `git tag -a v<version> -m "v<version>"`, then `git push origin v<version>`.
- [ ] The tag starts the release workflow (`.github/workflows/release.yml`): full CI, version and CHANGELOG check,
      package, `SHA256SUMS`, provenance attestation, then the GitHub release. Check that it is green and that the
      release has both zips and `SHA256SUMS`.
- [ ] If it failed before publishing (for example, the tag is not the `package.json` version): fix it in a pull
      request, delete the tag (`git push origin :refs/tags/v<version>`, then `git tag -d v<version>`) and tag again.
