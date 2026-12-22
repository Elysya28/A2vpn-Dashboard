ARG PYTHON_VERSION=3.12
ARG XRAY_VERSION=26.11.9

FROM golang:1.25-alpine AS sshbuild
WORKDIR /src
COPY ssh-server/ ./
RUN CGO_ENABLED=0 go build -trimpath -ldflags='-s -w' -o /a2vpn-ssh .

FROM python:$PYTHON_VERSION-slim AS build
ARG XRAY_VERSION
ARG TARGETARCH

ENV PYTHONUNBUFFERED=1

WORKDIR /code

RUN apt-get update \
    && apt-get install -y --no-install-recommends build-essential curl unzip gcc python3-dev libpq-dev \
    && TARGETARCH="${TARGETARCH:-$(dpkg --print-architecture)}" \
    && case "$TARGETARCH" in \
         amd64) XRAY_ARCH="64" ;; \
         arm64) XRAY_ARCH="arm64-v8a" ;; \
         *) echo "Unsupported architecture: $TARGETARCH" >&2; exit 1 ;; \
       esac \
    && curl -fL "https://github.com/XTLS/Xray-core/releases/download/v${XRAY_VERSION}/Xray-linux-${XRAY_ARCH}.zip" -o /tmp/xray.zip \
    && mkdir -p /tmp/xray /usr/local/share/xray \
    && unzip -q /tmp/xray.zip -d /tmp/xray \
    && install -m 0755 /tmp/xray/xray /usr/local/bin/xray \
    && install -m 0644 /tmp/xray/geoip.dat /tmp/xray/geosite.dat /usr/local/share/xray/ \
    && rm -rf /tmp/xray /tmp/xray.zip /var/lib/apt/lists/*

COPY ./requirements.txt /code/
# APScheduler 3.9.1 imports pkg_resources, which setuptools >= 81 removed.
# Pin setuptools so the pinned APScheduler keeps working.
RUN --mount=type=cache,target=/root/.cache/pip \
    python3 -m pip install --upgrade pip "setuptools<81" \
    && pip install --upgrade -r /code/requirements.txt

FROM python:$PYTHON_VERSION-slim

ENV PYTHON_LIB_PATH=/usr/local/lib/python${PYTHON_VERSION%.*}/site-packages
WORKDIR /code

RUN rm -rf $PYTHON_LIB_PATH/*

COPY --from=build $PYTHON_LIB_PATH $PYTHON_LIB_PATH
COPY --from=build /usr/local/bin /usr/local/bin
COPY --from=build /usr/local/share/xray /usr/local/share/xray

COPY . /code
COPY --from=sshbuild /a2vpn-ssh /usr/local/bin/a2vpn-ssh

RUN ln -s /code/a2vpn-cli.py /usr/bin/a2vpn-cli \
    && chmod +x /usr/bin/a2vpn-cli \
    && a2vpn-cli completion install --shell bash

CMD ["bash", "-c", "alembic upgrade head; python main.py"]
