# Build the threaded WASM app and static webapp inside Docker with supported
# project toolchains, so self-hosters only need Docker.
#
# `--build-arg DIST=prebuilt` serves `prebuilt/` out of the build context
# instead, skipping the webapp source build below - the toolchain, rustup, the
# WASI SDK, binaryen and a cold wasm compile included. The release build supplies
# the bundle with Brotli sidecars. Docker adds sidecars for files Vite leaves raw.
# A plain `docker build` builds from source. BuildKit builds
# only the stages the selected one depends on, so the unused half costs nothing
# - and `prebuilt/` only has to exist for the build that asks for it.
#
# `--build-arg WASM=prebuilt` is the narrower version of the same idea: it keeps
# the whole source build but takes the compiled wasm module out of the context
# rather than compiling it. See the `wasm-prebuilt` stage below.
ARG DIST=source
ARG WASM=source
ARG IDENTIFY_DATA=source

FROM node:22-bookworm AS toolchain

ARG TARGETARCH
ARG RUST_VERSION=1.97.1
ARG WASI_SDK_VERSION=33
ARG BINARYEN_VERSION=129

ENV DEBIAN_FRONTEND=noninteractive \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

# Several RUNs below pipe a download into a consumer (rustup, sha256sum). The
# default /bin/sh takes the exit status of the last stage only, so a failed
# fetch would feed an empty stream to a command that happily succeeds.
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

