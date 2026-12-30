# Self-hosting the webapp

rom-weaver is a static webapp. The browser-facing URL must use HTTPS (except for localhost). A subdomain or subpath works.

Host it on its own HTTPS subdomain or under a dedicated path such as `https://example.com/rom-weaver/`. A subdomain is the safest choice; a subpath is also supported because the build uses relative asset URLs and registers its service worker with a relative scope.

Do not mount rom-weaver at the root of an origin that also serves other apps. At the root, its service worker can control every path on that origin. Under `/rom-weaver/`, it controls only that path.

<!-- START doctoc -->
## Table of contents

- [Docker](#docker)
  - [Run the published image](#run-the-published-image)
    - [Make certificates readable](#make-certificates-readable)
  - [Run with Compose](#run-with-compose)
  - [Store ROMs and saves on the server](#store-roms-and-saves-on-the-server)
  - [Seed default settings](#seed-default-settings)
  - [Preset your server](#preset-your-server)
- [Static files](#static-files)
  - [Download a release ZIP](#download-a-release-zip)
  - [Build static files from source](#build-static-files-from-source)
- [Cross-origin isolation](#cross-origin-isolation)
- [Service worker and subpaths](#service-worker-and-subpaths)
- [Host integration](#host-integration)

<!-- END doctoc -->

## Docker

### Run the published image

The image is nginx on Ubuntu with the built app in it. Run it behind an HTTPS reverse proxy, or locally on port 8080:

```bash
docker run --detach --name rom-weaver-webapp \
  --publish 8080:8080 \
  --volume "$PWD/data:/data" \
  ghcr.io/rom-weaver/rom-weaver-webapp:latest
```

The `/data` folder is optional. It turns on [storage for ROMs and saves](#store-roms-and-saves-on-the-server).

Check it with `curl http://localhost:8080/health`. Stop and remove it with:

```bash
docker rm --force rom-weaver-webapp
```

For standalone HTTPS, mount a certificate pair and set `HTTPS_PORT`:

```bash
docker run --detach --name rom-weaver-webapp \
  --publish 8443:8080 \
  --env HTTPS_PORT=8443 \
  --volume "$PWD/certs:/certs:ro" \
  ghcr.io/rom-weaver/rom-weaver-webapp:latest
```

Place `fullchain.pem` and `privkey.pem` in `./certs`, make them [readable by the server user](#make-certificates-readable). Then open `https://localhost:8443/`. With neither file, the image generates a self-signed certificate for local testing only. With only one, the container does not start.

#### Make certificates readable

The container starts as root and copies the certificate and key for the server. It then runs the server as `PUID`:`PGID` (1000:1000 by default). A `privkey.pem` that only root can read therefore works as it is. After each renewal, restart the container.

With `docker run --user`, or rootless Docker and user namespace remapping, the container cannot do that. Give the user it runs as its own copy. Do not make the key readable by everyone:

```bash
sudo install -d -m 0700 -o 1000 certs
sudo install -m 0400 -o 1000 \
  /path/to/fullchain.pem /path/to/privkey.pem certs/
```

If that user cannot read both files, the container stops. The message is `HTTPS_CERT and HTTPS_KEY must point to readable certificate files`.

### Run with Compose

Download the [Docker Compose template](https://github.com/rom-weaver/rom-weaver/blob/main/docker-compose.yml) into a new directory, then start the published image:

```bash
mkdir -p rom-weaver-compose
cd rom-weaver-compose
curl --fail --location --proto '=https' --tlsv1.2 \
  --output docker-compose.yml \
  https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/docker-compose.yml
docker compose pull
docker compose up --detach
curl --fail --silent --show-error http://localhost:8080/health
```

Only Docker with Compose 2.24.0 or later is required. Older versions reject the template's optional `env_file`. For a source build, clone the repository and run `docker compose up --build --detach` there. Docker installs Rust, WASI SDK, Binaryen, and Node.js. The first WASM build takes several minutes.

To use another host port:

```bash
PORT=3000 docker compose up --detach
```

The container serves HTTP on port 8080. Configure your HTTPS proxy with a browser-trusted certificate. For an Nginx subpath route, set `BASE_PATH` on the container to the same prefix and proxy to it:

```bash
BASE_PATH=/rom-weaver/ docker compose up --detach
```

```nginx
location = /rom-weaver {
    return 308 /rom-weaver/$is_args$args;
}

location /rom-weaver/ {
    client_max_body_size 128m; # Saves uploaded to the server's storage.
    proxy_pass http://127.0.0.1:8080/;
    proxy_redirect default;
    proxy_redirect / /rom-weaver/;
}
```

Keep both trailing slashes: they remove `/rom-weaver/` from forwarded requests. The `proxy_redirect` rules preserve that prefix on redirects, including legacy URLs. The container supplies COOP/COEP headers and precompressed Brotli files. It answers a path with no file, such as a missing `/assets/` chunk or an unknown route, with a real 404 status, because the build prerenders every route to a file.

The proxy strips the prefix, so the container cannot see it. `BASE_PATH` tells the container: it serves the 404 page with its asset and link URLs re-rooted on that prefix, so the page loads styled, runs, and keeps its links inside `/rom-weaver/`. The leading and trailing `/` are optional, so `rom-weaver`, `/rom-weaver`, and `/rom-weaver/` all mean the same. Use only letters, digits, `.`, `_`, `~`, `-`, and single `/` separators; the container refuses to start on anything else, and logs the effective prefix when it starts. With `--read-only`, add `--tmpfs /tmp`, where the re-rooted page is written. Unset or `/` serves the page for a root deployment. Without `BASE_PATH` behind a subpath, the 404 page keeps its status and text but loads unstyled and its links leave the prefix. Besides the 404 page, `BASE_PATH` sets the address of the built-in [storage](#store-roms-and-saves-on-the-server). Every other page is written for the origin root, and the app re-roots its links on its own base once it loads, so a link clicked before the app loads goes to the origin root.

For a dedicated subdomain, route its `/` location to the same container.

Without a proxy, enable container HTTPS. With neither certificate file in the mounted directory, it generates a seven-day self-signed certificate for `localhost`:

```bash
HTTPS_PORT=8443 docker compose up --detach
```

Open `https://localhost:8443/`. Bypassing the browser warning may still block service-worker registration. Install/trust the certificate for local testing; use a trusted certificate elsewhere.

Mount a trusted `fullchain.pem` and `privkey.pem` pair using `HTTPS_CERT_DIR`. The container must be able to [read both files](#make-certificates-readable). Otherwise it stops, and Compose keeps restarting it:

```bash
HTTPS_PORT=8443 HTTPS_CERT_DIR=/path/to/certs \
  docker compose up --detach
```

For other filenames, set both `HTTPS_CERT` and `HTTPS_KEY` to paths inside `/certs`. Use `HTTPS_PORT` instead of `PORT` to select the host port and enable TLS. Generated certificates are unsuitable for production or public/LAN use.

Useful lifecycle commands:

```bash
docker compose logs --follow webapp
docker compose down
```

### Store ROMs and saves on the server

Mount a folder at `/data` and the container serves it to the app over WebDAV, at `storage/` on the same address. Visitors find it set up under **Your server** in Settings, and play ROMs from it. [Saving exported saves to it](../how-to/test-roms-in-browser.md#keep-saves-on-your-own-server) is an alpha feature: each visitor turns on **Enable alpha tools**, or set `ROM_WEAVER_DEFAULT_ALPHA_TOOLS_ENABLED=true` to start them with it on.

| Folder | What the app can do |
| --- | --- |
| `/data/roms` | Read. Put your ROMs here. |
| `/data/saves` | Read, add, and replace files. |

The app cannot delete, rename, or make folders there. Make any folders you want inside `saves` yourself. An upload is limited to 128 MB.

The Compose template mounts `./rom-weaver-data`; set `DATA_DIR` to use another folder. With `docker run`, mount one folder or each part:

```bash
docker run --detach --name rom-weaver-webapp \
  --publish 8080:8080 \
  --volume /srv/games/roms:/data/roms:ro \
  --volume /srv/games/saves:/data/saves \
  ghcr.io/rom-weaver/rom-weaver-webapp:latest
```

**Set who owns the files.** The server runs as `PUID`:`PGID`, 1000:1000 by default. Set both to the user that owns your folders (`id -u` and `id -g`) so it can read the ROMs and write the saves. A folder that Docker creates for you is given to that user.

With Compose, set these in the shell or a `.env` file, as for `PORT`. A container that drops all capabilities cannot switch users, so give it `--user` instead.

`TZ` sets the time zone of the container's logs.

**Add a password.** Without one, anyone who can reach the server can read `/data` and overwrite or add saves. Set `ROM_WEAVER_STORAGE_PASSWORD`, in `rom-weaver.env` with Compose, to require it. The user name is `rom-weaver` unless you set `ROM_WEAVER_STORAGE_USERNAME`.

Visitors type the password in Settings; the browser forgets it when the tab closes. The app itself stays open to everyone. Use HTTPS, or the password travels in the clear.

Saves are kept only when `/data` or `/data/saves` is a mount. With only another folder mounted, such as `/data/roms`, the container refuses saves, so none are lost when it is recreated. With `ROM_WEAVER_STORAGE=on` it accepts them without a mount and logs that they are not kept.

Anyone who can upload can put any file there, so the server sends everything under `storage/` as a sandboxed download: a browser saves such a file instead of running it on the app's address.

Storage is on only when something is mounted at or under `/data`. Set `ROM_WEAVER_STORAGE=off` to keep it off, or `on` to serve `/data` without a mount.

### Seed default settings

Each visitor's preferences live in their own browser. The container can choose the values that visitors start from. Set a `ROM_WEAVER_DEFAULT_` variable for each preference, named like the CLI's `ROM_WEAVER_` variables:

```bash
docker run --detach --name rom-weaver-webapp \
  --publish 8080:8080 \
  --env ROM_WEAVER_DEFAULT_LANGUAGE=de \
  --env ROM_WEAVER_DEFAULT_BYTE_UNITS=binary \
  --env ROM_WEAVER_DEFAULT_ONBOARDING_ENABLED=false \
  --env ROM_WEAVER_DEFAULT_ZIP_CODEC=zstd:19 \
  ghcr.io/rom-weaver/rom-weaver-webapp:latest
```

With Compose, put the same lines in a `rom-weaver.env` file beside `docker-compose.yml`, then run `docker compose up --detach` again:

```text
ROM_WEAVER_DEFAULT_LANGUAGE=de
ROM_WEAVER_DEFAULT_BYTE_UNITS=binary
```

To keep the defaults in one file instead, mount a `settings.toml` at `/etc/rom-weaver/settings.toml`. It takes the same settings, named in snake_case, one per line:

```toml
# Defaults for every visitor of this copy
language = "de"
byte_units = "binary"
onboarding_enabled = false
zip_codec = "zstd:19"
threads = "auto"
```

```bash
docker run --detach --name rom-weaver-webapp \
  --publish 8080:8080 \
  --volume "$PWD/settings.toml:/etc/rom-weaver/settings.toml:ro" \
  ghcr.io/rom-weaver/rom-weaver-webapp:latest
```

With Compose, uncomment the `settings.toml` line under `volumes:` in `docker-compose.yml`. Create the file before you start the container: Docker mounts a missing file as an empty directory. The container refuses to start on that. Set `ROM_WEAVER_SETTINGS_FILE` to read the file from another path inside the container. A `ROM_WEAVER_DEFAULT_` variable wins over the same setting in the file.

[Webapp container defaults](env-vars.md#webapp-container-defaults) lists every setting and its values. The container logs the defaults it applies when it starts. It refuses to start on an unknown name or an unreadable boolean. It also refuses a file line it cannot use, and names that line.

The defaults apply to every preference a visitor has not changed. A visitor's saved choice still wins, and **Defaults** in Settings returns to the container's values. A browser keeps the last defaults it loaded, so offline visits use them too. The service worker may save a copy of `host-config/settings.js`. A controlled page waits at most 3.5 seconds for that file. Then it uses the saved copy. Without one, it uses the values the browser kept. The browser also keeps the last [preset server](#preset-your-server). A changed default then applies from a later load. A first visit waits for the network. Theme is not a setting and always starts from the visitor's system preference.

The container writes the defaults to `/srv/host-config/settings.js`. With `--read-only`, add `--tmpfs /srv/host-config:mode=1777` so it can; without `mode=1777`, Docker makes the mount writable only by root, and the server does not run as root. A static host can edit that file in its copy of the build instead; keep its `globalThis.ROM_WEAVER_HOST_SETTINGS = {...};` form and use the setting names from the app, such as `{"byteUnits":"binary","onboardingEnabled":false}`.

### Preset your server

Visitors can browse and play ROMs from a server you name, set up in **Settings** under **Your server**. To fill that in for them with a server other than the built-in [storage](#store-roms-and-saves-on-the-server), set `ROM_WEAVER_SERVER_URL` to its address:

```bash
docker run --detach --name rom-weaver-webapp \
  --publish 8080:8080 \
  --env ROM_WEAVER_SERVER_URL=https://files.example.com/dav/roms/ \
  --env ROM_WEAVER_SERVER_USERNAME=player \
  ghcr.io/rom-weaver/rom-weaver-webapp:latest
```

With Compose, put the same lines in `rom-weaver.env`. `ROM_WEAVER_SERVER_KIND` is `webdav` (the default), `http-index` for a web server folder listing, or `s3` for a public bucket with the Amazon S3 (Simple Storage Service) API.

The visitor's browser connects to that address itself, not through the container. The address must be reachable from their device, use HTTPS when the app does, and allow this site with CORS (cross-origin resource sharing). See [Play ROMs from your own server](../how-to/test-roms-in-browser.md#play-roms-from-your-own-server) for what the server has to allow.

Everyone who opens the app can read the address and user name. So the container accepts no password: each visitor types it. A visitor who enters their own server, or presses **Forget server**, keeps that choice in their browser.

The container writes this to the same `/srv/host-config/settings.js` as the defaults, so `--read-only` needs the same `--tmpfs`. On a static host, add `globalThis.ROM_WEAVER_HOST_SERVER = {"kind":"webdav","rootUrl":"https://files.example.com/dav/roms/","username":""};` to that file.

## Static files

### Download a release ZIP

Open the [release page](https://github.com/rom-weaver/rom-weaver/releases) and download `rom-weaver-webapp.zip`. If the release only lists `rom-weaver-webapp.tar.gz`, download that archive. Extract the archive into the directory your static host serves. Extracting the ZIP gives you raw identify packs and cheat data.

If the latest release lists the ZIP, these commands download and extract it.

```bash
curl --fail --location --proto '=https' --tlsv1.2 \
  --output rom-weaver-webapp.zip \
  https://github.com/rom-weaver/rom-weaver/releases/latest/download/rom-weaver-webapp.zip
unzip rom-weaver-webapp.zip -d rom-weaver-webapp
```

Serve the extracted `rom-weaver-webapp` directory from an HTTPS static host, preserve its directory structure, and configure the [host requirements](#cross-origin-isolation) below. A subdomain is simplest; for a subpath, redirect its bare path to a trailing slash, such as `/rom-weaver` to `/rom-weaver/`. `404.html` is built for the origin root, so under a subpath, including a GitHub Pages project site, re-root it once before upload or it loads unstyled and its links leave the prefix: `sed -e 's#href="/\([^/"]\)#href="/rom-weaver/\1#g' -e 's#href="/"#href="/rom-weaver/"#g' 404.html > 404.rerooted.html && mv 404.rerooted.html 404.html`.

To pin a release, use its tag in the release-download URL:

```text
https://github.com/rom-weaver/rom-weaver/releases/download/vX.Y.Z/rom-weaver-webapp.zip
```

### Build static files from source

Install the system tools from the [development guide](../development/development.md#prerequisites), then build the static files from a checkout:

```bash
git clone https://github.com/rom-weaver/rom-weaver.git
cd rom-weaver
mise trust
mise install
npm ci
npm ci --prefix packages/rom-weaver-webapp
mise run build-wasm-prod
npm --prefix packages/rom-weaver-webapp run build
```

Set `ROM_WEAVER_SITE_ORIGIN` to the origin you serve the build from, for example `ROM_WEAVER_SITE_ORIGIN=https://roms.example.com npm --prefix packages/rom-weaver-webapp run build`, so `llms.txt`, the Markdown page alternates, `openapi.json`, and `/.well-known/api-catalog` link to your host instead of `https://rom-weaver.com`. It takes an origin without a path and defaults to `https://rom-weaver.com`. Leave it unset for a sub-path deployment such as `https://roms.example.com/rom-weaver/`: an origin alone would point those files at paths outside the app. Canonical URLs and headers always name `https://rom-weaver.com`. The prebuilt release archive and Docker image are built for production, so those files keep the default; the documentation pages still link to and show sample commands for the host that serves them.

Upload everything under `packages/rom-weaver-webapp/dist/` to your HTTPS host. Preserve the directory structure.

The build includes raw identify packs and cheat shards beside their `.br` files. Docker and Cloudflare Pages honor explicit encoding exclusions such as `br;q=0`. A plain static host can serve the raw files directly. Serve `.br` files with `Content-Encoding: br` for clients that accept Brotli.

The build includes directory-index pages for its workflow and documentation routes, so ordinary static servers can resolve direct visits and refreshes without rewrite configuration. A server that disables directory indexes must instead map each known route to its `<route>/index.html` and answer every other path with `404.html` and a 404 status. Do not use a catch-all fallback to `index.html`: it turns every broken link into a 200 page, and it would store HTML under a missing hashed `/assets/` URL. In Nginx, use `try_files $uri $uri.html $uri/index.html =404;` with `error_page 404 /404.html;`. Add the isolation headers there with `add_header ... always`: without `always`, Nginx drops them from the 404 response. Redirect `/rom-weaver` to `/rom-weaver/` when using a subpath so relative assets, History API routes, and the service-worker scope resolve consistently. Explicit directory-document URLs such as `/apply-rom-patches/index.html` are normalized in the browser to the clean `/apply-rom-patches` route without another request.

Docker and Cloudflare Pages permanently redirect legacy workflow URLs while preserving query strings. Examples include `/weave`, `/bundle`, and `/bundle-patches` to `/weave-rom-patches`, plus older `/apply`, `/create`, `/identify`, and `/test` paths. Mirror the full list from `packages/rom-weaver-webapp/nginx/redirects.conf` or `packages/rom-weaver-webapp/src/assets/app/root/_redirects` on other static hosts.

The Docker image and a plain static host do not run the Cloudflare Pages Functions in `packages/rom-weaver-webapp/functions`. Without them there is no `/mcp` endpoint for [MCP clients](../how-to/use-mcp.md), and HTML routes ignore `Accept: text/markdown` requests; the `.md` URLs remain static files.

Cloudflare-compatible hosts read the generated `_headers` file. On other hosts, the equivalent cache policy is:

```text
/assets/*                     Cache-Control: public, max-age=31536000, immutable
/rom-weaver-service-worker.js Cache-Control: no-cache
```

Earlier releases served the service worker as `cache-service-worker.js`. If your host config still names that path, change it to `rom-weaver-service-worker.js`.

The Docker image gives `/assets/*` scripts and styles a one-year `max-age` without `immutable`, and revalidates WASM, JSON, and `.bin` files there. Other types, such as the identify packs, get one day. A missing file is never cached long, so a browser or CDN (content delivery network) cannot keep a 404 for a hashed URL that a newer deploy adds.

Only `/assets/*` uses long caching, because those URLs are content-addressed. Build output, including the two identify manifests, carries a hash in the filename. The identify packs, cheat shards, checksum router, and title index are requested with a `?sha256=` query. That query changes whenever their bytes do.

Do not apply the immutable policy to HTML, the manifest, `robots.txt`, `sitemap.xml`, or other stable filenames.

## Cross-origin isolation

The threaded WASM runtime requires `SharedArrayBuffer` and `crossOriginIsolated`. HTTPS is required outside localhost.

Prefer adding these response headers to every rom-weaver response, scoped only to its subdomain or path:

```text
Cross-Origin-Opener-Policy: same-origin
Cross-Origin-Embedder-Policy: require-corp
Cross-Origin-Resource-Policy: same-origin
```

Do not apply them site-wide unless every application on the origin is expected to use those policies. Under `Cross-Origin-Embedder-Policy: require-corp`, any cross-origin resource loaded by the app must opt in through CORS or a compatible `Cross-Origin-Resource-Policy` header.

These headers can be scoped to the rom-weaver subpath. They do not need to be applied to unrelated applications on the same origin. The Docker image sends them on every response from its container; a reverse proxy or static host must preserve them, or add the same headers to responses under `/rom-weaver/`.

When a static host cannot set these headers, rom-weaver's service worker can add them for responses within its scope. See [Service worker and subpaths](#service-worker-and-subpaths) for the bounded reload and fallback behavior.

After deployment, open the browser console and check:

```js
crossOriginIsolated === true
```

If it is false, check the document's COOP/COEP response headers, HTTPS trust, and whether `rom-weaver-service-worker.js` controls the page.

## Service worker and subpaths

Production builds register `rom-weaver-service-worker.js` using the app's relative asset base. When the app is served at `/rom-weaver/`, the service worker's default scope is `/rom-weaver/`; it does not control the origin root or sibling applications. Redirect `/rom-weaver` to `/rom-weaver/` so relative assets, registration, and scope resolve to the same directory.

The service worker precaches the build and checks for updates. It can also add the cross-origin isolation headers to responses inside its scope when the host cannot configure them. It cannot alter the first document response before it controls the page, so server or proxy headers remain the preferred setup.

Once the offline copy is complete, a page load races the network against it. Neither side waits for the other. The offline copy answers the load as soon as it is ready. The network request then finishes in the background and refreshes the runtime cache. If the network answers first with a successful page, the worker compares the two pages. An identical page is the same build, and the offline copy serves it. A different page is a newer deploy, and the worker serves that one. The worker compares page bodies, so the host needs no `ETag` or `Last-Modified` header. The worker asks the browser to start page requests while it wakes (navigation preload). The browser sends the `Service-Worker-Navigation-Preload` request header with them, which a static host can ignore. An incomplete offline copy, or one with no page for the path, skips the race. The page load then goes to the network. If the network fails or stalls for 3.5 seconds, a cached copy answers. Without a cached copy, the load waits for the network or fails with it. Manifest requests go to the network and fall back to the cache when it fails.

On first install, the worker claims the app and the client may reload once to gain control and establish isolation. The boot gate retries a stalled controlled-but-unisolated page only within a bounded budget, then releases the page instead of reloading forever. If `crossOriginIsolated` is still false, the threaded WASM runtime will not be available; fix the response headers, HTTPS trust, service-worker scope, or browser support rather than treating the fallback as equivalent to a correctly configured deployment.

A new build's worker installs in the background and takes over at once. Open tabs keep running the build they loaded. A reload or a new tab gets the new build. The exception is a load the offline copy answers before the worker has updated. It starts on the previous build.

The worker keeps the old build's changed files so those tabs still load them. Once a page load leaves no other tab open, it deletes them. It also deletes replaced ROM identification databases. After a takeover, a tab offers a reload when it cannot load a file of its build. Such files include a script chunk, a worker script, or a WebAssembly file. A tab the browser restores from its back/forward cache offers one too.

A hidden tab reloads itself once onto the new build when all of these hold:

- Nothing is staged.
- No game is loaded in the emulator.
- No job is running, and no finished result is still on the page.
- No file picker or dialog is open.
- The browser is online.

A tab reloads this way at most three times per tab session. A visible tab never reloads.

## Host integration

To preload remote sources or files already stored in same-origin OPFS, use the [webapp integration APIs](webapp-integration.md).
