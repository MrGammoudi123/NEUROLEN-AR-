# Free hosting

`npm run build` produces `dist/` (static files, relative paths). Camera and service worker need **HTTPS** or localhost.

| Host | Steps |
| --- | --- |
| GitHub Pages | Repo → Settings → Pages → Source: *GitHub Actions*. Then Actions → *Deploy to GitHub Pages* → *Run workflow* (manual on purpose). |
| Netlify | Build command `npm run build`, publish directory `dist`. |
| Cloudflare Pages / Vercel | Framework "Vite", output `dist`. |

The largest file is about 14 MB (WASM), within the per-file limits of these hosts as far as known; check current limits.

Embedding: the frame needs `allow="camera"`. Without it the app explains the problem and links to the standalone page.

Check after deploying: camera starts; Settings → Diagnostics shows `pipeline worker · GPU` (or CPU); Settings → Download for offline use completes.

## Applying the V2 branch to GitHub
The deliverable includes `release/neurolens-v2.bundle`:
```bash
git clone https://github.com/MrGammoudi123/NEUROLEN-AR- && cd NEUROLEN-AR-
git fetch /path/to/neurolens-v2.bundle neurolens-v2:neurolens-v2
git push origin neurolens-v2      # then open a pull request against main
```