RUN apt-get update \
    && apt-get install --yes --no-install-recommends \
        build-essential \
        ca-certificates \
        clang \
        cmake \
        curl \
        git \
        libclang-dev \
        ninja-build \
        pkg-config \
    && rm -rf /var/lib/apt/lists/*

RUN curl --fail --location --proto '=https' --tlsv1.2 --silent --show-error \
        https://sh.rustup.rs \
        | sh -s -- -y --profile minimal --default-toolchain "${RUST_VERSION}" \
    && /root/.cargo/bin/rustup target add wasm32-wasip1-threads

RUN set -eux; \
    case "${TARGETARCH}" in \
      amd64) \
        wasi_arch=x86_64; \
        wasi_sha=0ba8b5bfaeb2adf3f29bab5841d76cf5318ab8e1642ea195f88baba1abd47bce; \
        binaryen_arch=x86_64; \
        binaryen_sha=50b9fa62b9abea752da92ec57e0c555fee578760cd237c40107957715d2976ba ;; \
      arm64) \
        wasi_arch=arm64; \
        wasi_sha=4f98ee738c7abb45c81a94d1461fc53cc569d1cd01498951c8184d841a027844; \
        binaryen_arch=aarch64; \
        binaryen_sha=81d46b86b10876ab615eec67e09fcc5615115a7b189cfe3d466725ee36c46ac2 ;; \
      *) echo "unsupported Docker architecture: ${TARGETARCH}" >&2; exit 1 ;; \
    esac; \
    curl --fail --location --silent --show-error \
      "https://github.com/WebAssembly/wasi-sdk/releases/download/wasi-sdk-${WASI_SDK_VERSION}/wasi-sdk-${WASI_SDK_VERSION}.0-${wasi_arch}-linux.tar.gz" \
      --output /tmp/wasi-sdk.tar.gz; \
    echo "${wasi_sha}  /tmp/wasi-sdk.tar.gz" | sha256sum --check; \
    mkdir -p /opt/wasi-sdk; \
    tar --extract --gzip --strip-components=1 --file /tmp/wasi-sdk.tar.gz --directory /opt/wasi-sdk; \
    curl --fail --location --silent --show-error \
      "https://github.com/WebAssembly/binaryen/releases/download/version_${BINARYEN_VERSION}/binaryen-version_${BINARYEN_VERSION}-${binaryen_arch}-linux.tar.gz" \
      --output /tmp/binaryen.tar.gz; \
    echo "${binaryen_sha}  /tmp/binaryen.tar.gz" | sha256sum --check; \
    mkdir -p /opt/binaryen; \
    tar --extract --gzip --strip-components=1 --file /tmp/binaryen.tar.gz --directory /opt/binaryen; \
    rm /tmp/wasi-sdk.tar.gz /tmp/binaryen.tar.gz

ENV PATH="/root/.cargo/bin:/opt/binaryen/bin:${PATH}" \
    MISE_PROJECT_ROOT=/app \
    WASI_SDK_PATH=/opt/wasi-sdk \
    WASI_SYSROOT=/opt/wasi-sdk/share/wasi-sysroot \
    WASI_CLANG=/opt/wasi-sdk/bin/clang \
    WASI_CLANGXX=/opt/wasi-sdk/bin/clang++ \
    WASI_AR=/opt/wasi-sdk/bin/llvm-ar \
    WASI_RANLIB=/opt/wasi-sdk/bin/llvm-ranlib \
    WASI_STRIP=/opt/wasi-sdk/bin/llvm-strip \
    CC_wasm32_wasip1="/opt/wasi-sdk/bin/clang --sysroot=/opt/wasi-sdk/share/wasi-sysroot" \
    CXX_wasm32_wasip1="/opt/wasi-sdk/bin/clang++ --sysroot=/opt/wasi-sdk/share/wasi-sysroot" \
    AR_wasm32_wasip1=/opt/wasi-sdk/bin/llvm-ar \
    RANLIB_wasm32_wasip1=/opt/wasi-sdk/bin/llvm-ranlib \
    CFLAGS_wasm32_wasip1="-msimd128 -O3 -flto" \
    CXXFLAGS_wasm32_wasip1="-msimd128 -O3 -flto" \
    CC_wasm32_wasip1_threads=/app/scripts/wasm/wasm32-wasip1-threads-cc.sh \
    CXX_wasm32_wasip1_threads=/app/scripts/wasm/wasm32-wasip1-threads-cxx.sh \
    AR_wasm32_wasip1_threads=/opt/wasi-sdk/bin/llvm-ar \
    RANLIB_wasm32_wasip1_threads=/opt/wasi-sdk/bin/llvm-ranlib \
    CFLAGS_wasm32_wasip1_threads="-matomics -mbulk-memory -msimd128 -O3 -flto" \
    CXXFLAGS_wasm32_wasip1_threads="-matomics -mbulk-memory -msimd128 -O3 -flto" \
    BINDGEN_EXTRA_CLANG_ARGS="-isystem /opt/wasi-sdk/share/wasi-sysroot/include/wasm32-wasip1-threads -isystem /opt/wasi-sdk/share/wasi-sysroot/include" \
    CARGO_INCREMENTAL=0 \
    ROM_WEAVER_COMMIT_HASH=docker

WORKDIR /app/packages/rom-weaver-webapp
COPY packages/rom-weaver-webapp/package.json packages/rom-weaver-webapp/package-lock.json ./
RUN npm ci \
    && npm exec -- playwright install --with-deps --only-shell chromium

# The webapp build runs the identify build from `scripts/`, which reads its
# source archives with node-tar, so the root dependencies are needed too. Both
# installs sit above `COPY . .` so a source change does not re-run them.
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund

FROM toolchain AS builder
COPY . .

# WASM attribution MUST see the selected identify tree before compilation.
FROM builder AS identify-source
RUN node scripts/ensure-identify-data.mjs

FROM toolchain AS identify-packs-prebuilt
COPY target/identify-data/v1 /app/crates/rom-weaver-cli/data/identify/v1
RUN test -s /app/crates/rom-weaver-cli/data/identify/v1/index.json \
    || { echo "IDENTIFY_DATA=prebuilt but target/identify-data/v1 is missing from the build context" >&2; exit 1; }

FROM builder AS identify-prebuilt
COPY --from=identify-packs-prebuilt /app/crates/rom-weaver-cli/data/identify/v1 /app/crates/rom-weaver-cli/data/identify/v1
RUN node scripts/ensure-identify-data.mjs

# hadolint ignore=DL3006
FROM identify-${IDENTIFY_DATA} AS identified

# With prebuilt packs it copies only its inputs; docs and webapp edits keep it cached.
# The list MUST stay in step with `scripts/wasm/wasm-source-fingerprint.mjs`; a source identify
# build copies the whole tree.
FROM toolchain AS wasm-inputs-prebuilt
COPY Cargo.toml Cargo.lock ./
COPY .cargo ./.cargo
COPY .config/mise.toml ./.config/mise.toml
COPY crates ./crates
COPY scripts/wasm ./scripts/wasm
COPY scripts/cargo-target-dir.mjs scripts/gen-third-party-licenses.mjs ./scripts/
# The license generator reads the emulator core's source and notice from these files.
COPY packages/rom-weaver-webapp/vendor/emulatorjs.lock.json ./packages/rom-weaver-webapp/vendor/
COPY packages/rom-weaver-webapp/vendor/emulatorjs/NOTICE ./packages/rom-weaver-webapp/vendor/emulatorjs/
COPY --from=identify-packs-prebuilt /app/crates/rom-weaver-cli/data/identify/v1 /app/crates/rom-weaver-cli/data/identify/v1

FROM identify-source AS wasm-inputs-source

# Cache mounts keep the cargo registry and the cmake-built C deps (libarchive)
# across local rebuilds. On ephemeral CI runners they are a no-op: BuildKit
# exports no cache mount to a registry or gha cache, so a changed input still
# pays a cold compile; an unchanged one restores this layer from the registry cache.
#
# No manifest-only prefetch: Cargo needs every workspace target, so preserving
# that layer would require brittle stub source trees for little benefit.
#
# The registry holds arch-neutral sources and is shared; `target` holds compiled
# artifacts, so it is keyed by arch. Unkeyed, a multi-arch build would point
# both arches at one `sharing=locked` directory and serialize them onto each
# other's objects.
#
# The shared WASM cache would only add an unrestorable module copy to this layer.
# quality-reason: `wasm-inputs-${IDENTIFY_DATA}` always names a stage defined above, and IDENTIFY_DATA has a default.
# hadolint ignore=DL3006
FROM wasm-inputs-${IDENTIFY_DATA} AS wasm-compile
ARG TARGETARCH
RUN --mount=type=cache,id=webapp-cargo-registry,target=/root/.cargo/registry,sharing=locked \
    --mount=type=cache,id=webapp-cargo-target-${TARGETARCH},target=/app/target,sharing=locked \
    ROM_WEAVER_WASM_CACHE=0 node scripts/wasm/build-app.mjs prod

FROM identified AS wasm-source
COPY --from=wasm-compile /app/packages/rom-weaver-webapp/src/wasm/ /app/packages/rom-weaver-webapp/src/wasm/

# Callers MUST stage the source-exact module before selecting WASM=prebuilt.
# Toolchain layers still verify each architecture's SDK and binaryen checksums.
# CI retains ARM source builds on manual runs and on changes to the image plumbing.
FROM identified AS wasm-prebuilt
# A missing module here means the caller asked for `prebuilt` without staging
# one. Falling through to an image built from whatever `COPY . .` happened to
# carry is exactly the silent staleness this has to refuse.
RUN set -eux; \
    dir=packages/rom-weaver-webapp/src/wasm; \
    for file in rom-weaver-app.wasm rom-weaver-app.wasm.br rom-weaver-app.wasm.prod.sha256; do \
      test -s "$dir/$file" || { echo "WASM=prebuilt but $file is missing from the build context" >&2; exit 1; }; \
    done

# hadolint ignore=DL3006
FROM wasm-${WASM} AS app
RUN node scripts/gen-third-party-licenses.mjs packages/rom-weaver-webapp/src/wasm --target webapp \
    && npm --prefix packages/rom-weaver-webapp run build

FROM scratch AS dist-source
COPY --from=app /app/packages/rom-weaver-webapp/dist /

FROM scratch AS dist-prebuilt
COPY prebuilt/ /

# DL3006 reads this as an untagged base image. `dist-source` and `dist-prebuilt`
# are both defined right above, and DIST has a default, so it can only ever
# resolve to a local stage - `docker build --check` agrees.
# hadolint ignore=DL3006
FROM dist-${DIST} AS dist

# Fill in sidecars for mutable root files and other bundle entries that Vite
# deliberately leaves uncompressed. Existing hashed-asset sidecars are kept.
FROM node:22-bookworm-slim AS compressed
COPY --from=dist / /dist
COPY packages/rom-weaver-webapp/scripts/compress-static-assets.mjs /usr/local/bin/
RUN node /usr/local/bin/compress-static-assets.mjs /dist

FROM rust:1.97.1-alpine AS web-server-build
WORKDIR /usr/src/static-web-server
# Backport zero-quality filtering and a case-insensitive `Q=` to Static Web Server 2.44.3.
# https://github.com/static-web-server/static-web-server/pull/778
# https://www.rfc-editor.org/rfc/rfc9110.html#section-12.4.2
# Drop this stage once a 2.x release has the fix; the pin gets no security releases.
ADD --checksum=sha256:1de0dac30443ba60182167ab38827b5eba6bdee8a9c859e1d6bee2fe760e1c49 https://codeload.github.com/static-web-server/static-web-server/tar.gz/501cb7fcb6a01a4e73e6d5f541559e3334c39976 /tmp/static-web-server.tar.gz
RUN tar -xzf /tmp/static-web-server.tar.gz --strip-components=1 \
    && sed -i \
        -e 's/part.strip_prefix("q=")/part.strip_prefix("q=").or_else(|| part.strip_prefix("Q="))/' \
        -e '/\.filter_map(|v| QualityMeta::try_from(v).ok())/a\            .filter(|meta| meta.quality > 0)' \
        src/headers_ext/quality_value.rs \
    && grep -Fx '            .filter(|meta| meta.quality > 0)' src/headers_ext/quality_value.rs \
    && cargo build --locked --release --features all --bin static-web-server

# Static Web Server runs as a non-root user. It can terminate HTTPS directly.
FROM ghcr.io/static-web-server/static-web-server:2-alpine AS runtime
USER root
# The package version follows the Alpine base image; pinning it would make
# routine base-image updates fail when the repository rotates package indexes.
# hadolint ignore=DL3018
RUN apk add --no-cache openssl
COPY --from=web-server-build /usr/src/static-web-server/target/release/static-web-server /usr/local/bin/static-web-server
COPY packages/rom-weaver-webapp/sws.toml /etc/sws.toml
# `--chmod` rather than a following `RUN chmod`, which would copy the script
# into a second layer. See the sticky-bit caveat in docs/development/ci.md before reusing
# this on a directory: it takes the low nine bits only, which is exactly right
# for 0755 and lossy for anything setuid or sticky.
COPY --chmod=0755 packages/rom-weaver-webapp/scripts/docker-entrypoint.sh /usr/local/bin/rom-weaver-docker-entrypoint
COPY --from=compressed /dist /srv
# The entrypoint rewrites host-config/settings.js from ROM_WEAVER_DEFAULT_* as the server user, so
# that one directory is the server's; the rest of /srv stays read-only to it. A brotli sidecar
# there would keep serving the image's copy, so none may exist.
RUN static-web-server --version \
    && { grep -qF '<base href="/" />' /srv/404.html || { echo '/srv/404.html has no <base href="/" /> for the entrypoint to re-root' >&2; exit 1; }; } \
    && grep -qF 'globalThis.ROM_WEAVER_HOST_SETTINGS = {};' /srv/host-config/settings.js \
    && test ! -e /srv/host-config/settings.js.br \
    && chown sws /srv/host-config /srv/host-config/settings.js
USER sws
EXPOSE 8080
# Single `$`, not `$$`. Docker performs no build-time expansion here, so the
# shell receives the text verbatim - and to a POSIX shell `$$` is its own PID,
# which is never empty. `[ -n "$${HTTPS_PORT}" ]` is therefore unconditionally
# true, sending every check down the HTTPS branch and reporting unhealthy on
# the default HTTP path.
#
# Both branches request /health rather than stat-ing the certificate files: a
# check that only confirms a cert exists stays green after the server dies.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD if [ -n "${HTTPS_PORT}" ]; then wget --no-check-certificate -qO- https://127.0.0.1:8080/health; else wget -qO- http://127.0.0.1:8080/health; fi
ENTRYPOINT ["/usr/local/bin/rom-weaver-docker-entrypoint"]
CMD ["--config-file", "/etc/sws.toml"]
