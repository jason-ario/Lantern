# OBS and other RTMP encoders

The creator opens /broadcast, chooses **OBS / Streaming software**, enters the title and selects **Get stream key**. In OBS, choose **Settings → Stream → Custom** and paste the server URL and complete key, including the query string. Set H.264, AAC, 2-second keyframes and 2,500 kbps video. Start streaming in OBS. Allow several seconds for the first complete video segment. Stop in OBS when finished.

An unused key expires after ten minutes. A key works for one connection. Generate another one after disconnecting. Pending sessions reserve a slot but stay out of discovery until video arrives. The creator can cancel before connecting and can end delivery from the website. Always stop capture in the encoder itself. The optional replay uses the same retention and storage limits as browser broadcasts. The relay remuxes complete segments, so the initial connection and partial final frames may be missing from replays.

## Local run

Install MediaMTX and FFmpeg on the encoder host. Tested with MediaMTX 1.23.0 and FFmpeg 9.0. Put them on PATH or set MEDIAMTX and FFMPEG to their respective executable paths.

For a local development session, set the following in a single terminal at the Lantern root. Use a separate development data directory.

```sh
export VIBE_INGEST_SECRET="$(openssl rand -hex 32)"
export VIBE_INGEST_URL=rtmp://127.0.0.1:1935/live
export VIBE_ORIGIN=http://127.0.0.1:5287
node scripts/encoder.mjs &
encoder_pid=$!
trap 'kill "$encoder_pid"' EXIT
VIBE_BIND=127.0.0.1 PORT=5287 DATA_DIR=./data npm start
```

Run `node scripts/test-encoder.mjs` to start an isolated web service and encoder on ports 5399 and 1937 and test a synthetic broadcast. This requires FFmpeg with libx264 and the AAC encoder.

## Hosted operation

The web service needs VIBE_INGEST_URL and VIBE_INGEST_SECRET. Give the encoder host the same secret and set VIBE_ORIGIN to the HTTPS origin of the web service. Generate the secret once, keep it in both services' secret stores and never share it with broadcasters. Leave the variables unset to disable encoder setup.

Run `node scripts/encoder.mjs` under supervision on a host with a TCP listener and an RTMPS TLS proxy. Point VIBE_INGEST_URL at that public endpoint with the /live suffix. Forward decrypted RTMP locally to 127.0.0.1 on RTMP_PORT (default 1935). Keep the authentication listener local. The HTTP app alone cannot accept RTMP. The Render web blueprint does not provision a gateway.

Keep the single Lantern process and the gateway under resource limits. The relay copies codecs without transcoding, uses temporary disk for segments, and allows up to twelve connections. Each MP4 segment must fit in 1,125,000 bytes. Excessive bitrates, long keyframe intervals or unsupported codecs can interrupt playback. Verify capacity, client codec support, reconnect behavior and latency on the deployment network before launch.
