# Native amd64/arm64 image, deliberately older than the GitHub runner.
# Ubuntu 22.04 provides glibc 2.35 and WebKitGTK 4.1 for Tauri v2.
FROM ubuntu:22.04

ARG NODE_VERSION
ENV DEBIAN_FRONTEND=noninteractive \
    CARGO_HOME=/opt/cargo \
    RUSTUP_HOME=/opt/rustup \
    PATH=/opt/cargo/bin:/usr/local/bin:/usr/local/sbin:/usr/sbin:/usr/bin:/sbin:/bin \
    APPIMAGE_EXTRACT_AND_RUN=1

RUN apt-get update && apt-get install --no-install-recommends -y \
    ca-certificates curl wget gnupg xz-utils git file build-essential pkg-config \
    libfuse2 libxdo-dev libwebkit2gtk-4.1-dev libssl-dev librsvg2-dev \
    patchelf libayatana-appindicator3-dev python3 fakeroot \
    && rm -rf /var/lib/apt/lists/*

# Use the exact Node 24 version resolved by setup-node on the host, and validate
# the official download checksum. The image architecture matches the runner.
RUN set -eux; \
    version="${NODE_VERSION#v}"; \
    test -n "$version"; \
    case "$(dpkg --print-architecture)" in \
      amd64) node_arch=x64 ;; \
      arm64) node_arch=arm64 ;; \
      *) echo "Unsupported architecture"; exit 1 ;; \
    esac; \
    cd /tmp; \
    archive="node-v${version}-linux-${node_arch}.tar.xz"; \
    curl --fail --location --retry 3 --output "$archive" "https://nodejs.org/dist/v${version}/${archive}"; \
    curl --fail --location --retry 3 --output SHASUMS256.txt "https://nodejs.org/dist/v${version}/SHASUMS256.txt"; \
    grep " ${archive}$" SHASUMS256.txt | sha256sum --check -; \
    tar -xJf "$archive" --directory /usr/local --strip-components=1; \
    rm "$archive" SHASUMS256.txt; \
    node --version; npm --version

RUN curl --fail --location --retry 3 --output /tmp/rustup-init.sh https://sh.rustup.rs \
    && sh /tmp/rustup-init.sh -y --profile minimal --default-toolchain stable \
    && rm /tmp/rustup-init.sh \
    && rustc --version && cargo --version

WORKDIR /workspace
