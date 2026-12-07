# Node toolchain + Playwright Chromium for developing and testing the browser extension.
# Versions come from tools/versions.env (compose reads it as .devcontainer/.env).
ARG NODE_VERSION
ARG DEBIAN_RELEASE
ARG REDMINE_VERSION

# Redmine source, copied below as read-only reference (API views, controllers, models).
FROM redmine:${REDMINE_VERSION} AS redmine-src

FROM node:${NODE_VERSION}-${DEBIAN_RELEASE}-slim

ARG PLAYWRIGHT_VERSION
ARG USERNAME=dev
ARG USER_UID=1000
ARG USER_GID=1000

ENV DEBIAN_FRONTEND=noninteractive \
    LANG=C.UTF-8 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1

RUN apt-get update && apt-get install -y --no-install-recommends \
      git jq curl ca-certificates less vim-tiny procps psmisc python3 shellcheck zip unzip \
    && install -d -m 0755 /etc/apt/keyrings \
    && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg \
         -o /etc/apt/keyrings/githubcli-archive-keyring.gpg \
    && echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" \
         > /etc/apt/sources.list.d/github-cli.list \
    && apt-get update && apt-get install -y --no-install-recommends gh \
    && rm -rf /var/lib/apt/lists/*

# Chromium and its system libraries, for the Playwright version pinned in tools/versions.env. Baked in so tests
# never download browsers at run time.
RUN PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD= npx -y "playwright@${PLAYWRIGHT_VERSION}" install --with-deps chromium \
    && chmod -R a+rX "${PLAYWRIGHT_BROWSERS_PATH}" \
    && rm -rf /var/lib/apt/lists/* /root/.npm

# The node image ships a `node` user (UID 1000). Rename it to dev with the host's UID/GID so files in the
# bind-mounted repository stay owned by you.
RUN groupmod -n "${USERNAME}" -g "${USER_GID}" node \
    && usermod -l "${USERNAME}" -u "${USER_UID}" -g "${USER_GID}" -d "/home/${USERNAME}" -m -s /bin/bash node \
    && mkdir -p /workspace && chown "${USERNAME}:${USERNAME}" /workspace

# Read-only Redmine source of the pinned version, for reading APIs: /opt/redmine/{app,lib,config}.
COPY --from=redmine-src /usr/src/redmine/app /opt/redmine/app
COPY --from=redmine-src /usr/src/redmine/lib /opt/redmine/lib
COPY --from=redmine-src /usr/src/redmine/config /opt/redmine/config

USER ${USERNAME}
WORKDIR /workspace
