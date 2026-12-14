# Self-Hosted Open-Source IVR & Voice AI Telephony Stack

A 100% free, self-hosted telephony stack using **FreeSWITCH**, **LiveKit Server + SIP Bridge**, **Python LiveKit Voice Agent (Gemini Realtime + Silero VAD)**, and a **FastAPI Outbound Call Webhook**.

## Port Allocation (Host Networking)
- **Redis:** `6379`
- **LiveKit Server:** `7880` (HTTP/WS)
- **LiveKit SIP Bridge:** `5060` (UDP/TCP SIP), `10000-15000` (RTP)
- **FreeSWITCH:** `5080` (Internal SIP), `5090` (External SIP), `16384-32768` (RTP)
- **FastAPI Webhook Server:** `8000`

---

## Step 1: Configure Environment
```bash
cd ivr-telephony
cp .env.example .env
# Edit .env and set your GEMINI_API_KEY
```

## Step 2: Start Docker Telephony Stack (Linux / WSL2)
```bash
docker compose up -d
docker compose ps
```

## Step 3: Install Python Dependencies & Provision LiveKit SIP Trunks
```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r agent/requirements.txt

python scripts/setup_livekit_sip.py
```
Copy the printed `LIVEKIT_OUTBOUND_TRUNK_ID` into `.env` (optional; `webhook_server.py` also auto-discovers it).

## Step 4: Start the Voice AI Agent & FastAPI Webhook Server
Open two terminals (with `.venv` activated):

**Terminal 1 — Voice AI Agent:**
```bash
python agent/agent.py start
```

**Terminal 2 — FastAPI Outbound & DTMF Callback Server:**
```bash
uvicorn api.webhook_server:app --host 0.0.0.0 --port 8000
```

---

## Step 5: Test Calls & Keypad DTMF

### A. Test Inbound IVR Call (Softphone → FreeSWITCH → LiveKit AI)
1. Register a softphone (Linphone / MicroSIP / Zoiper) to:
   - **SIP Server / Domain:** `127.0.0.1:5080`
   - **Username:** `1001`
   - **Password:** `1234`
2. Dial **`8888`**.
3. FreeSWITCH answers and bridges to `livekit-sip/8888` (`127.0.0.1:5060`), LiveKit creates room `ivr-call-...` and dispatches `agent.py`, and Sakhi greets you.
4. Press **`1`**, **`2`**, **`0`**, or **`#`** on your softphone keypad and watch `webhook_server.py` log `[DTMF CALLBACK]`.

### B. Test Outbound AI Call (FastAPI → LiveKit SIP → FreeSWITCH → Softphone `1001`)
Keep softphone `1001` registered, then run:
```bash
curl -X POST http://127.0.0.1:8000/api/call/outbound \
  -H "Content-Type: application/json" \
  -d '{"to": "1001", "context": "Order confirmation for SHG batch #12"}'
```
Your softphone (`1001`) will ring, Sakhi will speak the custom SHG batch #12 prompt, support barge-in interruption, and forward keypad presses (`1`, `2`, `0`, `#`) to `DTMF_WEBHOOK_URL`.
