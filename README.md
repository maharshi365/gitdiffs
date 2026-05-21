# GitHub Diffs Code View Extension

Chrome extension that replaces GitHub pull request `/files` diff pages with the vanilla JS code view renderer from [`@pierre/diffs`](https://diffs.com/docs#codeview).

## Build

```bash
npm install
npm run build
```

## Load In Chrome

1. Open `chrome://extensions`.
2. Enable Developer mode.
3. Click **Load unpacked**.
4. Select the generated `dist` directory.

## Behavior

- Activates only on `https://github.com/*/*/pull/*/files*` and `https://github.com/*/*/pull/*/changes*`.
- Fetches the pull request `.patch` URL with GitHub credentials.
- Uses an extension background service worker for patch fetching so GitHub's redirect to `patch-diff.githubusercontent.com` is not blocked by content-script CORS.
- Parses patch data with `parsePatchFiles`.
- Replaces GitHub's diff container with `FileDiff` components.
