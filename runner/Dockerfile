FROM debian:trixie-slim
RUN apt-get update && apt-get install -y --no-install-recommends gnucobol3 gcc libc6-dev libgmp-dev python3 \
    && rm -rf /var/lib/apt/lists/* && cobc --version && mkdir /work
COPY bridge.py /opt/bridge.py
ENV TMPDIR=/work HOME=/work
USER 65534:65534
WORKDIR /work
ENTRYPOINT ["/usr/bin/sleep","300"]
